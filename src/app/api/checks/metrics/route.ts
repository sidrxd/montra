import { timingSafeEqual } from 'node:crypto'
import { decrypt } from '@/lib/store'
import { checksSettings } from '@/lib/checks/store'
import { metricsText } from '@/lib/checks/metrics'

/**
 * Third-party check results for a Prometheus scraper (Alloy). No MONTRA session here, so it is
 * let through the front door and checked by its own bearer token (Third parties › Settings).
 */
export async function GET(req: Request) {
  const want = decrypt(checksSettings().metricsToken || '') ?? ''
  const got = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  const ok = want.length > 0 && got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want))
  if (!ok) return Response.json({ error: 'Not authorized.' }, { status: 401 })
  return new Response(metricsText(), { headers: { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8', 'Cache-Control': 'no-store' } })
}
