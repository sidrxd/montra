import { clampInt, terminalGate } from '@/lib/terminal/gate'
import { attach, endSession, input, resize, type TermEvent } from '@/lib/terminal/sessions'

type Ctx = { params: Promise<{ id: string }> }

const ID = /^[a-f0-9]{32}$/

/**
 * The session's output, as server-sent events. Closing this stream (leaving or
 * reloading the page) ends the session, which deletes its Teleport sign-in.
 */
export async function GET(req: Request, { params }: Ctx) {
  const gate = await terminalGate(req, false)
  if (gate instanceof Response) return gate
  const { id } = await params
  if (!ID.test(id)) return Response.json({ error: 'No such session.' }, { status: 404 })
  const owner = gate.user.username

  const enc = new TextEncoder()
  let ping: ReturnType<typeof setInterval> | undefined
  let closed = false
  let refused: { error: string; status: number } | null = null

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (e: TermEvent) => {
        if (closed) return
        const frame = e.type === 'data'
          ? `data: ${JSON.stringify(e.data)}\n\n`
          : `event: ${e.type}\ndata: ${JSON.stringify(e.type === 'end' ? e.reason : e.user)}\n\n`
        try { controller.enqueue(enc.encode(frame)) } catch { /* reader gone */ }
        if (e.type === 'end') {
          closed = true
          clearInterval(ping)
          try { controller.close() } catch { /* already closed */ }
        }
      }
      const r = attach(id, owner, send)
      if ('error' in r) { refused = r; closed = true; controller.close(); return }
      // A comment line now and then keeps proxies from closing a quiet stream.
      ping = setInterval(() => { try { controller.enqueue(enc.encode(': ping\n\n')) } catch { /* gone */ } }, 15_000)
      req.signal.addEventListener('abort', () => {
        closed = true
        clearInterval(ping)
        endSession(id, owner, 'The page was closed.')
      })
    },
    cancel() {
      closed = true
      clearInterval(ping)
      endSession(id, owner, 'The page was closed.')
    },
  })
  if (refused) {
    const r = refused as { error: string; status: number }
    return Response.json({ error: r.error }, { status: r.status })
  }

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      // no-transform: compression would hold events back until a buffer fills.
      'Cache-Control': 'no-cache, no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
}

/** Keystrokes and size changes. */
export async function POST(req: Request, { params }: Ctx) {
  const gate = await terminalGate(req, true)
  if (gate instanceof Response) return gate
  const { id } = await params
  if (!ID.test(id)) return Response.json({ error: 'No such session.' }, { status: 404 })

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const owner = gate.user.username
  if (typeof body.cols === 'number' || typeof body.rows === 'number') {
    if (!resize(id, owner, clampInt(body.cols, 20, 400, 100), clampInt(body.rows, 5, 200, 30))) {
      return Response.json({ error: 'That terminal session has ended.' }, { status: 404 })
    }
  }
  if (typeof body.d === 'string' && body.d.length > 0) {
    if (body.d.length > 64 * 1024) return Response.json({ error: 'Too much input at once.' }, { status: 413 })
    if (!input(id, owner, body.d)) return Response.json({ error: 'That terminal session has ended.' }, { status: 404 })
  }
  return new Response(null, { status: 204 })
}

/** End the session now. */
export async function DELETE(req: Request, { params }: Ctx) {
  const gate = await terminalGate(req, true)
  if (gate instanceof Response) return gate
  const { id } = await params
  if (ID.test(id)) endSession(id, gate.user.username, 'You ended the session.')
  return new Response(null, { status: 204 })
}
