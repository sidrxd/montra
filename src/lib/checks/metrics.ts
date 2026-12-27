import 'server-only'
import { templateFor } from './catalog'
import { listChecks, readState } from './store'

/**
 * Prometheus text for /api/checks/metrics, for Alloy on montra-host to scrape, so failures can
 * become ordinary Grafana alerts (plan, section 3.5). Labels carry names, never values.
 */
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, ' ').replace(/"/g, '\\"')
const STATUS_N = { pass: 0, warn: 1, fail: 2 } as const

export function metricsText(): string {
  const st = readState()
  const out: string[] = [
    '# HELP montra_check_up 1 when the check last passed or warned, 0 when it failed (confirmed).',
    '# TYPE montra_check_up gauge',
    '# HELP montra_check_status 0 pass, 1 warn, 2 fail (confirmed).',
    '# TYPE montra_check_status gauge',
    '# HELP montra_check_latency_seconds How long the last run took.',
    '# TYPE montra_check_latency_seconds gauge',
    '# HELP montra_check_last_run_timestamp_seconds When the check last ran.',
    '# TYPE montra_check_last_run_timestamp_seconds gauge',
    '# HELP montra_check_value A number the check read: balance, quota left, days to expiry.',
    '# TYPE montra_check_value gauge',
    '# HELP montra_check_enabled 1 when the check is scheduled, 0 when paused.',
    '# TYPE montra_check_enabled gauge',
  ]
  for (const d of listChecks()) {
    const t = templateFor(d.template)
    const s = st.checks[d.id]
    const lbl = `check="${esc(d.name)}",id="${d.id}",provider="${esc(t?.provider ?? d.template)}",category="${t?.category ?? 'generic'}",product="${esc(d.products.join(',') || 'none')}"`
    out.push(`montra_check_enabled{${lbl}} ${d.enabled ? 1 : 0}`)
    if (!s?.confirmed || !s.last) continue
    out.push(`montra_check_up{${lbl},kind="${s.last.kind ?? ''}"} ${s.confirmed === 'fail' ? 0 : 1}`)
    out.push(`montra_check_status{${lbl}} ${STATUS_N[s.confirmed]}`)
    out.push(`montra_check_latency_seconds{${lbl}} ${(s.last.ms / 1000).toFixed(3)}`)
    if (s.lastRunAt) out.push(`montra_check_last_run_timestamp_seconds{${lbl}} ${Math.floor(s.lastRunAt / 1000)}`)
    if (s.last.value) out.push(`montra_check_value{${lbl},what="${esc(s.last.value.label)}",unit="${esc(s.last.value.unit ?? '')}"} ${s.last.value.n}`)
  }
  return out.join('\n') + '\n'
}
