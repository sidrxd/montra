import 'server-only'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { TIMEOUT_MS } from './judge'

export interface Req {
  method?: string
  url: string
  headers?: Record<string, string>
  body?: string | Uint8Array
  timeoutMs?: number
}

export interface Res {
  http: number
  ms: number
  headers: Headers
  text: string
  /** Parsed JSON, or null when the body is not JSON. */
  json: unknown
}

/**
 * For the lab only: `CHECKS_HOST_OVERRIDE="api.openai.com=http://127.0.0.1:3398,…"` sends a
 * provider's requests to the mock instead. Production never sets it; the Third parties page
 * shows a banner whenever it is set, so it cannot be on unnoticed.
 */
export function hostOverrides(): Map<string, string> {
  const m = new Map<string, string>()
  for (const pair of (process.env.CHECKS_HOST_OVERRIDE ?? '').split(',')) {
    const [host, to] = pair.split('=').map((x) => x?.trim())
    if (host && to) m.set(host.toLowerCase(), to.replace(/\/$/, ''))
  }
  return m
}

function routed(url: string): string {
  const o = hostOverrides()
  if (!o.size) return url
  const u = new URL(url)
  const to = o.get(u.host.toLowerCase()) ?? o.get(u.hostname.toLowerCase())
  return to ? `${to}${u.pathname}${u.search}` : url
}

/**
 * One request. Redirects are not followed: an API that redirects (to a login page, say) has
 * changed, and following it could turn that into a false pass. Network errors are thrown for
 * the caller to judge with `byError`.
 */
export async function call(req: Req): Promise<Res> {
  const started = performance.now()
  const res = await fetch(routed(req.url), {
    method: req.method ?? 'GET',
    headers: { 'User-Agent': 'MONTRA-checks/1 (+https://montra.example.com)', ...(req.headers ?? {}) },
    body: req.body as BodyInit | undefined,
    redirect: 'manual',
    signal: AbortSignal.timeout(req.timeoutMs ?? TIMEOUT_MS),
    cache: 'no-store',
  })
  const text = await res.text()
  const ms = Math.round(performance.now() - started)
  let json: unknown = null
  if (text && /json/i.test(res.headers.get('content-type') ?? '') || /^\s*[[{]/.test(text)) {
    try { json = JSON.parse(text) } catch { json = null }
  }
  return { http: res.status, ms, headers: res.headers, text, json }
}

/** Read a field from parsed JSON by a dotted path: "data.balance", "items.0.id". */
export function pick(json: unknown, path: string): unknown {
  let cur: unknown = json
  for (const part of path.split('.').filter(Boolean)) {
    if (cur == null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[part]
  }
  return cur
}

const BLOCKED_V4 = [/^169\.254\./, /^0\./, /^100\.100\.100\.200$/] // link-local / cloud metadata, "this" network, Alibaba metadata
const BLOCKED_NAMES = ['metadata.google.internal', 'metadata', 'instance-data']

/**
 * For checks whose address an admin typed: refuse cloud-metadata and link-local addresses,
 * and MONTRA's own port. Private addresses are allowed (internal health endpoints are a real use)
 * and reported, so the page can say so.
 */
export async function addressProblem(url: string): Promise<{ problem?: string; unresolved?: boolean; private?: boolean; loopback?: boolean }> {
  let u: URL
  try { u = new URL(url) } catch { return { problem: 'That is not a valid address.' } }
  if (!/^https?:$/.test(u.protocol)) return { problem: 'Only http and https addresses can be checked.' }
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (BLOCKED_NAMES.includes(host)) return { problem: 'Cloud metadata addresses cannot be checked.' }
  let addrs: string[]
  try {
    addrs = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address)
  } catch {
    return { problem: `${host} does not resolve.`, unresolved: true }
  }
  for (const a of addrs) {
    const v4 = a.startsWith('::ffff:') ? a.slice(7) : a
    if (BLOCKED_V4.some((re) => re.test(v4)) || /^fe[89ab]/i.test(a)) return { problem: 'Link-local and cloud metadata addresses cannot be checked.' }
    if ((v4 === '127.0.0.1' || a === '::1') && (u.port === '3400' || u.port === (process.env.PORT ?? ''))) return { problem: 'MONTRA cannot check itself this way.' }
  }
  const priv = addrs.some((a) => {
    const v4 = a.startsWith('::ffff:') ? a.slice(7) : a
    return /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(v4) || a === '::1' || /^f[cd]/i.test(a)
  })
  return { private: priv, loopback: addrs.some((a) => /^(::ffff:)?127\./.test(a) || a === '::1') }
}

/**
 * One HTTP/2 request (APNs accepts nothing else). Same result shape as `call`; network errors are
 * thrown. Lab host overrides apply only to http:// targets (h2c), which the mock can serve.
 */
export async function callH2(req: Req): Promise<Res> {
  const { connect } = await import('node:http2')
  const target = new URL(routed(req.url))
  const started = performance.now()
  return new Promise<Res>((resolve, reject) => {
    const client = connect(target.origin)
    const timer = setTimeout(() => { client.destroy(); const e = new Error('timeout'); e.name = 'TimeoutError'; reject(e) }, req.timeoutMs ?? TIMEOUT_MS)
    client.on('error', (e) => { clearTimeout(timer); client.destroy(); reject(e) })
    const stream = client.request({ ':method': req.method ?? 'GET', ':path': target.pathname + target.search, ...(req.headers ?? {}) })
    let status = 0
    const headers = new Headers()
    const chunks: Buffer[] = []
    stream.on('response', (h) => {
      status = Number(h[':status'])
      for (const [k, v] of Object.entries(h)) if (!k.startsWith(':') && v != null) headers.set(k, String(v))
    })
    stream.on('data', (c: Buffer) => chunks.push(c))
    stream.on('end', () => {
      clearTimeout(timer)
      client.close()
      const text = Buffer.concat(chunks).toString('utf8')
      let json: unknown = null
      try { json = text ? JSON.parse(text) : null } catch { json = null }
      resolve({ http: status, ms: Math.round(performance.now() - started), headers, text, json })
    })
    stream.on('error', (e) => { clearTimeout(timer); client.destroy(); reject(e) })
    if (req.body) stream.end(req.body); else stream.end()
  })
}
