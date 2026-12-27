/**
 * Shared shapes for third-party checks. Pure: no server-only imports, so the
 * schedule maths and the judging rules can be tested with `node --test`.
 */

export type Status = 'pass' | 'warn' | 'fail'

/** Why a check did not pass. Drives the wording and the metrics label. */
export type Kind =
  | 'key'          // 401/403 or the provider's own "invalid key"
  | 'billing'      // 402, or a balance at zero
  | 'quota'        // 429, or a quota used up
  | 'provider'     // 5xx
  | 'request'      // another 4xx: usually our settings are wrong
  | 'unreachable'  // DNS, refused, reset
  | 'timeout'
  | 'tls'
  | 'unexpected'   // 2xx but the success test failed
  | 'slow'         // warn: over the latency threshold
  | 'low'          // warn: balance or quota under the threshold
  | 'expiring'     // warn: certificate or key close to expiry
  | 'config'       // the check itself cannot run (a missing value)

export interface Outcome {
  status: Status
  kind?: Kind
  /** One line, in plain words, never containing a secret. */
  reason: string
  http?: number
  ms: number
  /** A number the check read: balance, quota left, days to expiry. */
  value?: { label: string; n: number; unit?: string }
  /** At most 200 characters of the answer, with every secret scrubbed. Only for failures. */
  excerpt?: string
}

export type Schedule =
  | { kind: 'every'; minutes: number }
  | { kind: 'daily'; at: string }
  | { kind: 'weekly'; day: number; at: string }

export type Tier = 'free' | 'metered' | 'canary'

export type Category =
  | 'cloud' | 'maps' | 'messaging' | 'push' | 'payments' | 'ai' | 'kyc' | 'ops' | 'generic'

export const CATEGORY_WORDS: Record<Category, string> = {
  cloud: 'Cloud, storage and security',
  maps: 'Maps, geocoding, routing and weather',
  messaging: 'Messaging, SMS, email and telephony',
  push: 'Push notifications and sign-in',
  payments: 'Payments and billing',
  ai: 'AI, voice and real-time',
  kyc: 'KYC, tax and government',
  ops: 'Observability, CRM, support, e-commerce and IoT',
  generic: 'Your own',
}

export const PRODUCTS = ['Product A', 'Product B', 'Internal'] as const

export interface Field {
  key: string
  label: string
  /** Secret values are encrypted at rest and never sent back to a browser. */
  secret?: boolean
  required?: boolean
  placeholder?: string
  hint?: string
  /** A pattern the value must match, with what to say when it does not. */
  pattern?: { re: RegExp; says: string }
  /** For a choice of a few values. */
  options?: string[]
  /** Multi-line (a service-account JSON, a private key). */
  multiline?: boolean
}
