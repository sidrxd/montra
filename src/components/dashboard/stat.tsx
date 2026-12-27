import { cn } from '@/lib/utils'

type Tone = 'neutral' | 'live' | 'warn' | 'alarm'

/**
 * One figure, read off a panel.
 *
 * A measured value is printed; an unmeasured one is a hatched slot with the
 * reason beneath it. The hatching is the same mark the floor uses, so "nobody
 * knows" looks identical everywhere and never resembles a zero.
 */
export function Stat({
  label, value, hint, tone = 'neutral', unavailable, share,
}: {
  label: string
  value: number | string | null
  hint?: string
  tone?: Tone
  unavailable?: string
  /** 0-1. Draws a thin coverage bar beneath the figure. */
  share?: number | null
}) {
  const unknown = value === null || value === -1

  const colour =
    tone === 'alarm' ? 'text-alarm'
    : tone === 'warn' ? 'text-warn'
    : tone === 'live' ? 'text-live'
    : 'text-text'

  return (
    <div className="flex min-w-0 flex-col gap-2 px-4 py-3.5">
      <span className="text-[13px] text-text-dim">{label}</span>
      {unknown ? (
        <span className="hatch block h-[26px] w-16 rounded-[2px] bg-rail" aria-label="not measured" />
      ) : (
        <span className={cn('font-plate tnum text-[30px] font-semibold leading-[26px] tracking-[-0.01em]', colour)}>
          {value}
        </span>
      )}
      {share != null && !unknown && (
        <span className="block h-[3px] w-full rounded-[1px] bg-rail" aria-hidden>
          <span
            className={cn('block h-full rounded-[1px]', tone === 'alarm' ? 'bg-[var(--seg-alarm)]' : 'bg-[var(--seg-live)]')}
            style={{ width: `${Math.round(Math.max(0, Math.min(1, share)) * 100)}%` }}
          />
        </span>
      )}
      <span className="text-[12.5px] leading-tight text-text-faint">
        {unknown ? (unavailable ?? 'Not measured') : (hint ?? ' ')}
      </span>
    </div>
  )
}

/** A row of readouts in one cabinet, divided by its own frame. */
export function StatRow({ children, cols = 6 }: { children: React.ReactNode; cols?: 4 | 6 }) {
  return (
    <section
      aria-label="Readings"
      className={cn('cabinet grid grid-cols-2 gap-px overflow-hidden rounded-[4px] bg-rail [&>*]:bg-cabinet', cols === 4 ? 'sm:grid-cols-4' : 'sm:grid-cols-3 lg:grid-cols-6')}
    >
      {children}
    </section>
  )
}
