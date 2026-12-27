import { listAuthorized, readBody, saveList } from '@/lib/security/lists'
import { takeOpen } from '@/lib/security/open-watch'
import { takeReport } from '@/lib/security/program-watch'

const SAID = { 200: 'Saved.', 400: 'Not a software list.', 413: 'Too large.', 429: 'Already received a few minutes ago.' }

/**
 * Our servers send their weekly software list here, what their watcher for miners sees, and once
 * a day which files their websites hand to anybody.
 * No MONTRA session: each server has its own pass, good for itself only.
 */
export async function POST(req: Request) {
  const server = req.headers.get('x-server') ?? ''
  if (!listAuthorized(server, req.headers.get('authorization'))) return Response.json({ error: 'Not authorized.' }, { status: 401 })
  const take = { watch: takeReport, open: takeOpen }[req.headers.get('x-kind') ?? '']
  if (take) {
    const text = req.body && await readBody(req.body, 64_000)
    return text && await take(server, text.toString('utf8')) ? Response.json({ ok: SAID[200] }) : Response.json({ error: 'Not a report.' }, { status: 400 })
  }
  const status = await saveList(server, req.body)
  return Response.json({ [status === 200 ? 'ok' : 'error']: SAID[status] }, { status })
}
