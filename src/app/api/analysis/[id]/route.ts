import { getCurrentUser } from '@/lib/auth/dal'
import { get } from '@/lib/analysis/store'
import { TERMINAL_ROLE } from '@/lib/terminal/gate'

type Ctx = { params: Promise<{ id: string }> }

const ID = /^[0-9a-f-]{36}$/i

/**
 * One run, in full, for the page that is watching it.
 *
 * Admins only, like starting one. The evidence was gathered with an admin's own
 * Teleport access: log lines, processes and open ports from a fleet host. Any
 * signed-in account being able to read it would hand that access to viewers.
 */
export async function GET(req: Request, { params }: Ctx) {
  const user = await getCurrentUser()
  if (!user) return Response.json({ error: 'Sign in to MONTRA first.' }, { status: 401 })
  if (user.role !== TERMINAL_ROLE) return Response.json({ error: 'Only an admin can read an analysis.' }, { status: 403 })

  const { id } = await params
  if (!ID.test(id)) return Response.json({ error: 'Not a run id.' }, { status: 400 })

  const run = get(id)
  if (!run) {
    return Response.json(
      { error: 'That run is not here. Runs older than the last forty keep only their summary; run the analysis again to see its evidence.' },
      { status: 404 },
    )
  }
  return Response.json({ run }, { headers: { 'Cache-Control': 'no-store' } })
}
