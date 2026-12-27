import 'server-only'
import { randomUUID } from 'node:crypto'
import { remote, dockerUsable, asRemoteText, type DockerAccess, type Operator } from './exec'
import { gateway } from '../reports/model'
import { redact } from '../reports/redact'
import type { Blocker, Evidence } from './types'

/**
 * The reasoning step: HolmesGPT, run on the host where it is already installed.
 *
 * WHY A PREFLIGHT EXISTS. Holmes runs as `docker run`, and the login may reach
 * Docker directly, through sudo, or not at all. That is checked first, so a run
 * that cannot reason stops with the reason instead of hanging or failing late.
 *
 * WHAT IT IS ALLOWED TO SEE. Confine its container to the metrics store, by
 * firewall and not only in its config, and switch its `bash` and `internet`
 * toolsets off. Everything beyond metrics — logs, host facts, scan results —
 * reaches it only as text in the prompt built here. That is deliberate: see
 * logs.ts. It means the reasoner can be wrong about something, but it cannot
 * go and look at something it was not given.
 */

export interface HolmesTarget {
  host: string
  login: string
  network: string
  configPath: string
  image: string
  gateway: string
  /** Empty means "whatever the config file says", which is the normal case. */
  model: string
}

/**
 * Where Holmes lives. Env-overridable because the host was chosen for its spare
 * memory and may move; the defaults are what is deployed today.
 */
export function holmesTarget(): HolmesTarget {
  return {
    host: process.env.MONTRA_HOLMES_HOST || 'kuma-host',
    login: process.env.MONTRA_HOLMES_LOGIN || 'ops',
    network: process.env.MONTRA_HOLMES_NETWORK || 'holmes-net',
    configPath: process.env.MONTRA_HOLMES_CONFIG || '/opt/holmes/config.yaml',
    image: process.env.MONTRA_HOLMES_IMAGE || 'robustadev/holmes:latest',
    gateway: process.env.MONTRA_HOLMES_GATEWAY || 'https://llm.example.com/v1',
    // No default here. The config on the Holmes host names the model with the
    // provider prefix its client needs (openai/claude/...); a second copy of
    // that name in this file had already lost the prefix.
    model: process.env.MONTRA_HOLMES_MODEL || '',
  }
}

/** Whether Holmes can run, and if so what has to go in front of `docker`. */
export async function holmesPreflight(op: Operator, t: HolmesTarget): Promise<{ blocker: Blocker } | { docker: DockerAccess['prefix'] }> {
  const where = `${t.login}@${t.host}`
  const docker = await dockerUsable(op, t.host, t.login)
  if (!docker.known) {
    return {
      blocker: {
        reason: `The evidence is below, but HolmesGPT could not be reached: it runs on ${t.host}, and MONTRA could not run commands there as you.`,
        remedy: docker.detail,
        remedyKind: 'note',
        where,
      },
    }
  }
  if (!docker.usable) {
    return {
      blocker: {
        reason: docker.detail,
        remedy: `sudo usermod -aG docker ${t.login}   # effectively root on that server`,
        where,
      },
    }
  }
  const cfg = await remote(op, t.host, t.login, `test -r ${t.configPath} && echo yes || echo no`, 'config check')
  if (!/\byes\b/.test(cfg.stdout)) {
    return {
      blocker: {
        reason: `${t.configPath} is not readable, so Holmes has no configuration to run with.`,
        remedy: 'Check the path, or set MONTRA_HOLMES_CONFIG. The file is expected to disable the bash, internet and log-reading toolsets.',
        remedyKind: 'note',
        where,
      },
    }
  }
  return { docker: docker.prefix }
}

/** The instruction the reasoner is given, before the evidence. */
function preamble(kind: string, target: string): string {
  return [
    `You are triaging ${target}. The analysis kind is: ${kind}.`,
    '',
    'Rules for your answer:',
    '- Say "I cannot tell from this evidence" where the evidence does not support a conclusion. Absence of a signal is NOT evidence that the thing is healthy; some sources below are explicitly marked unavailable, and you must not infer from their silence.',
    '- Distinguish what you observed from what you infer. Quote the specific line, metric or finding behind each claim.',
    '- Lead with the answer, then the reasoning. Put the single most likely cause first and say how confident you are.',
    '- If the evidence suggests this is a false positive, say so plainly.',
    '- End with concrete next steps, each one a command or a check someone can actually run. No generic advice.',
    '',
    'You can also query live metrics yourself, for a few steps only. The evidence below is usually enough: query only to confirm or rule out something specific, and always aggregate, never pull whole series.',
    '',
  ].join('\n')
}

/** The first `max` bytes of a string, without leaving half a character at the end. */
function clipBytes(s: string, max: number): string {
  const b = Buffer.from(s, 'utf8')
  return b.length <= max ? s : b.subarray(0, max).toString('utf8').replace(/\uFFFD+$/, '')
}

/**
 * The budget is bytes, not characters: the prompt becomes one argument to
 * docker, and Linux refuses an argument over 128 KiB. Counting characters let a
 * log full of non-Latin text go well past that.
 */
function renderEvidence(evidence: Evidence[], budget = 60_000): string {
  const parts: string[] = []
  let used = 0
  for (const e of evidence) {
    if (!e.ok) {
      parts.push(`### ${e.label} — UNAVAILABLE\nThis source could not be read: ${e.detail}\nDo not treat its absence as a healthy signal.`)
      continue
    }
    const body = clipBytes(e.text ?? e.detail, Math.max(0, budget - used))
    used += Buffer.byteLength(body, 'utf8')
    parts.push(`### ${e.label} (${e.source})\n${e.detail}\n\n${body}`)
    if (used >= budget) {
      parts.push('### (evidence truncated to fit the prompt)')
      break
    }
  }
  return parts.join('\n\n')
}

export interface Reasoned {
  answer: string
  via: string
  problem?: string
}

/**
 * Bounds on one run, because nothing upstream limits what one can spend. On its
 * last step Holmes is given no tools, so it has to answer with what it has.
 */
const HOLMES_STEPS = 6
const HOLMES_SECONDS = 420

/**
 * Holmes asks the model gateway for whole replies, and the gateway drops one
 * that takes long to write, so its short steps worked and its final answer never
 * came. Measured: 1,100 words unstreamed, nothing after 70 seconds;
 * streamed, done in 46. So each reply is streamed and joined up here, inside the
 * container, leaving Holmes, its image and the gateway as they are.
 */
const STREAMED = `import litellm, runpy, sys
ask = litellm.completion
def joined(*a, **k):
    if k.get("stream"):
        return ask(*a, **k)
    k.update(stream=True, stream_options={"include_usage": True})
    return litellm.stream_chunk_builder(list(ask(*a, **k)), messages=k.get("messages"))
litellm.completion = joined
sys.argv[0] = "holmes_cli.py"
runpy.run_path("holmes_cli.py", run_name="__main__")
`

const RESULT = `import json
d = json.load(open("/tmp/o.json"))
print(json.dumps({k: d.get(k) for k in ("result", "total_tokens", "num_llm_calls")}))
`

/**
 * The key of the model gateway, the one the daily reports use. Only ever for that same gateway, and only in letters that no
 * shell reads as anything else.
 */
function gatewayKey(url: string): string {
  const g = gateway()
  if (!g.key || new URL(g.url).origin !== new URL(url).origin) return 'not-required'
  if (!/^[A-Za-z0-9._-]{8,200}$/.test(g.key)) throw new Error('MONTRA_AI_KEY has characters a key does not have. Set it again with set-ai-key.sh.')
  return g.key
}

/** Run one question through Holmes with the gathered evidence attached. */
export async function reason(
  op: Operator,
  t: HolmesTarget,
  docker: DockerAccess['prefix'],
  kind: string,
  target: string,
  question: string,
  evidence: Evidence[],
): Promise<Reasoned> {
  const prompt = [preamble(kind, target), question ? `The operator asks: ${question}\n` : '', renderEvidence(evidence)].join('\n')
  const { decode } = asRemoteText(prompt)

  // Holmes narrates its work on stdout, so its answer is taken from the JSON it
  // writes when it finishes, and from nowhere else. Reading stdout once passed
  // off the working notes of a run that had been killed as its answer.
  const model = t.model ? ` --model ${t.model}` : ''
  const inside =
    `timeout ${HOLMES_SECONDS} python -c ${asRemoteText(STREAMED).decode} ask --config /etc/holmes/config.yaml${model} --no-interactive --no-echo ` +
    `--max-steps ${HOLMES_STEPS} --json-output-file /tmp/o.json "$1" >/tmp/out 2>/tmp/err; s=$?; ` +
    `if [ $s = 124 ]; then echo "It did not finish within ${HOLMES_SECONDS / 60} minutes."; exit 1; fi; ` +
    `python -c ${asRemoteText(RESULT).decode} 2>/dev/null || { grep -aviE "pydantic|return self" /tmp/err | tail -3 | cut -c1-300; exit 1; }`

  // Fixed text from this repo; the prompt crosses as base64 and arrives as one argument.
  const name = `montra-holmes-${randomUUID()}`
  // The key goes in on standard input: as an argument it would show in the server's list of running programs, and in sudo's log.
  const command =
    `printf 'OPENAI_API_KEY=%s\\n' ${gatewayKey(t.gateway)} | ${docker}docker run --env-file /dev/stdin --rm --name ${name} --network ${t.network} ` +
    `-v ${t.configPath}:/etc/holmes/config.yaml:ro ` +
    `-e OPENAI_API_BASE=${t.gateway} ` +
    `--entrypoint sh ${t.image} -c '${inside}' holmes ${decode}`

  // Sent on stdin, not as an argument: it holds log lines, which would otherwise
  // sit in the process list on both machines, and it can be larger than some
  // systems accept on a command line.
  const r = await remote(op, t.host, t.login, 'sh -s', 'holmes', (HOLMES_SECONDS + 60) * 1000, command)
  const via = `HolmesGPT on ${t.host}, ${t.model || 'model set in its config'}`
  const line = r.stdout.split('\n').find((l) => l.startsWith('{"result"'))
  if (r.ok && line) {
    try {
      const out = JSON.parse(line) as { result?: string; total_tokens?: number; num_llm_calls?: number }
      // Lines like << {"type": "promql", ...} >> are chart markers for Holmes's own web page.
      const answer = (out.result ?? '').replace(/^\s*<<\s*\{.*\}\s*>>\s*$/gm, '').trim()
      if (answer) {
        const used = out.total_tokens ? ` · ${out.num_llm_calls ?? '?'} model calls, ${out.total_tokens.toLocaleString('en-GB')} tokens` : ''
        return { answer: answer.slice(0, 120_000), via: via + used }
      }
    } catch { /* reported below as no answer */ }
  }
  if (!r.ok) {
    // Stopping tsh does not stop the container, which would go on spending credit.
    await remote(op, t.host, t.login, `${docker}docker rm -f ${name} >/dev/null 2>&1; true`, 'holmes clean-up')
  }
  // What it says when it fails may quote the key.
  const said = redact(r.stdout.trim().split('\n').pop() ?? '').slice(0, 300)
  return { answer: '', via, problem: `HolmesGPT gave no answer. ${said || r.problem}` }
}
