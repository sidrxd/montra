import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { decrypt, derivedKey, encrypt } from '../store'
import { matchStep, newRecoveryCodes, newSecret, normalizeRecovery } from './totp'
import { findUser, patchUser, UserError } from './users'

/**
 * Two-step sign-in for one account: a password, then a code from an
 * authenticator app or a single-use recovery code.
 *
 * Lost phone and no recovery codes: another admin turns it off under
 * Settings / Accounts. If nobody can, delete that account's "totp" entry in
 * users.json in the data folder, which needs the server itself.
 */

const hashRecovery = (code: string) => createHmac('sha256', derivedKey('recovery')).update(normalizeRecovery(code)).digest('base64url')

/** The secret waiting to be proven, made on first ask and kept until then so a reload shows the same one. */
export function beginTwoStep(username: string, fresh = false): string {
  const u = findUser(username)
  if (!u) throw new UserError('There is no such account.')
  const waiting = !fresh && u.totpPending ? decrypt(u.totpPending) : null
  if (waiting) return waiting
  const secret = newSecret()
  patchUser(username, (x) => { x.totpPending = encrypt(secret) })
  return secret
}

export const pendingSecret = (username: string): string | null => {
  const p = findUser(username)?.totpPending
  return p ? decrypt(p) : null
}

/**
 * Turn it on once a code proves the app holds the secret. Every other session
 * of the account ends, so any session left afterwards has passed the second step.
 * Returns the recovery codes, which are never readable again.
 */
export function enableTwoStep(username: string, code: string): { recovery: string[]; version: number } | null {
  const secret = pendingSecret(username)
  if (!secret) return null
  const step = matchStep(secret, code, Date.now())
  if (step == null) return null
  const recovery = newRecoveryCodes()
  const u = patchUser(username, (x) => {
    x.totp = { secret: encrypt(secret), enabledAt: new Date().toISOString(), lastStep: step, recovery: recovery.map(hashRecovery) }
    delete x.totpPending
    x.sessionVersion += 1
  })
  return { recovery, version: u.sessionVersion }
}

export function disableTwoStep(username: string): number {
  return patchUser(username, (x) => { delete x.totp; delete x.totpPending; x.sessionVersion += 1 }).sessionVersion
}

/** Check a code and spend it: an app code cannot be replayed, a recovery code works once. */
export function spendCode(username: string, typed: string): { ok: true; recoveryLeft?: number } | { ok: false } {
  const u = findUser(username)
  if (!u?.totp) return { ok: false }
  const secret = decrypt(u.totp.secret)
  if (secret) {
    const step = matchStep(secret, typed, Date.now(), u.totp.lastStep)
    if (step != null) {
      patchUser(username, (x) => { x.totp!.lastStep = step })
      return { ok: true }
    }
  }
  if (normalizeRecovery(typed).length !== 10) return { ok: false }
  const h = hashRecovery(typed)
  if (!u.totp.recovery.includes(h)) return { ok: false }
  const left = u.totp.recovery.filter((x) => x !== h)
  patchUser(username, (x) => { x.totp!.recovery = left })
  return { ok: true, recoveryLeft: left.length }
}

/* The five minutes between the password and the code. The ticket says only
   "this account's password was right"; it is signed with its own key, so it can
   never be used as a session. */

const TICKET_S = 300
const sign = (body: string) => createHmac('sha256', derivedKey('code-ticket')).update(body).digest('base64url')

export function issueTicket(username: string, version: number, nowSec: number): string {
  const body = Buffer.from(JSON.stringify({ u: username, v: version, exp: nowSec + TICKET_S })).toString('base64url')
  return `${body}.${sign(body)}`
}

export function readTicket(ticket: string, nowSec: number): { u: string; v: number } | null {
  const [body, mac] = ticket.split('.')
  if (!body || !mac) return null
  const want = Buffer.from(sign(body)), got = Buffer.from(mac)
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { u: string; v: number; exp: number }
    return p.exp > nowSec ? { u: p.u, v: p.v } : null
  } catch { return null }
}
