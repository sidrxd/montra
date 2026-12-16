import { cn } from '@/lib/utils'

const SEGMENTS = 20

/**
 * A percentage as a segmented LED bar graph, the way equipment shows load.
 *
 * Each segment takes its colour from where it sits on the scale, not from the
 * reading, so the red end is always red and the bar reads like a gauge: green
 * up to warnAt, amber to critAt, red above. Unlit segments stay as dark lenses.
 * An unmeasured value lights nothing and hatches the whole bar.
 */
export function Meter({
  label, pct, detail, warnAt = 75, critAt = 90,
}: {
  label: string
  pct: number | null
  detail?: string
  warnAt?: number
  critAt?: number
}) {
  const unknown = pct == null
  const lit = unknown ? 0 : Math.max(pct > 0 ? 1 : 0, Math.round((Math.min(100, pct) / 100) * SEGMENTS))
  const tone = unknown ? 'unknown' : pct >= critAt ? 'crit' : pct >= warnAt ? 'warn' : 'ok'
  const text = tone === 'crit' ? 'text-alarm' : tone === 'warn' ? 'text-warn' : 'text-text'

  return (
    <div className="flex min-w-0 flex-col gap-2 px-4 py-3.5">
      <span className="text-[13px] text-text-dim">{label}</span>
      {unknown ? (
        <span className="hatch block h-[26px] w-16 rounded-[2px] bg-rail" aria-label="not measured" />
      ) : (
        <span className={cn('font-plate tnum text-[30px] font-semibold leading-[26px] tracking-[-0.01em]', text)}>
          {Math.round(pct)}
          <span className="ml-0.5 text-[16px] font-medium text-text-faint">%</span>
        </span>
      )}
      <span
        className={cn('grid h-[7px] gap-[2px]', unknown && 'hatch rounded-[1px] bg-rail')}
        style={{ gridTemplateColumns: `repeat(${SEGMENTS}, 1fr)` }}
        role="img"
        aria-label={unknown ? `${label} not measured` : `${label} ${Math.round(pct)} percent`}
      >
        {!unknown && Array.from({ length: SEGMENTS }, (_, i) => {
          const at = ((i + 1) / SEGMENTS) * 100
          const c = at > critAt ? 'var(--seg-alarm)' : at > warnAt ? 'var(--seg-warn)' : 'var(--seg-live)'
          const on = i < lit
          return (
            <span
              key={i}
              className="rounded-[1px]"
              style={on
                ? { background: c, boxShadow: `0 0 3px color-mix(in srgb, ${c} 55%, transparent)` }
                : { background: 'var(--segment-off)', boxShadow: 'inset 0 0 0 1px var(--segment-edge)' }}
            />
          )
        })}
      </span>
      <span className="text-[12.5px] leading-tight text-text-faint">
        {unknown ? 'Not measured' : (detail ?? ' ')}
      </span>
    </div>
  )
}
