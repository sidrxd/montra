import { recordTrial, trialAuthorized } from '@/lib/alerting/trial'

/**
 * Grafana's webhook for rules in trial mode. No MONTRA session here (Grafana sends it),
 * so it is let through the front door and checked by its own bearer secret instead.
 */
export async function POST(req: Request) {
  if (!trialAuthorized(req.headers.get('authorization'))) return Response.json({ error: 'Not authorized.' }, { status: 401 })
  const len = Number(req.headers.get('content-length') ?? '0')
  if (len > 2_000_000) return Response.json({ error: 'Too large.' }, { status: 413 })
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') return Response.json({ error: 'Not JSON.' }, { status: 400 })
  recordTrial(body)
  return new Response(null, { status: 204 })
}
