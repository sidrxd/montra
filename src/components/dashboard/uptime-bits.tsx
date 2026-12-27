import type { ProbeResult } from '@/lib/probes'
import type { MonitorStatus, UptimeMonitor } from '@/lib/uptime-kuma'
import { cn } from '@/lib/utils'

/** Down first, then pending, then maintenance, then up; no data last. */
export const KUMA_ORDER: Array<MonitorStatus | null> = ['down', 'pending', 'maintenance', 'up', null]
export const kumaRank = (s: MonitorStatus | null) => KUMA_ORDER.indexOf(s)

export const KUMA_LABEL: Record<MonitorStatus, string> = {
  down: 'Down',
  pending: 'Pending',
  maintenance: 'Maintenance',
  up: 'Up',
}

/**
 * The lamp a monitor lights. Down blinks red, like a silent host: both mean
 * "cannot be reached". Maintenance is switched off on purpose, so it gets the
 * hatched lens of "not watching", never a calm green. No data is the empty
 * ring of "unknown".
 */
export function KumaLamp({ status, className }: { status: MonitorStatus | null; className?: string }) {
  if (status === 'maintenance') return <span className={cn('led hatch', className)} aria-hidden />
  const on = status === 'down' ? 'alarm' : status === 'pending' ? 'warn' : status === 'up' ? 'live' : 'unknown'
  return <span className={cn('led', className)} data-on={on} data-blink={status === 'down' || undefined} aria-hidden />
}

export function KumaWord({ status }: { status: MonitorStatus | null }) {
  return (
    <span className={cn(
      'shrink-0 text-[13px]',
      status === 'down' ? 'font-semibold text-alarm' : status === 'pending' ? 'text-warn' : status ? 'text-text-dim' : 'text-text-faint',
    )}>
      {status ? KUMA_LABEL[status] : 'No data'}
    </span>
  )
}

export function responseText(ms: number | null) {
  if (ms == null) return '—'
  return ms < 10 ? `${ms.toFixed(1)} ms` : `${Math.round(ms).toLocaleString('en')} ms`
}

/** Kuma's own warning points are 21 and 7 days. */
export function CertText({ m }: { m: UptimeMonitor }) {
  if (m.certValid === false) return <span className="font-semibold text-alarm">Invalid</span>
  if (m.certDays == null) return <span className="text-text-faint">—</span>
  const d = Math.floor(m.certDays)
  const said = d < 0 ? `Expired ${-d} d ago` : d === 1 ? '1 day' : `${d} days`
  return <span className={cn(d <= 7 ? 'font-semibold text-alarm' : d <= 21 ? 'text-warn' : 'text-text-faint')}>{said}</span>
}

/** Monitors are usually named after what they check; show the target only when it adds something. */
export function targetIfDifferent(m: UptimeMonitor) {
  const bare = (v: string) => v.replace(/^https?:\/\//, '').replace(/\/$/, '').toLowerCase()
  return m.target && bare(m.target) !== bare(m.name) ? m.target : null
}

/** A Grafana probe result in words. */
export function probeWord(p: Pick<ProbeResult, 'ok' | 'status'>) {
  if (p.ok) return p.status ? `passing, ${p.status}` : 'passing'
  return p.status ? `failing, ${p.status}` : 'failing, no answer'
}

/** A probed name's lamp. Not probed is a dark lens: the check is not fitted, which is known, not unknown. */
export function ProbeLamp({ result }: { result: Pick<ProbeResult, 'ok' | 'status'> | null | undefined }) {
  if (!result) return <span className="led" aria-hidden />
  return <span className="led" data-on={result.ok ? 'live' : 'alarm'} data-blink={!result.ok || undefined} aria-hidden />
}
