import type { NextRequest } from 'next/server'
import { getCurrentUser } from '@/lib/auth/dal'
import { getHostHistory, knownInstance, windowFromSearch } from '@/lib/host-history'

/**
 * A host's history for the bench page's charts: a preset (?range=7d) or a zoomed stretch
 * (?from=&to=, unix seconds). Read-only, like everything the dashboards show.
 */
export async function GET(req: NextRequest) {
  // Checked here, not only in the proxy: a route handler answers on its own.
  if (!(await getCurrentUser())) {
    return Response.json({ error: 'Sign in to MONTRA first.' }, { status: 401 })
  }
  const sp = req.nextUrl.searchParams
  const instance = sp.get('instance') ?? ''
  const known = await knownInstance(instance)
  if (known === 'down') return Response.json({ error: 'The metrics store could not be read.' }, { status: 502 })
  if (known === 'no') return Response.json({ error: 'No host reports metrics under that name.' }, { status: 404 })
  const asked = await windowFromSearch({ range: sp.get('range'), from: sp.get('from'), to: sp.get('to') })
  if (!asked) return Response.json({ error: 'That stretch of time could not be read.' }, { status: 400 })
  try {
    return Response.json(await getHostHistory(instance, asked.w), { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return Response.json({ error: 'The metrics store could not be read.' }, { status: 502 })
  }
}
