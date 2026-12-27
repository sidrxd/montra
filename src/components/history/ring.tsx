'use client'

import { useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * One whole, split into parts, as a ring of LED segments: the bench meter bent round.
 *
 * Each part lights a run of segments in proportion to its share, clockwise from twelve o'clock,
 * in one of the four phosphor intensities; the remainder (idle, free) stays as unlit lenses, the
 * way an empty meter segment does. A ring is read at a glance, so every part's exact figure is
 * printed beside it, and that list is also the ring's table: nothing is told by angle alone.
 */
export interface Part {
  key: string
  label: string
  value: number
  /** 1-4: brightest to faintest. 0: unlit, for what is left over (idle, free). */
  ink: 0 | 1 | 2 | 3 | 4
  /** A word on the exception, shown with a warn lamp: "high". */
  flag?: string
}

const SEGMENTS = 60
const SIZE = 152
const C = SIZE / 2
const R_OUT = 70
const R_IN = 53
const GAP = 1.4 // degrees between segments

function sector(i: number): string {
  const a0 = ((i * 360) / SEGMENTS + GAP / 2 - 90) * (Math.PI / 180)
  const a1 = (((i + 1) * 360) / SEGMENTS - GAP / 2 - 90) * (Math.PI / 180)
  const p = (r: number, a: number) => `${(C + r * Math.cos(a)).toFixed(2)},${(C + r * Math.sin(a)).toFixed(2)}`
  return `M${p(R_OUT, a0)}A${R_OUT},${R_OUT} 0 0 1 ${p(R_OUT, a1)}L${p(R_IN, a1)}A${R_IN},${R_IN} 0 0 0 ${p(R_IN, a0)}Z`
}
const SECTORS = Array.from({ length: SEGMENTS }, (_, i) => sector(i))

/** Whole segments per part, by largest remainder, so the ring always adds up to all sixty. */
export function allot(values: number[], total = SEGMENTS): number[] {
  const sum = values.reduce((a, v) => a + Math.max(0, v), 0)
  if (!(sum > 0)) return values.map(() => 0)
  const exact = values.map((v) => (Math.max(0, v) / sum) * total)
  const out = exact.map(Math.floor)
  let left = total - out.reduce((a, v) => a + v, 0)
  const order = exact.map((e, k) => [e - Math.floor(e), k] as const).sort((a, b) => b[0] - a[0])
  for (const [, k] of order) { if (left <= 0) break; out[k]++; left-- }
  return out
}

const fill = (ink: Part['ink']) => (ink === 0 ? 'var(--ink-off)' : `var(--ink-${ink})`)

export function Ring({ title, sub, parts, format, center, centerSub, caption, empty }: {
  title: string
  sub?: string
  parts: Part[]
  format: (v: number) => string
  center?: ReactNode
  centerSub?: string
  caption?: ReactNode
  empty?: string
}) {
  const [focus, setFocus] = useState<string | null>(null)
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0)
  const counts = allot(parts.map((p) => p.value))
  const owner: number[] = []
  counts.forEach((c, k) => { for (let j = 0; j < c; j++) owner.push(k) })
  const share = (v: number) => (total > 0 ? (v / total) * 100 : 0)
  const pct = (v: number) => { const s = share(v); return s > 0 && s < 1 ? '<1%' : `${Math.round(s)}%` }
  const label = parts.map((p) => `${p.label} ${format(p.value)}, ${pct(p.value)}`).join('; ')

  return (
    <section className="cabinet min-w-0 rounded-[4px] p-[5px]" aria-label={title}>
      <header className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1">
        <h3 className="font-plate text-[15px] font-semibold tracking-[0.01em] text-text">{title}</h3>
        {sub && <span className="text-[12.5px] text-text-faint">{sub}</span>}
      </header>
      <div className="face rounded-[2px] p-3">
        {!(total > 0) ? (
          <div className="overflow-hidden rounded-[2px] bg-rail">
            <span className="hatch block h-2 w-full" aria-hidden />
            <p className="px-4 py-3 text-[13px] text-text-faint">{empty ?? 'Nothing was reported in this stretch.'}</p>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-x-5 gap-y-3 sm:flex-row">
            <div className="relative shrink-0" style={{ width: SIZE, height: SIZE }}>
              <svg viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE} height={SIZE} role="img" aria-label={`${title}: ${label}`}
                onPointerLeave={() => setFocus(null)}>
                {/* The ring sits in a round display window, so an unlit segment reads as a lens. */}
                <circle cx={C} cy={C} r={R_OUT + 3} style={{ fill: 'var(--scope)', stroke: 'var(--scope-edge)' }} strokeWidth={1} />
                {SECTORS.map((d, i) => {
                  const k = owner[i]
                  const p = parts[k]
                  const dim = focus != null && p?.key !== focus
                  return (
                    <path
                      key={i} d={d}
                      style={{
                        fill: p ? fill(p.ink) : 'var(--ink-off)',
                        stroke: focus != null && p?.key === focus ? 'var(--locate)' : p?.ink === 0 ? 'var(--ink-off-edge)' : 'none',
                        opacity: dim ? 0.28 : 1,
                        transition: 'opacity 150ms ease-out',
                      }}
                      strokeWidth={focus != null && p?.key === focus ? 1 : 0.75}
                      onPointerEnter={() => p && setFocus(p.key)}
                    />
                  )
                })}
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                {focus != null ? (
                  <>
                    <span className="font-plate text-[26px] font-semibold leading-none text-text">{pct(parts.find((p) => p.key === focus)!.value)}</span>
                    <span className="mt-1 max-w-[90px] text-[12px] leading-tight text-text-faint">{parts.find((p) => p.key === focus)!.label}</span>
                  </>
                ) : (
                  <>
                    {center}
                    {centerSub && <span className="mt-1 max-w-[92px] text-[12px] leading-tight text-text-faint">{centerSub}</span>}
                  </>
                )}
              </div>
            </div>
            <ul className="w-full min-w-0 flex-1 space-y-px" aria-label={`${title}, every part`}>
              {parts.map((p) => (
                <li
                  key={p.key}
                  tabIndex={0}
                  className={cn('row-hover flex items-center gap-2.5 rounded-[2px] px-2 py-1.5 outline-none focus-visible:outline-2 focus-visible:outline-locate', focus === p.key && 'bg-face-hi')}
                  onPointerEnter={() => setFocus(p.key)}
                  onPointerLeave={() => setFocus(null)}
                  onFocus={() => setFocus(p.key)}
                  onBlur={() => setFocus(null)}
                >
                  <span aria-hidden className="inline-block h-3 w-2 shrink-0 rounded-[1px]"
                    style={{ background: p.ink === 0 ? 'var(--scope)' : fill(p.ink), boxShadow: p.ink === 0 ? 'inset 0 0 0 1px color-mix(in srgb, var(--text-faint) 60%, transparent)' : undefined }} />
                  <span className="min-w-0 flex-1 truncate text-[13.5px] text-text-dim">{p.label}</span>
                  {p.flag && (
                    <span className="flex shrink-0 items-center gap-1 text-[12px] text-warn">
                      <span className="led" data-on="warn" aria-hidden />{p.flag}
                    </span>
                  )}
                  <span className="shrink-0 font-plate tnum text-[14px] text-text">{format(p.value)}</span>
                  <span className="w-10 shrink-0 text-right font-plate tnum text-[13px] text-text-faint">{pct(p.value)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {caption && <p className="pt-2.5 text-[12.5px] leading-snug text-text-faint">{caption}</p>}
      </div>
    </section>
  )
}
