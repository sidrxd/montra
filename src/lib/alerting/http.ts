import 'server-only'
import { getConfig } from '../config'

/**
 * Grafana's alerting APIs. Two tokens, never mixed:
 *  - reads use the dashboard token (Viewer is enough);
 *  - writes use GRAFANA_ALERTS_TOKEN (Editor, proven sufficient in the lab), loaded only here.
 *
 * Writes send X-Disable-Provenance unless Grafana's UI has been locked for alerting
 * (Phase 5). Locking is one-way in Grafana: a resource written without the header can
 * no longer be edited in Grafana's UI, and cannot be written back as unlocked.
 */

export class GrafanaError extends Error {
  constructor(public status: number, message: string, public body?: unknown) {
    super(message)
    this.name = 'GrafanaError'
  }
}

/**
 * Grafana on SQLite answers 500 ("database is locked") when it is busy. Reads are retried
 * twice with a short pause; writes never are, because a write that timed out may have
 * happened, and the change pipeline reads back to find out instead.
 */
async function call<T>(token: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await callOnce<T>(token, method, path, body, headers)
    } catch (e) {
      const retry = method === 'GET' && attempt < 2 && e instanceof GrafanaError && (e.status >= 500 || e.status === 0)
      if (!retry) throw e
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1) ** 2))
    }
  }
}

async function callOnce<T>(token: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const { grafana } = await getConfig()
  const base = grafana.url.value.replace(/\/$/, '')
  if (!base) throw new GrafanaError(0, 'Grafana is not connected. An admin can connect it in Settings.')
  let res: Response
  try {
    res = await fetch(base + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    throw new GrafanaError(0, 'Grafana did not answer. Nothing was changed.')
  }
  const text = await res.text()
  let json: unknown = null
  try { json = text ? JSON.parse(text) : null } catch { json = text }
  if (!res.ok) {
    const msg = typeof json === 'object' && json && 'message' in json ? String((json as { message: unknown }).message) : `HTTP ${res.status}`
    if (res.status === 401) throw new GrafanaError(401, 'Grafana rejected the token. It may have been revoked.', json)
    if (res.status === 403) throw new GrafanaError(403, `Grafana refused: the token lacks permission. ${msg}`, json)
    if (res.status === 409) throw new GrafanaError(409, 'Someone changed this in Grafana since you opened it. Reload to see their version.', json)
    throw new GrafanaError(res.status, `Grafana answered ${res.status}: ${msg}`, json)
  }
  return json as T
}

export async function aRead<T>(path: string): Promise<T> {
  const { grafana } = await getConfig()
  if (!grafana.token.value) throw new GrafanaError(0, 'Grafana is not connected. An admin can connect it in Settings.')
  return call<T>(grafana.token.value, 'GET', path)
}

export async function writesConfigured(): Promise<{ ok: true } | { ok: false; reason: string }> {
  const { grafana } = await getConfig()
  if (!grafana.url.value) return { ok: false, reason: 'Grafana is not connected.' }
  if (!grafana.alertsToken.value) return { ok: false, reason: 'Alert editing needs its own Grafana token (Editor role). An admin can add it under Settings, Connections, Grafana.' }
  return { ok: true }
}

export async function locked(): Promise<boolean> {
  return (await getConfig()).alerting.lockGrafanaUI.value === '1'
}

export async function aWrite<T>(method: 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown, opts: { forceProvenance?: boolean } = {}): Promise<T> {
  const { grafana } = await getConfig()
  if (!grafana.alertsToken.value) throw new GrafanaError(0, 'Alert editing is not set up: no Grafana editing token.')
  const lock = opts.forceProvenance || (await locked())
  return call<T>(grafana.alertsToken.value, method, path, body, lock ? {} : { 'X-Disable-Provenance': 'true' })
}

/** Calls that need the write token but never change provenance (silences, test-send). */
export async function aAct<T>(method: 'POST' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const { grafana } = await getConfig()
  if (!grafana.alertsToken.value) throw new GrafanaError(0, 'Alert editing is not set up: no Grafana editing token.')
  return call<T>(grafana.alertsToken.value, method, path, body)
}

/** Stable JSON for comparing two versions of a resource (keys sorted, volatile fields dropped). */
export function stable(v: unknown, drop: string[] = ['updated', 'version', 'provenance', 'id']): string {
  const walk = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(walk)
    if (x && typeof x === 'object') {
      return Object.fromEntries(Object.entries(x as Record<string, unknown>)
        .filter(([k]) => !drop.includes(k))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v2]) => [k, walk(v2)]))
    }
    return x
  }
  return JSON.stringify(walk(v))
}
