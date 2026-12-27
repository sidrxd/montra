import 'server-only'
import { aRead, GrafanaError } from './http'
import { getRoutes } from './notify'
import { deliveriesFor, type Delivery } from './route-sim'
import type { Op, Reducer, RuleForm } from './model'

/**
 * "Would fire now for N series": the rule's query run through Grafana's datasource
 * proxy (read token), then the same reduce and threshold Grafana would apply. It shows
 * what would fire if the rule ran now, before anything is saved.
 */

export const STORM_CONFIRM = 50
export const STORM_REFUSE = 500

export interface PreviewSeries {
  labels: Record<string, string>
  value: number | null
  firing: boolean
  deliveries: Delivery[]
}

export interface Preview {
  ok: boolean
  error?: string
  total: number
  firing: number
  series: PreviewSeries[]
  storm: 'none' | 'confirm' | 'refuse'
  rendered?: { summary: string; description: string }
  ranAt: string
}

interface PromResult { status: string; data?: { resultType: string; result: Array<{ metric: Record<string, string>; value?: [number, string]; values?: Array<[number, string]> }> }; error?: string }

function reduce(values: number[], r: Reducer): number | null {
  const v = values.filter((x) => Number.isFinite(x))
  if (!v.length) return null
  switch (r) {
    case 'last': return v[v.length - 1]
    case 'mean': return v.reduce((a, b) => a + b, 0) / v.length
    case 'max': return Math.max(...v)
    case 'min': return Math.min(...v)
    case 'sum': return v.reduce((a, b) => a + b, 0)
    case 'count': return v.length
  }
}

export function passes(x: number | null, op: Op, a: number, b?: number): boolean {
  if (x === null) return false
  switch (op) {
    case 'gt': return x > a
    case 'gte': return x >= a
    case 'lt': return x < a
    case 'lte': return x <= a
    case 'eq': return x === a
    case 'ne': return x !== a
    case 'within_range': return x > Math.min(a, b ?? a) && x < Math.max(a, b ?? a)
    case 'outside_range': return x < Math.min(a, b ?? a) || x > Math.max(a, b ?? a)
  }
}

/** Render the placeholders most templates here use, against one real series. Others are left as written. */
export function renderTemplate(t: string, labels: Record<string, string>, value: number | null): string {
  return t
    .replace(/\{\{-?\s*\$labels\.([a-zA-Z_][a-zA-Z0-9_]*)\s*-?\}\}/g, (_, k: string) => labels[k] ?? `<${k} missing>`)
    .replace(/\{\{-?\s*index\s+\$labels\s+"([^"]+)"\s*-?\}\}/g, (_, k: string) => labels[k] ?? `<${k} missing>`)
    .replace(/\{\{-?\s*printf\s+"%\.(\d)f"\s+\$values\.[A-Z]\.Value\s*-?\}\}/g, (_, d: string) => (value === null ? '?' : value.toFixed(Number(d))))
    .replace(/\{\{-?\s*\$values\.[A-Z]\.Value\s*-?\}\}/g, () => (value === null ? '?' : String(value)))
    .replace(/\{\{-?\s*\$value\s*-?\}\}/g, () => (value === null ? '?' : String(value)))
    .replace(/\{\{-?\s*humanize\s+\$value\s*-?\}\}/g, () => (value === null ? '?' : humanize(value)))
}
const humanize = (v: number) => (Math.abs(v) >= 1e9 ? `${(v / 1e9).toFixed(1)}G` : Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `${(v / 1e3).toFixed(1)}k` : String(Math.round(v * 100) / 100))

export async function previewRule(f: RuleForm): Promise<Preview> {
  const ranAt = new Date().toISOString()
  const empty = (error: string): Preview => ({ ok: false, error, total: 0, firing: 0, series: [], storm: 'none', ranAt })
  if (!f.expr.trim()) return empty('Write a query first.')
  const ds = `/api/datasources/proxy/uid/${encodeURIComponent(f.datasourceUid)}/api/v1`
  let res: PromResult
  try {
    if (f.instant) {
      res = await aRead<PromResult>(`${ds}/query?${new URLSearchParams({ query: f.expr })}`)
    } else {
      const end = Math.floor(Date.now() / 1000)
      const step = Math.max(15, Math.round(f.window / 120))
      res = await aRead<PromResult>(`${ds}/query_range?${new URLSearchParams({ query: f.expr, start: String(end - f.window), end: String(end), step: String(step) })}`)
    }
  } catch (e) {
    const msg = e instanceof GrafanaError && typeof e.body === 'object' && e.body && 'error' in e.body ? String((e.body as { error: unknown }).error) : e instanceof Error ? e.message : String(e)
    return empty(`The query failed: ${msg}`)
  }
  if (res.status !== 'success' || !res.data) return empty(`The query failed: ${res.error ?? 'no data returned'}`)
  if (res.data.resultType === 'scalar' || res.data.resultType === 'string') return empty('The query returns a single number, not series. Alert rules need series (one per host, mount, unit...).')

  let tree = null
  try { tree = await getRoutes() } catch { tree = null }
  const receiver = f.route.mode === 'contact' ? f.route.receiver : null

  const series: PreviewSeries[] = res.data.result.map((s) => {
    const values = s.values ? s.values.map((v) => Number(v[1])) : s.value ? [Number(s.value[1])] : []
    const value = reduce(values, f.reducer)
    const firing = passes(value, f.op, f.threshold, f.threshold2)
    const labels = { ...s.metric, ...f.labels, alertname: f.title || '(unnamed)' }
    delete (labels as Record<string, string>).__name__
    return { labels, value, firing, deliveries: firing ? deliveriesFor(tree, labels, receiver) : [] }
  })
  series.sort((a, b) => Number(b.firing) - Number(a.firing) || (b.value ?? -Infinity) - (a.value ?? -Infinity))
  const firing = series.filter((s) => s.firing)
  const first = firing[0] ?? series[0]
  return {
    ok: true,
    total: series.length,
    firing: firing.length,
    series: series.slice(0, 200),
    storm: firing.length > STORM_REFUSE ? 'refuse' : firing.length > STORM_CONFIRM ? 'confirm' : 'none',
    rendered: first ? {
      summary: renderTemplate(f.annotations.summary ?? '', first.labels, first.value),
      description: renderTemplate(f.annotations.description ?? '', first.labels, first.value),
    } : undefined,
    ranAt,
  }
}
