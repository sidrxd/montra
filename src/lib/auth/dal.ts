import 'server-only'
import { cache } from 'react'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { verifyToken } from './session'
import { SESSION_COOKIE } from './token'
import { findUser, type Role } from './users'

/**
 * The one place that decides who is asking. Every data reader and every
 * Server Action calls requireUser() or requireAdmin() itself, close to the
 * data, rather than trusting that the proxy or a layout already checked.
 */

export interface CurrentUser { username: string; role: Role }

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value
  if (!token) return null
  const p = verifyToken(token, Math.floor(Date.now() / 1000))
  if (!p) return null
  const u = findUser(p.u)
  // A removed account, or one whose password changed since this cookie was issued.
  if (!u || u.sessionVersion !== p.v) return null
  return { username: u.username, role: u.role }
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
