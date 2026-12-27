import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

/**
 * Time-based one-time codes (RFC 6238): SHA-1, 6 digits, 30 seconds, the only
 * settings every authenticator app supports. Pure functions, no I/O.
 */

const STEP_S = 30
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function base32(buf: Uint8Array): string {
  let bits = 0, value = 0, out = ''
  for (const b of buf) {
    value = (value << 8) | b
    bits += 8
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5 }
    value &= (1 << bits) - 1
  }
  if (bits) out += ALPHABET[(value << (5 - bits)) & 31]
  return out
}

export function unbase32(s: string): Buffer {
  let bits = 0, value = 0
  const out: number[] = []
  for (const c of s.toUpperCase().replace(/[^A-Z2-7]/g, '')) {
    value = (value << 5) | ALPHABET.indexOf(c)
    bits += 5
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8 }
    value &= (1 << bits) - 1
  }
  return Buffer.from(out)
}

export const newSecret = (): string => base32(randomBytes(20))
export const stepAt = (ms: number): number => Math.floor(ms / 1000 / STEP_S)

export function codeAt(secret: string, step: number, digits = 6): string {
  const msg = Buffer.alloc(8)
  msg.writeBigUInt64BE(BigInt(step))
  const h = createHmac('sha1', unbase32(secret)).update(msg).digest()
  const o = h[h.length - 1] & 15
  return String((h.readUInt32BE(o) & 0x7fffffff) % 10 ** digits).padStart(digits, '0')
}

/**
 * The time step a code belongs to, or null. Accepts one step either side for a
 * phone clock that drifts, and never a step at or before `lastStep`, so a code
 * that was seen or overheard cannot be used twice.
 */
export function matchStep(secret: string, code: string, now: number, lastStep = 0): number | null {
  const typed = code.replace(/\s/g, '')
  if (!/^\d{6}$/.test(typed)) return null
  const at = stepAt(now)
  for (const step of [at, at - 1, at + 1]) {
    if (step <= lastStep) continue
    if (timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(typed))) return step
  }
  return null
}

/** What the QR code holds. */
export function otpauthUri(secret: string, account: string, issuer = 'MONTRA'): string {
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}`
}

/** Eight single-use codes for a lost phone, e.g. `k7fq2-m9xwp`: 50 bits each. */
export function newRecoveryCodes(): string[] {
  return Array.from({ length: 8 }, () => {
    const s = base32(randomBytes(7)).toLowerCase().slice(0, 10)
    return `${s.slice(0, 5)}-${s.slice(5)}`
  })
}

export const normalizeRecovery = (s: string): string => s.toLowerCase().replace(/[^a-z2-7]/g, '')
