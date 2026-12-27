import 'server-only'
import { getConfig } from './config'
import { SourceError } from './teleport'
import type { AlertRule, Severity } from './types'

async function gf<T>(path: string, init?: RequestInit): Promise<T> {
  const { grafana } = await getConfig()
  if (!grafana.url.value || !grafana.token.value) {
    throw new SourceError('grafana', 'Grafana is not connected. An admin can connect it in Settings.')
  }
  const res = await fetch(`${grafana.url.value.replace(/\/$/, '')}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${grafana.token.value}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  })
  if (res.status === 401 || res.status === 403) {
    throw new SourceError('grafana', 'Grafana rejected the token (401/403). It may be revoked or lack permission.')
  }
  if (!res.ok) {
    throw new SourceError('grafana', `Grafana returned ${res.status} for ${path}`)
  }
  return res.json() as Promise<T>
}

/**
 * Run a PromQL instant query THROUGH Grafana's datasource proxy.
 *
 * Deliberate: it means this app needs one credential and no direct network path
 * to VictoriaMetrics, whose port is firewalled to an explicit allowlist. Adding
 * this app's address to that allowlist would be a second thing to maintain, and
 * an allowlist that silently drops a quiet client leaves a host unwatched.
 */
export async function query(promql: string, at?: number): Promise<Array<{ metric: Record<string, string>; value: number }>> {
  const uid = await metricsUid()
  const params = new URLSearchParams({ query: promql })
  if (at != null) params.set('time', String(at))
  const data = await gf<{ status: string; data?: { result?: Array<{ metric: Record<string, string>; value: [number, string] }> } }>(
    `/api/datasources/proxy/uid/${uid}/api/v1/query?${params.toString()}`,
  )
  if (data.status !== 'success') throw new SourceError('metrics', 'Query was rejected by the datasource.')
  return (data.data?.result ?? []).map((r) => ({ metric: r.metric, value: Number(r.value[1]) }))
}

async function metricsUid(): Promise<string> {
  const uid = (await getConfig()).grafana.metricsDatasourceUid.value
  if (!uid) throw new SourceError('metrics', 'No metrics datasource is chosen. An admin can set it in Settings.')
  return uid
}

/**
 * A PromQL range query, through the same datasource proxy. Times are unix seconds; each series
 * comes back as [seconds, value] pairs, with steps that had no reading simply absent.
 */
export async function queryRange(
  promql: string, start: number, end: number, step: number,
): Promise<Array<{ metric: Record<string, string>; values: Array<[number, number]> }>> {
  const uid = await metricsUid()
  const params = new URLSearchParams({ query: promql, start: String(start), end: String(end), step: String(step) })
  const data = await gf<{ status: string; data?: { result?: Array<{ metric: Record<string, string>; values: Array<[number, string]> }> } }>(
    `/api/datasources/proxy/uid/${uid}/api/v1/query_range?${params.toString()}`,
  )
  if (data.status !== 'success') throw new SourceError('metrics', 'Query was rejected by the datasource.')
  return (data.data?.result ?? []).map((r) => ({
    metric: r.metric,
    values: r.values.map(([t, v]) => [Number(t), Number(v)] as [number, number]),
  }))
}

/** A single scalar, or null when the query returned nothing. Never 0 as a stand-in. */
export async function scalar(promql: string): Promise<number | null> {
  const r = await query(promql)
  return r.length ? r[0].value : null
}

function severityFrom(labels: Record<string, string> | undefined): Severity {
  const s = (labels?.severity ?? '').toLowerCase()
  if (s.startsWith('crit') || s === 'major') return 'critical'
  if (s.startsWith('warn') || s === 'minor') return 'warning'
  return 'info'
}

interface RulerResponse {
  data?: {
    groups?: Array<{
      name: string
      file?: string
      folderUid?: string
      interval?: number
      rules?: Array<{
        name: string
        state?: string
        health?: string
        labels?: Record<string, string>
        lastEvaluation?: string
        evaluationTime?: number
        lastError?: string
        isPaused?: boolean
        uid?: string
      }>
    }>
  }
}

/** Every Grafana-managed alert rule, with its live state. */
export async function getAlertRules(): Promise<AlertRule[]> {
  const data = await gf<RulerResponse>('/api/prometheus/grafana/api/v1/rules')
  const out: AlertRule[] = []
  for (const g of data.data?.groups ?? []) {
    for (const r of g.rules ?? []) {
      const state = r.isPaused
        ? 'paused'
        : ((r.state ?? 'inactive').toLowerCase() as AlertRule['state'])
      out.push({
        uid: r.uid ?? `${g.name}/${r.name}`,
        title: r.name,
        folder: g.file ?? g.folderUid ?? '',
        group: g.name,
        state,
        health: r.health ?? 'unknown',
        severity: severityFrom(r.labels),
        lastEvaluation: r.lastEvaluation,
        evaluationMs: r.evaluationTime != null ? Math.round(r.evaluationTime * 1000) : undefined,
        error: r.lastError ?? null,
      })
    }
  }
  return out
}
