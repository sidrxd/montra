import 'server-only'
import { byError, DEFAULT_WARN_MS, scrub } from './judge'
import { call } from './http'
import { templateFor } from './catalog'
import { appendResult, getCheck, openSecrets, patchState, type CheckDef, type Run } from './store'
import type { RunCtx, Template } from './template'
import type { Outcome } from './types'

const RUN_LIMIT_MS = 30_000 // a whole check, however many requests it makes
const CONFIRM_AFTER_MS = 20_000
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Run a template with plain values (from a saved check, or a form being tested). Never throws. */
export async function execute(tpl: Template, plain: Record<string, string>, secretValues: string[]): Promise<Outcome> {
  for (const f of tpl.fields) {
    const v = (plain[f.key] ?? '').trim()
    if (f.required && !v) return { status: 'fail', kind: 'config', reason: `${f.label} is not set.`, ms: 0 }
    if (v && f.pattern && !f.pattern.re.test(v)) return { status: 'fail', kind: 'config', reason: `${f.label}: ${f.pattern.says}`, ms: 0 }
  }
  const val = (k: string) => (plain[k] ?? '').trim()
  const ctx: RunCtx = {
    v: val,
    n: (k) => { const s = val(k); const x = Number(s); return s && Number.isFinite(x) ? x : null },
    call,
    warnMs: Number(val('warnMs')) || DEFAULT_WARN_MS,
    now: Date.now(),
  }
  const t0 = performance.now()
  let o: Outcome
  try {
    o = await Promise.race([
      tpl.run(ctx),
      sleep(RUN_LIMIT_MS).then((): Outcome => ({ status: 'fail', kind: 'timeout', reason: `The check did not finish within ${RUN_LIMIT_MS / 1000} s.`, ms: RUN_LIMIT_MS })),
    ])
  } catch (e) {
    o = byError(e, Math.round(performance.now() - t0))
  }
  const secrets = secretValues.filter(Boolean)
  return {
    ...o,
    reason: scrub(o.reason, secrets, 300),
    excerpt: o.status === 'fail' && o.excerpt ? scrub(o.excerpt, secrets, 200) : undefined,
  }
}

function plainOf(def: CheckDef) {
  const secrets = openSecrets(def)
  return { plain: { ...def.values, ...secrets }, secrets: Object.values(secrets) }
}

/**
 * Run a saved check and record it. A scheduled failure is retried once, 20 s later, before it
 * counts; a run-now failure is shown at once and confirmed by the scheduler 20 s later, so the
 * person who pressed the button is not kept waiting and nobody is told about a blip.
 */
export async function runCheck(id: string, how: Run): Promise<Outcome | null> {
  const def = getCheck(id)
  if (!def) return null
  const tpl = templateFor(def.template)
  let o: Outcome
  let flaky = false
  if (!tpl) {
    o = { status: 'fail', kind: 'config', reason: `This check's kind (${def.template}) is no longer in MONTRA's catalog.`, ms: 0 }
  } else {
    const { plain, secrets } = plainOf(def)
    o = await execute(tpl, plain, secrets)
    if (o.status === 'fail' && o.kind !== 'config' && how !== 'now') {
      await sleep(CONFIRM_AFTER_MS)
      const again = await execute(tpl, plain, secrets)
      if (again.status !== 'fail') {
        flaky = true
        o = { ...again, reason: `${again.reason} (It failed once first: ${o.reason})` }
      } else {
        o = again
      }
    }
  }
  record(def, o, how, flaky)
  return o
}

function record(def: CheckDef, o: Outcome, how: Run, flaky: boolean) {
  const at = Date.now()
  appendResult(def.id, { at, how, status: o.status, kind: o.kind, reason: o.reason, http: o.http, ms: o.ms, value: o.value, flaky: flaky || undefined, excerpt: o.excerpt })
  patchState(def.id, (s) => {
    const next = { ...s, lastRunAt: at, last: { ...o, how, flaky: flaky || undefined } }
    // A failure counts once confirmed: after the scheduled retry, or by the confirming run.
    // A run-now failure waits for its confirming run; a pass or a warning counts at once.
    const confirmed = o.status !== 'fail' || how !== 'now' || o.kind === 'config'
    if (confirmed) {
      if (s.confirmed !== o.status) { next.confirmed = o.status; next.confirmedSince = at }
      next.confirmAt = undefined
    } else if (s.confirmed !== 'fail') {
      next.confirmAt = at + CONFIRM_AFTER_MS
    }
    return next
  })
}
