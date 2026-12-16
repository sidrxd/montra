import { getInventory } from '@/lib/teleport'
import { getCurrentUser } from '@/lib/auth/dal'

/**
 * The host list for the finder, which can be opened from any page, including
 * pages that never load the fleet. Names and labels only: the same facts the
 * Hosts page already shows, and nothing that could change a server.
 */
export async function GET() {
  // Checked here, not only in the proxy: a route handler answers on its own.
  if (!(await getCurrentUser())) {
    return Response.json({ error: 'Sign in to MONTRA first.' }, { status: 401 })
  }
  try {
    const hosts = await getInventory()
    return Response.json(
      hosts.map((h) => ({
        hostname: h.hostname,
        teleportName: h.teleportName,
        product: h.product ?? null,
        cloud: h.cloud ?? null,
        environment: h.environment ?? null,
      })),
    )
  } catch {
    return Response.json({ error: 'Teleport inventory could not be read' }, { status: 502 })
  }
}
