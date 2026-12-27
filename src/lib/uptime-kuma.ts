import 'server-only'
import { io } from 'next/cache'
import { getConfig } from './config'
import { requireUser } from './auth/dal'

/**
 * Uptime Kuma, read from its own /metrics endpoint.
 *
 * Deliberately NOT read through Grafana. Uptime Kuma's whole value to this
 * estate is that it shares no parts with the monitoring pipeline (its own host,
 * its own Telegram bot). If VictoriaMetrics or Grafana stops, the probes inside
 * that pipeline go quiet; Uptime Kuma goes red. Reading it directly keeps that
 * independence visible here: with Grafana down, this panel still answers.
 *
 * The endpoint takes HTTP basic auth where the password is an API key and the
 * username is ignored. Until a key exists Kuma accepts the admin password there
 * instead; this app never holds that. Adding a monitor is separate, and needs a
 * sign-in: see lib/kuma/write.ts.
 */

export type MonitorStatus = 'up' | 'down' | 'pending' | 'maintenance'

export interface UptimeMonitor {
  id: string
  name: string
  type: string
  /** What it checks: the URL, or host[:port] for ping and port monitors. */
  target: string
  /** Lower-cased hostname, for joining onto nginx server names. */
  hostname: string | null
  status: MonitorStatus | null
  /** Last check, milliseconds. Null when Kuma has none. */
  responseMs: number | null
  /** How much of the last 24 hours it was up, 0 to 1. */
  upDay: number | null
  /** Days until the certificate expires; null for monitors without TLS. */
  certDays: number | null
  certValid: boolean | null
}

export type Uptime =
  | { state: 'unconfigured' }
  | { state: 'error'; message: string }
  | { state: 'ok'; monitors: UptimeMonitor[]; readAt: string }

const STATUS: Record<string, MonitorStatus> = { '0': 'down', '1': 'up', '2': 'pending', '3': 'maintenance' }

/** Prometheus text format, only as much of it as Kuma emits. */
export function parseMetrics(text: string) {
  const out: Array<{ name: string; labels: Record<string, string>; value: number }> = []
  for (const line of text.split('\n')) {
    if (!line || line.startsWith('#')) continue
    const m = line.match(/^([a-zA-Z_:][\w:]*)(?:\{(.*)\})?\s+(\S+)/)
    if (!m) continue
    const labels: Record<string, string> = {}
    for (const l of (m[2] ?? '').matchAll(/(\w+)="((?:[^"\\]|\\.)*)"/g)) {
      labels[l[1]] = l[2].replace(/\\"/g, '"').replace(/\\n/g, '\n').replace(/\\\\/g, '\\')
    }
    out.push({ name: m[1], labels, value: Number(m[3]) })
  }
  return out
}

const real = (v?: string) => (v && v !== 'null' && v !== 'undefined' ? v : '')

/** The hostname a URL names, or null. Kuma fills monitor_url with a bare
 *  "https://" on ping and port monitors, which names nothing. */
function urlHost(url: string): string | null {
  if (!url) return null
  try { return new URL(url).hostname.toLowerCase() || null } catch { return null }
}

export function monitorsFrom(text: string): UptimeMonitor[] {
  const byId = new Map<string, UptimeMonitor>()
  for (const s of parseMetrics(text)) {
    if (!s.name.startsWith('monitor_')) continue
    const l = s.labels
    const id = real(l.monitor_id) || real(l.monitor_name)
    if (!id) continue
    let m = byId.get(id)
    if (!m) {
      const fromUrl = urlHost(real(l.monitor_url))
      const url = fromUrl ? real(l.monitor_url) : ''
      const host = real(l.monitor_hostname)
      const port = real(l.monitor_port)
      m = {
        id,
        name: real(l.monitor_name) || id,
        type: real(l.monitor_type) || 'unknown',
        target: url || (host ? (port ? `${host}:${port}` : host) : ''),
        hostname: fromUrl ?? (host ? host.toLowerCase() : null),
        status: null,
        responseMs: null,
        upDay: null,
        certDays: null,
        certValid: null,
      }
      byId.set(id, m)
    }
    const v = s.value
    if (!Number.isFinite(v)) continue
    if (s.name === 'monitor_status') m.status = STATUS[String(v)] ?? null
    else if (s.name === 'monitor_response_time') m.responseMs = v >= 0 ? v : null
    else if (s.name === 'monitor_uptime_ratio') { if (l.window === '1d') m.upDay = v }
    else if (s.name === 'monitor_cert_days_remaining') m.certDays = v
    else if (s.name === 'monitor_cert_is_valid') m.certValid = v === 1
  }
  return [...byId.values()]
}

/**
 * Where a person opens Uptime Kuma, or null when all that is known is this
 * server's own way in (a tunnel on 127.0.0.1), which no browser elsewhere can use.
 */
export async function kumaPage(): Promise<string | null> {
  const { url, publicUrl } = (await getConfig()).uptimeKuma
  if (publicUrl.value) return publicUrl.value.replace(/\/+$/, '')
  const host = urlHost(url.value)
  return host && host !== 'localhost' && !host.startsWith('127.') ? url.value.replace(/\/+$/, '') : null
}

export async function getUptime(): Promise<Uptime> {
  // A live read stamped with the time it happened: tell Next this is request-time
  // work, so it stops prerendering here instead of baking a timestamp into the page.
  await io()
  // Close to the data: nothing is read for a visitor who is not signed in.
  await requireUser()
  return readUptime()
}

/** The same for MONTRA's own background work, where nobody is signed in. Never for a page or a route. */
export async function readUptime(): Promise<Uptime> {
  const kuma = (await getConfig()).uptimeKuma
  const url = kuma.url.value
  const apiKey = kuma.apiKey.value
  if (!url || !apiKey) return { state: 'unconfigured' }
  let res: Response
  try {
    res = await fetch(`${url.replace(/\/$/, '')}/metrics`, {
      headers: { Authorization: `Basic ${Buffer.from(`:${apiKey}`).toString('base64')}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(8_000),
    })
  } catch {
    return {
      state: 'error',
      message: `Uptime Kuma did not answer at ${url}. Is the tunnel up? tsh ssh -N -L 3001:127.0.0.1:3001 ops@kuma-host`,
    }
  }
  if (res.status === 401 || res.status === 403) {
    return { state: 'error', message: 'Uptime Kuma rejected the API key (401). It may have been deleted or have expired.' }
  }
  if (!res.ok) return { state: 'error', message: `Uptime Kuma returned ${res.status} for /metrics.` }
  return { state: 'ok', monitors: monitorsFrom(await res.text()), readAt: new Date().toISOString() }
}
