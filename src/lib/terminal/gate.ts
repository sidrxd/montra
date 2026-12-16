import 'server-only'
import { getCurrentUser, type CurrentUser } from '../auth/dal'

/**
 * Who may use the terminal, checked on every request: a signed-in admin, from
 * this site. Requests that act (create, type, end) must also carry this site's
 * own Origin, so another site cannot drive a terminal with someone's cookie.
 */

export const TERMINAL_ROLE = 'admin'

export async function terminalGate(req: Request, acts: boolean): Promise<{ user: CurrentUser; ip: string } | Response> {
  const user = await getCurrentUser()
  if (!user) return Response.json({ error: 'Sign in to MONTRA first.' }, { status: 401 })
  if (user.role !== TERMINAL_ROLE) return Response.json({ error: 'Only an admin can use the terminal.' }, { status: 403 })

  const site = req.headers.get('sec-fetch-site')
  if (site && site !== 'same-origin') return Response.json({ error: 'Cross-site requests are refused.' }, { status: 403 })
  if (acts) {
    const origin = req.headers.get('origin')
    const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host')
    let same = false
    try { same = Boolean(origin && host && new URL(origin).host === host) } catch { same = false }
    if (!same) return Response.json({ error: 'Cross-site requests are refused.' }, { status: 403 })
  }
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'direct'
  return { user, ip }
}

/** Whole numbers within a range, or the fallback. */
export function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' ? Math.round(v) : NaN
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}
