import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'
import { derivedKey } from '../store'
import { SESSION_COOKIE, SESSION_DAYS, type SessionPayload } from './token'

/**
 * Signed, stateless session cookies. Signing out everywhere works by bumping
 * the account's session version, which every cookie carries: a password change
 * does that, so a stolen cookie dies with the old password.
 */

function sign(body: string): string {
  return createHmac('sha256', derivedKey('session')).update(body).digest('base64url')
}

export function issueToken(username: string, version: number, nowSec: number): { token: string; exp: number } {
  const exp = nowSec + SESSION_DAYS * 86400
  const body = Buffer.from(JSON.stringify({ u: username, v: version, exp } satisfies SessionPayload)).toString('base64url')
  return { token: `${body}.${sign(body)}`, exp }
}

export function verifyToken(token: string, nowSec: number): SessionPayload | null {
  const [body, mac] = token.split('.')
  if (!body || !mac) return null
  const want = Buffer.from(sign(body))
  const got = Buffer.from(mac)
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload
    if (typeof p.u !== 'string' || typeof p.v !== 'number' || typeof p.exp !== 'number') return null
    return p.exp > nowSec ? p : null
  } catch {
    return null
  }
}

/** Secure cookies in production. Behind plain HTTP on a non-localhost address, set MONTRA_INSECURE_COOKIES=1. */
function secureCookies() {
  return process.env.NODE_ENV === 'production' && process.env.MONTRA_INSECURE_COOKIES !== '1'
}

export async function startSession(username: string, version: number) {
  const { token, exp } = issueToken(username, version, Math.floor(Date.now() / 1000))
  ;(await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: secureCookies(),
    sameSite: 'lax',
    path: '/',
    expires: new Date(exp * 1000),
  })
}

export async function endSession() {
  ;(await cookies()).delete(SESSION_COOKIE)
}
