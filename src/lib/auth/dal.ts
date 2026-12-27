import 'server-only'
import { cache } from 'react'
import { cookies } from 'next/headers'
import { io } from 'next/cache'
import { redirect } from 'next/navigation'
import { verifyToken } from './session'
import { SESSION_COOKIE } from './token'
import { findUser, type Role } from './users'

/**
 * The one place that decides who is asking. Every data reader and every
 * Server Action calls requireUser() or requireAdmin() itself, close to the
 * data, rather than trusting that the proxy or a layout already checked.
 */

export interface CurrentUser {
  username: string
  role: Role
  /** This account signs in with a second step. Turning it on ends every older session, so a live session here has passed it. */
  twoStep: boolean
}

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value
  if (!token) return null
  // Reading the clock is request-time work; without this, a background re-render of a
  // page (after a settings save) fails with "unstable value Date.now()".
  await io()
  const p = verifyToken(token, Math.floor(Date.now() / 1000))
  if (!p) return null
  const u = findUser(p.u)
  // A removed account, or one whose password changed since this cookie was issued.
  if (!u || u.sessionVersion !== p.v) return null
  return { username: u.username, role: u.role, twoStep: Boolean(u.totp) }
})

export async function requireUser(): Promise<CurrentUser> {
  const u = await getCurrentUser()
  if (!u) redirect('/login')
  return u
}

/** For Server Actions: never redirects, so a form can say why it was refused. */
export async function adminOrReason(): Promise<{ user: CurrentUser } | { error: string }> {
  const u = await getCurrentUser()
  if (!u) return { error: 'Your session has ended. Sign in again.' }
  if (u.role !== 'admin') return { error: 'Only an admin can change this.' }
  return { user: u }
}

/** Silences and pausing: an operator (on call) or an admin. */
export async function operatorOrReason(): Promise<{ user: CurrentUser } | { error: string }> {
  const u = await getCurrentUser()
  if (!u) return { error: 'Your session has ended. Sign in again.' }
  if (u.role !== 'admin' && u.role !== 'operator') return { error: 'Only an operator or an admin can do this.' }
  return { user: u }
}
