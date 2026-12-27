/**
 * Turning an HTTP answer or a network error into an outcome. Pure, for `node --test`.
 * Catalog entries call `byStatus` first, then apply their own success test.
 */
import type { Kind, Outcome } from './types'

export const TIMEOUT_MS = 10_000
export const DEFAULT_WARN_MS = 3_000

const fail = (kind: Kind, reason: string, http: number | undefined, ms: number): Outcome => ({ status: 'fail', kind, reason, http, ms })

/**
 * The verdict an HTTP status alone decides, or null when the answer is a 2xx/3xx
 * and the check's own success test should decide.
 */
export function byStatus(http: number, ms: number, what = 'The provider'): Outcome | null {
  if (http === 401 || http === 403) return fail('key', `${what} rejected the key (${http}). It may have expired, been revoked, or lack a permission.`, http, ms)
  if (http === 402) return fail('billing', `${what} wants payment (402). Check the account's billing.`, http, ms)
  if (http === 429) return fail('quota', `${what} is limiting requests (429): a quota is used up or the rate limit was hit.`, http, ms)
  if (http >= 500) return fail('provider', `${what} answered with an error of its own (${http}).`, http, ms)
  if (http >= 400) return fail('request', `${what} refused the request (${http}). The check's settings are probably wrong.`, http, ms)
  return null
}

/** A network-level failure, from a fetch or socket error. */
export function byError(e: unknown, ms: number): Outcome {
  const err = e as { name?: string; code?: string; cause?: { code?: string; message?: string }; message?: string }
  const code = err?.cause?.code ?? err?.code ?? ''
  const msg = `${err?.cause?.message ?? ''} ${err?.message ?? ''}`
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError' || code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT' || code === 'UND_ERR_HEADERS_TIMEOUT') {
    return fail('timeout', `No answer within ${Math.round(TIMEOUT_MS / 1000)} s.`, undefined, ms)
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return fail('unreachable', 'The name did not resolve (DNS).', undefined, ms)
  if (code === 'ECONNREFUSED') return fail('unreachable', 'The connection was refused.', undefined, ms)
  if (code === 'ECONNRESET' || code === 'EPIPE' || code === 'UND_ERR_SOCKET') return fail('unreachable', 'The connection was dropped.', undefined, ms)
  if (/CERT|SSL|TLS|self.signed|certificate/i.test(code + msg)) return fail('tls', 'The secure connection failed (certificate or TLS).', undefined, ms)
  return fail('unreachable', `The request failed: ${code || (err?.message ?? 'unknown error').slice(0, 120)}.`, undefined, ms)
}

/** Pass, or warn when slower than the threshold. */
export function passOrSlow(reason: string, http: number | undefined, ms: number, warnMs = DEFAULT_WARN_MS): Outcome {
  if (ms > warnMs) return { status: 'warn', kind: 'slow', reason: `${reason} But it took ${(ms / 1000).toFixed(1)} s (over ${(warnMs / 1000).toFixed(1)} s).`, http, ms }
  return { status: 'pass', reason, http, ms }
}

/** Warn when a number read from the provider is under the threshold the user set. */
export function lowOr(o: Outcome, value: number, threshold: number | null, label: string, unit = ''): Outcome {
  const withValue: Outcome = { ...o, value: { label, n: value, unit } }
  if (o.status === 'fail') return withValue
  if (threshold != null && value <= 0) return { ...withValue, status: 'fail', kind: 'billing', reason: `${label} is ${value}${unit ? ' ' + unit : ''}: used up.` }
  if (threshold != null && value < threshold) return { ...withValue, status: 'warn', kind: 'low', reason: `${label} is ${value}${unit ? ' ' + unit : ''}, under your threshold of ${threshold}.` }
  return withValue
}

/** Remove every secret value (and common encodings of it) from text before it is stored. */
export function scrub(text: string, secrets: string[], max = 200): string {
  let t = text
  for (const s of secrets) {
    if (!s || s.length < 4) continue
    for (const v of new Set([s, encodeURIComponent(s), Buffer.from(s).toString('base64')])) t = t.split(v).join('[secret]')
  }
  // Bearer tokens and long key-like runs that were not configured values (a provider echoing a key back).
  t = t.replace(/(bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi, '$1[secret]')
  return t.replace(/\s+/g, ' ').trim().slice(0, max)
}

/** Days from now until an ISO date or a ms timestamp; rounded down. */
export function daysUntil(when: number, now: number): number {
  return Math.floor((when - now) / 86_400_000)
}
