import type { Status } from '@/lib/checks/types'

export const STATUS_WORD: Record<Status | 'never' | 'paused', string> = { pass: 'Passing', warn: 'Warning', fail: 'Failing', never: 'Not run yet', paused: 'Paused' }
const LAMP: Record<Status | 'never' | 'paused', string> = { pass: 'live', warn: 'warn', fail: 'alarm', never: 'unknown', paused: 'unknown' }

export function CheckLamp({ status }: { status: Status | 'never' | 'paused' }) {
  return <span className="led shrink-0" data-on={LAMP[status]} aria-label={STATUS_WORD[status]} role="img" />
}

/** A strip of the last runs, oldest left: one cell per run, coloured by result. */
export function HistoryStrip({ runs, max = 60 }: { runs: Array<{ at: number; status: Status; reason: string }>; max?: number }) {
  const r = runs.slice(-max)
  if (!r.length) return <p className="text-[13px] text-text-faint">No runs yet.</p>
  const fill = { pass: 'var(--live-lamp)', warn: 'var(--warn)', fail: 'var(--alarm)' } as const
  return (
    <svg viewBox={`0 0 ${r.length * 8} 20`} className="h-5 w-full max-w-[480px]" preserveAspectRatio="none" role="img" aria-label={`Last ${r.length} runs: ${r.filter((x) => x.status === 'fail').length} failed, ${r.filter((x) => x.status === 'warn').length} warned.`}>
      {r.map((x, i) => <rect key={x.at} x={i * 8} y={0} width={6} height={20} rx={1} fill={fill[x.status]}><title>{`${new Date(x.at).toISOString().replace('T', ' ').slice(0, 16)} UTC: ${x.reason}`}</title></rect>)}
    </svg>
  )
}

/** Latency of the last runs as a line, with the largest value labelled. */
export function LatencyLine({ runs, max = 60 }: { runs: Array<{ at: number; ms: number }>; max?: number }) {
  const r = runs.slice(-max)
  if (r.length < 2) return null
  const top = Math.max(...r.map((x) => x.ms), 1)
  const w = 480; const h = 48
  const pts = r.map((x, i) => `${((i / (r.length - 1)) * w).toFixed(1)},${(h - (x.ms / top) * (h - 4) - 2).toFixed(1)}`).join(' ')
  return (
    <figure className="space-y-1">
      <svg viewBox={`0 0 ${w} ${h}`} className="h-12 w-full max-w-[480px]" preserveAspectRatio="none" role="img" aria-label={`Latency of the last ${r.length} runs, highest ${top} ms.`}>
        <polyline points={pts} fill="none" stroke="var(--text-dim)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="text-[12px] text-text-faint">Latency, last {r.length} runs; highest {top} ms</figcaption>
    </figure>
  )
}
