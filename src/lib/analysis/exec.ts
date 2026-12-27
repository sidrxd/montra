import 'server-only'
import { getConfig } from '../config'
import { tshWith, SourceError } from '../teleport'

/**
 * Running a command on a fleet host, for analysis only.
 *
 * Everything goes through `tsh ssh`, with the words becoming argv for tsh
 * directly — `execFile`, never a shell on the MONTRA machine. That is the same
 * path MONTRA's terminal already sanctions.
 *
 * INJECTION, and why operator text is base64 on the wire:
 * `tsh ssh host <words>` hands those words to a shell ON THE REMOTE HOST. So
 * while nothing can be injected into MONTRA, anything interpolated into a
 * remote command line is interpreted there. Every command in the catalogue is
 * a fixed string written in this repo; the only operator-supplied value is the
 * analysis question, and it crosses as base64 and is decoded on the far side.
 * The base64 alphabet is [A-Za-z0-9+/=], which no shell treats specially, so
 * the question cannot end a quote, start a subshell, or chain a second command.
 * Never interpolate raw operator text into a remote command line.
 */

/** Hostnames as Teleport spells them, and nothing else. */
export const HOST = /^[A-Za-z0-9][A-Za-z0-9._-]{0,252}$/
const LOGIN = /^[a-z_][a-z0-9_.-]{0,31}$/
const B64 = /^[A-Za-z0-9+/=]*$/

/**
 * Whose Teleport sign-in a command runs under.
 *
 * Analysis never runs as MONTRA. MONTRA's own Teleport identity is the
 * `montra-inventory` bot, created with every node label and no logins so that
 * it can list the fleet and reach none of it — deliberately, and worth keeping.
 * Every command here therefore borrows the signed-in admin's own certificates,
 * the same ones the terminal uses, which also means the fleet's audit log shows
 * a person rather than a service account.
 */
export interface Operator {
  /** The MONTRA account this run belongs to. */
  username: string
  /** That account's Teleport folder, from `openTeleportHome`. */
  home: string
}

export interface RemoteResult {
  ok: boolean
  stdout: string
  /** Empty when the command ran. Set when tsh or the command itself failed. */
  problem: string
  ms: number
}

/**
 * Run one fixed command on one host. `command` must be literal text from this
 * repo; see the injection note above before passing anything else.
 */
export async function remote(op: Operator, host: string, login: string, command: string, label = 'command', timeoutMs = 60_000, input?: string): Promise<RemoteResult> {
  const started = Date.now()
  if (!HOST.test(host)) return { ok: false, stdout: '', problem: `${host} does not look like a hostname.`, ms: 0 }
  if (!LOGIN.test(login)) return { ok: false, stdout: '', problem: `${login} does not look like a login.`, ms: 0 }
  if (!op.home) return { ok: false, stdout: '', problem: 'No Teleport sign-in was supplied for this run.', ms: 0 }

  const t = (await getConfig()).teleport
  try {
    const stdout = await tshWith(
      { tshPath: t.tshPath.value, identityFile: t.identityFile.value, proxy: t.proxy.value, home: op.home },
      ['ssh', '--', `${login}@${host}`, command],
      timeoutMs,
      input,
    )
    return { ok: true, stdout, problem: '', ms: Date.now() - started }
  } catch (e) {
    const problem = e instanceof SourceError ? e.message : e instanceof Error ? e.message : String(e)
    // A non-zero exit is an answer too (a scanner finding something, a unit that
    // is not there). The caller decides; it is not automatically a failure.
    const stdout = typeof (e as { stdout?: string }).stdout === 'string' ? (e as { stdout: string }).stdout : ''
    return { ok: false, stdout, problem: `${label}: ${problem.split('\n')[0].slice(0, 300)}`, ms: Date.now() - started }
  }
}

/**
 * Encode text for safe transport inside a remote command line. `decode` is the
 * shell fragment that turns it back into exactly ONE argument.
 *
 * The double quotes are part of the fragment on purpose. Base64 stops the text
 * being run as shell, but an unquoted $(...) is still split on spaces and
 * globbed: a prompt became dozens of arguments, and a log line containing
 * `--model x` would have been read as a flag by whatever received it.
 */
export function asRemoteText(value: string): { b64: string; decode: string } {
  const b64 = Buffer.from(value, 'utf8').toString('base64')
  if (!B64.test(b64)) throw new Error('base64 contained an unexpected character; refusing to build a remote command.')
  return { b64, decode: `"$(printf %s ${b64} | base64 -d)"` }
}

/** How this login can reach Docker on a host, if it can. */
export interface DockerAccess {
  usable: boolean
  /** False when the check itself could not run, which says nothing about the host. */
  known: boolean
  /** Goes in front of every docker or trivy command. */
  prefix: '' | 'sudo -n '
  detail: string
}

/**
 * Can this login drive Docker here, directly or through sudo?
 *
 * `sudo -n` never waits: it fails at once when a password is needed. Plain
 * `sudo` would wait for a password nobody can type, and the run would look like
 * a slow model. At first only plain `docker` was tried, so a host where
 * sudo needs no password was reported as blocked when it was not.
 */
export async function dockerUsable(op: Operator, host: string, login: string): Promise<DockerAccess> {
  const r = await remote(
    op, host, login,
    'if docker ps >/dev/null 2>&1; then echo direct; elif sudo -n docker ps >/dev/null 2>&1; then echo viasudo; else echo none; fi',
    'docker check',
  )
  if (/\bdirect\b/.test(r.stdout)) return { usable: true, known: true, prefix: '', detail: `${login} can use Docker on ${host}.` }
  if (/\bviasudo\b/.test(r.stdout)) return { usable: true, known: true, prefix: 'sudo -n ', detail: `${login} can use Docker on ${host} through sudo.` }
  if (/\bnone\b/.test(r.stdout)) {
    return { usable: false, known: true, prefix: '', detail: `${login} cannot use Docker on ${host}: it is not in the docker group, and sudo there asks for a password.` }
  }
  return { usable: false, known: false, prefix: '', detail: r.problem || 'The check returned no answer.' }
}

/**
 * Is a binary on PATH for this login?
 *
 * Three answers, not two, and the third is the point. This returned a plain
 * boolean at first, which meant a check that could not run at all —
 * host unreachable, Teleport refusing the login, tsh not signed in — came back
 * `false` and was reported to the operator as "that binary is not installed".
 * That is the probe announcing its own failure as a finding about the subject,
 * which is the exact mistake this whole feature exists to make visible. On the
 * live MONTRA, whose Teleport bot identity is deliberately denied SSH, it would
 * have said "Trivy is not installed" about every host in the fleet.
 *
 * So: `yes` means present, `no` means absent, and anything else means we do not
 * know and must say so.
 */
export type BinaryCheck =
  | { present: true }
  | { present: false; known: true }
  | { present: false; known: false; problem: string }

export async function haveBinary(op: Operator, host: string, login: string, bin: string): Promise<BinaryCheck> {
  if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(bin)) {
    return { present: false, known: false, problem: `${bin} is not a name this will look for.` }
  }
  const r = await remote(op, host, login, `command -v ${bin} >/dev/null 2>&1 && echo yes || echo no`, `${bin} check`)
  if (/\byes\b/.test(r.stdout)) return { present: true }
  if (/\bno\b/.test(r.stdout)) return { present: false, known: true }
  return { present: false, known: false, problem: r.problem || 'The check returned neither answer.' }
}
