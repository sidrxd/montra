/**
 * Just enough Socket.IO to talk to Uptime Kuma, over plain HTTP long-polling.
 *
 * Uptime Kuma has no write API over HTTP. Its own pages add a monitor through
 * Socket.IO, so MONTRA does the same. Long-polling rather than a WebSocket,
 * because it is ordinary GETs and POSTs: whatever already carries /metrics here
 * (an SSH tunnel, or the Teleport application tunnel on the server) carries it.
 * Uptime Kuma sends only text packets, so binary ones are ignored.
 *
 * No 'server-only' and no "@/" imports: `node --test` runs this file directly.
 */

export type LinkProblem = 'unreachable' | 'timeout' | 'protocol'

export class KumaLinkError extends Error {
  kind: LinkProblem
  constructor(kind: LinkProblem, message: string) {
    super(message)
    this.name = 'KumaLinkError'
    this.kind = kind
  }
}

type Listener = (event: string, args: unknown[]) => void

export interface KumaLink {
  /** Send an event and wait for Uptime Kuma's answer to it. */
  ask(event: string, ...args: unknown[]): Promise<unknown>
  /** Hear everything Uptime Kuma sends by itself. Returns the way to stop. */
  on(listener: Listener): () => void
  close(): Promise<void>
}

/** Several packets can share one HTTP body, separated by this. */
const SEPARATOR = '\x1e'

/**
 * Uptime Kuma accepts a connection before it is listening on it: it first reads
 * its settings, and anything sent in that moment is dropped without an answer.
 * One of these comes last, once every handler is in place.
 */
const READY = new Set(['loginRequired', 'autoLogin'])

function asLinkError(e: unknown, base: string): KumaLinkError {
  if (e instanceof KumaLinkError) return e
  const name = (e as { name?: string })?.name
  if (name === 'TimeoutError') return new KumaLinkError('timeout', 'Uptime Kuma did not finish answering in time.')
  return new KumaLinkError('unreachable', `Nothing answered at ${base}.`)
}

/**
 * Open one short-lived connection. Everything on it, waits included, ends after
 * `timeoutMs`, so a Kuma that stops answering can never hold a request forever.
 */
export async function openLink(address: string, timeoutMs = 40_000): Promise<KumaLink> {
  const base = address.replace(/\/+$/, '')
  const root = `${base}/socket.io/?EIO=4&transport=polling`
  const stop = new AbortController()
  const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(timeoutMs)])

  const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  const listeners = new Set<Listener>()
  let nextId = 0
  let dead: Error | null = null
  let sid = ''

  const http = async (init?: RequestInit): Promise<string> => {
    let res: Response
    try {
      // A redirect here means a sign-in page in front of Kuma, not Kuma: never follow it.
      res = await fetch(sid ? `${root}&sid=${encodeURIComponent(sid)}` : root, { ...init, cache: 'no-store', redirect: 'manual', signal })
      if (res.ok) return await res.text()
    } catch (e) {
      throw asLinkError(e, base)
    }
    throw new KumaLinkError('protocol', `The address answered ${res.status}, which is not Uptime Kuma's live connection.`)
  }

  const fail = (e: unknown) => {
    if (dead) return
    dead = asLinkError(e, base)
    for (const w of waiting.values()) w.reject(dead)
    waiting.clear()
    stop.abort()
  }

  // Engine.IO allows one POST at a time per connection, so sends queue.
  let sending: Promise<unknown> = Promise.resolve()
  const send = (packet: string) => {
    const mine = sending.then(() => http({ method: 'POST', headers: { 'content-type': 'text/plain;charset=UTF-8' }, body: packet }))
    sending = mine
    mine.catch(fail)
  }

  let onReady: () => void = () => {}
  const receive = (packet: string) => {
    if (packet === '2') return send('3') // a ping; unanswered, Kuma hangs up
    if (packet[0] === '1') return fail(new KumaLinkError('protocol', 'Uptime Kuma closed the connection.'))
    if (packet[0] !== '4') return
    const kind = packet[1]
    if (kind === '0') return // connected, but not listening yet: see READY
    if (kind === '1' || kind === '4') return fail(new KumaLinkError('protocol', 'Uptime Kuma refused the connection.'))
    if (kind !== '2' && kind !== '3') return
    const m = packet.slice(2).match(/^(\d*)(\[[\s\S]*)$/)
    if (!m) return
    const args = JSON.parse(m[2]) as unknown[]
    if (kind === '3') {
      const w = waiting.get(Number(m[1]))
      waiting.delete(Number(m[1]))
      w?.resolve(args[0])
    } else {
      const event = String(args[0])
      if (READY.has(event)) onReady()
      for (const l of listeners) l(event, args.slice(1))
    }
  }

  const hello = await http()
  if (!hello.startsWith('0{')) throw new KumaLinkError('protocol', `The address ${base} answered, but not as Uptime Kuma.`)
  sid = String((JSON.parse(hello.slice(1)) as { sid?: string }).sid ?? '')

  const ready = new Promise<void>((resolve, reject) => {
    onReady = resolve
    signal.addEventListener('abort', () => reject(dead ?? asLinkError(signal.reason, base)), { once: true })
  })
  send('40')
  void (async () => {
    while (!dead) for (const p of (await http()).split(SEPARATOR)) receive(p)
  })().catch(fail)
  await ready

  return {
    ask(event, ...args) {
      if (dead) return Promise.reject(dead)
      const id = nextId++
      return new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject })
        send(`42${id}${JSON.stringify([event, ...args])}`)
      })
    },
    on(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    async close() {
      if (dead) return
      // Say goodbye so Kuma drops the session now rather than at its next missed ping.
      const bye = sending.then(() => http({ method: 'POST', headers: { 'content-type': 'text/plain;charset=UTF-8' }, body: '1' })).catch(() => {})
      dead = new KumaLinkError('protocol', 'The connection was closed.')
      await Promise.race([bye, new Promise((r) => setTimeout(r, 1_000))])
      stop.abort()
    },
  }
}
