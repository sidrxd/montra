import 'server-only'
import { getCurrentUser, requireUser, type CurrentUser } from '../auth/dal'

/**
 * These pages are a map of our weak points, on a site anyone can reach. So a password alone
 * does not open them: the account must be an operator or admin, with two-step sign-in on.
 */
const refusal = (u: CurrentUser) => (u.role === 'viewer' ? 'role' : !u.twoStep ? 'two-step' : null)

export async function securityAccess(): Promise<{ user: CurrentUser; refused: 'role' | 'two-step' | null }> {
  const user = await requireUser()
  return { user, refused: refusal(user) }
}

/** For Server Actions. */
export async function securityOrReason(): Promise<{ user: CurrentUser } | { error: string }> {
  const user = await getCurrentUser()
  if (!user) return { error: 'Your session has ended. Sign in again.' }
  const no = refusal(user)
  if (no) return { error: no === 'role' ? 'Only an operator or an admin can do this.' : 'Turn on two-step sign-in for your account first.' }
  return { user }
}
