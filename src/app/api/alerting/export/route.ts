import { getCurrentUser } from '@/lib/auth/dal'
import { readText } from '@/lib/store'
import { listExports } from '@/lib/alerting/inventory'

/** Download one nightly export. Admins only; secrets in it are already redacted. */
export async function GET(req: Request) {
  const me = await getCurrentUser()
  if (!me) return Response.json({ error: 'Sign in to MONTRA first.' }, { status: 401 })
  if (me.role !== 'admin') return Response.json({ error: 'Only an admin can download exports.' }, { status: 403 })
  const file = new URL(req.url).searchParams.get('file') ?? ''
  if (!listExports().includes(file)) return Response.json({ error: 'No such export.' }, { status: 404 })
  const text = readText(file) ?? ''
  return new Response(text, { headers: { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="${file}"`, 'Cache-Control': 'no-store' } })
}
