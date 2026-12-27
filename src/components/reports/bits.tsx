import { SOURCE_NAME, STATUS_WORD, type Cell, type CellState, type Source, type Status } from '@/lib/reports/types'

export const STATUS_LED: Record<Status, string> = { critical: 'alarm', attention: 'warn', nodata: 'unknown', good: 'live' }
const CELL_LED: Record<Exclude<CellState, 'none'>, string> = { critical: 'alarm', attention: 'warn', good: 'live', failed: 'unknown' }
const CELL_WORD: Record<CellState, string> = { critical: 'Critical', attention: 'Attention', good: 'Good', failed: 'Not read', none: 'Not covered' }

export function StatusLamp({ status }: { status: Status }) {
  return <span className="led shrink-0" data-on={STATUS_LED[status]} aria-hidden />
}

/** A lamp when the source looked, a hatched slot when it does not cover this server: the mark "nobody knows" has everywhere. */
export function CellLamp({ c, source }: { c: Cell; source: Source }) {
  const says = `${SOURCE_NAME[source]}: ${CELL_WORD[c.state]}. ${c.text}`
  return (
    <span className="inline-flex items-center" title={says}>
      {c.state === 'none' ? <span className="hatch block h-2.5 w-4 rounded-[1px] bg-rail" aria-hidden /> : <span className="led" data-on={CELL_LED[c.state]} aria-hidden />}
      <span className="sr-only">{says}</span>
    </span>
  )
}

/** The last month, oldest first. A day without a report is a gap, not a good day. */
export function Strip({ days }: { days: { day: string; status: Status | null }[] }) {
  const COLOUR: Record<Status, string> = { critical: 'bg-alarm', attention: 'bg-warn', nodata: 'hatch bg-rail', good: 'bg-live-lamp' }
  return (
    <ol className="flex gap-[3px]" aria-label="Status on each of the last 30 days">
      {days.map((d) => {
        const says = `${d.day}: ${d.status ? STATUS_WORD[d.status] : 'no report'}`
        return <li key={d.day} title={says} className={`h-6 min-w-0 flex-1 rounded-[1px] ${d.status ? COLOUR[d.status] : 'border border-line-soft'}`}><span className="sr-only">{says}</span></li>
      })}
    </ol>
  )
}
