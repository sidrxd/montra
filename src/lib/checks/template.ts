import 'server-only'
import type { Category, Field, Outcome, Schedule, Tier } from './types'
import { call, type Req, type Res } from './http'
import { byError, byStatus, passOrSlow } from './judge'

export interface RunCtx {
  /** A setting or a decrypted secret; '' when it was not given. */
  v: (key: string) => string
  /** A number setting; null when blank or not a number. */
  n: (key: string) => number | null
  call: (req: Req) => Promise<Res>
  warnMs: number
  now: number
}

/** One kind of check, reviewed like code. See the plan, section 3.1. */
export interface Template {
  id: string
  name: string
  provider: string
  category: Category
  /** One line: what it calls and what a pass proves. */
  what: string
  /** The provider's documentation for the call this check makes. */
  docs: string
  /** 'docs': matched to the provider's documentation; 'live': also run against the real API. */
  verified: 'docs' | 'live'
  tier: Tier
  /** For metered and canary checks: what one run costs or sends. */
  unitCost?: string
  defaultSchedule: Schedule
  fields: Field[]
  /** The smallest permission a key for this check needs, or a warning when the provider has none. */
  leastPrivilege?: string
  /** The most often it may run, in minutes, when stricter than its tier's floor (APNs token rules, rate limits). */
  floorMinutes?: number
  /** What to check before trusting it: a known-bad key test still owed, a caveat from the docs. */
  caveat?: string
  run(ctx: RunCtx): Promise<Outcome>
}

/**
 * The common shape of most checks: one request, then the status, then the check's own test.
 * `test` returns null for a pass, or the outcome to report instead.
 */
export async function httpCheck(ctx: RunCtx, req: Req, o: {
  what: string
  ok: string
  /** Runs first, for providers that say "bad key" or "no balance" in the body or with an odd status. */
  pre?: (r: Res) => Outcome | null
  test?: (r: Res) => Outcome | null
  /** False for answers that carry secrets or customer data: nothing of the body is ever kept. */
  keepBody?: boolean
}): Promise<Outcome> {
  const t0 = performance.now()
  let r: Res
  try {
    r = await ctx.call(req)
  } catch (e) {
    return byError(e, Math.round(performance.now() - t0))
  }
  const body = o.keepBody === false ? undefined : r.text.slice(0, 400)
  const early = o.pre?.(r)
  if (early) return { ...early, http: r.http, ms: r.ms, excerpt: early.status === 'fail' ? body : undefined }
  const bad = byStatus(r.http, r.ms, o.what)
  if (bad) return { ...bad, excerpt: body }
  if (r.http >= 300) return { status: 'fail', kind: 'unexpected', reason: `${o.what} answered ${r.http} (a redirect) instead of the API response.`, http: r.http, ms: r.ms }
  const verdict = o.test?.(r)
  if (verdict) return { ...verdict, http: r.http, ms: r.ms, excerpt: verdict.status === 'fail' ? body : undefined }
  return passOrSlow(o.ok, r.http, r.ms, ctx.warnMs)
}

/** A failed success test, with the provider's answer kept for the excerpt. */
export const unexpected = (reason: string, ms = 0): Outcome => ({ status: 'fail', kind: 'unexpected', reason, ms })
export const keyBad = (reason: string): Outcome => ({ status: 'fail', kind: 'key', reason, ms: 0 })
export const billingBad = (reason: string): Outcome => ({ status: 'fail', kind: 'billing', reason, ms: 0 })
export const quotaBad = (reason: string): Outcome => ({ status: 'fail', kind: 'quota', reason, ms: 0 })
export const has = (text: string, ...needles: string[]) => needles.some((n) => text.includes(n))

/** Fields every check has. */
export const COMMON_FIELDS: Field[] = [
  { key: 'warnMs', label: 'Warn when slower than (ms)', placeholder: '3000', pattern: { re: /^\d{3,5}$/, says: 'A number of milliseconds, 100 to 99999.' } },
]

export { call }
