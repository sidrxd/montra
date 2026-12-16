/**
 * The session cookie's format, shared by the proxy (which only peeks at it) and
 * the server (which verifies it). No Node-only imports here.
 *
 *   <base64url(JSON payload)>.<base64url(HMAC-SHA256 of the first part)>
 *
 * The payload is signed, not encrypted: it holds a username, a session version
 * and an expiry, nothing secret.
 */

export const SESSION_COOKIE = 'montra_session'
export const SESSION_DAYS = 7

export interface SessionPayload {
  /** Username. */
  u: string
  /** The account's session version; bumping it signs out every device. */
  v: number
  /** Expiry, seconds since the epoch. */
  exp: number
}

function b64urlDecode(s: string): string {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4))
  return atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad)
}

/**
 * Read the payload WITHOUT checking the signature. Only for the proxy's
 * optimistic redirect; anything that grants access verifies it fully.
 */
export function peekPayload(token: string | undefined, nowSec: number): SessionPayload | null {
  if (!token) return null
  const [body] = token.split('.')
  if (!body) return null
  try {
    const p = JSON.parse(b64urlDecode(body)) as SessionPayload
    if (typeof p.u !== 'string' || typeof p.exp !== 'number' || p.exp <= nowSec) return null
    return p
  } catch {
    return null
  }
}

/** Only same-site paths, so a crafted ?next= cannot send someone to another site. */
export function safeNext(next: unknown): string {
  const s = typeof next === 'string' ? next : ''
  if (!s.startsWith('/') || s.startsWith('//') || s.startsWith('/\\')) return '/'
  if (s.startsWith('/login') || s.startsWith('/setup')) return '/'
  return s
}
