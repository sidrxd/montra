'use client'

import { memo, useEffect, useId, useMemo, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import type { Vals, Window } from '@/lib/history/model'
import { cn } from '@/lib/utils'
import { timeAt, useBench } from './bench'
import { fmt, hm, niceTicks, scaleFor, stepLabel, tick, timeTicks, type Unit } from './format'

/**
 * One trace on a display.
 *
 * A trace with a limit (`scale`) takes the meter's colours by its position on the scale, green
 * to the amber line and red past the red one, so a chart and a meter can never disagree about
 * what is wrong. Every other trace is phosphor at one of four intensities (`ink`).
 */
export interface Trace {
  key: string
  label: string
  values: Vals
  ink?: 1 | 2 | 3 | 4
  scale?: boolean
  /** Drawn below the baseline (traffic out, writes), so in and out never share a colour. */
  down?: boolean
  /** The highest reading inside each step, drawn as a haze above the averaged line. */
  envelope?: Vals | null
  /** No wash under the line. */
  bare?: boolean
}

export interface TimeChartProps {
  title: string
  /** Faint words beside the title: what the axis counts. */
  sub?: string
  unit: Unit
  traces: Trace[]
  /** A fixed top for the axis (100 for a percentage). */
  yMax?: number
  /** In and out around one baseline, on one symmetric axis. */
  mirrored?: boolean
  /** Names for the two halves of a mirrored chart. */
  halves?: [string, string]
  refs?: Array<{ value: number; label: string }>
  limits?: { warnAt: number; critAt: number }
  height?: number
  /** The figure in the header at a point. Defaults to the first trace. */
  readout?: (i: number) => ReactNode
  /** More tooltip rows at a point. */
  extra?: (i: number) => Array<[string, string]>
  caption?: ReactNode
  /** Why a chart has nothing to show. */
  empty?: string
  legend?: boolean
  /** A small multiple: short, and no axis labels unless `axis`. */
  compact?: boolean
  axis?: boolean
  /** Keep the axis top shared across small multiples. */
  sharedMax?: number
  /** Set by a strip group, which owns the Table switch for all its strips. */
  table?: boolean
  /** The name a screen reader hears, when the title alone is ambiguous ("Pressure: CPU"). */
  name?: string
}

const PAD = { l: 40, r: 8, t: 10 }

const inkVar = (n: number) => `var(--ink-${n})`
function scaleColour(v: number, l?: { warnAt: number; critAt: number }) {
  if (!l) return inkVar(1)
  return v >= l.critAt ? 'var(--seg-alarm)' : v >= l.warnAt ? 'var(--seg-warn)' : 'var(--seg-live)'
}
const traceColour = (t: Trace, gid: string) => (t.scale ? `url(#${gid})` : inkVar(t.ink ?? 1))

/** Runs of consecutive readings, so a line breaks where the data does. */
function runs(v: Vals): Array<[number, number]> {
  const out: Array<[number, number]> = []
  let a = -1
  for (let i = 0; i <= v.length; i++) {
    const has = i < v.length && v[i] != null
    if (has && a < 0) a = i
    if (!has && a >= 0) { out.push([a, i - 1]); a = -1 }
  }
  return out
}

export function TimeChart(props: TimeChartProps) {
  const { title, sub, unit, traces, compact, caption, empty, legend } = props
  const bench = useBench()
  const { w, n, hover, setHover } = bench
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  // A callback ref: the display mounts and unmounts as data comes and goes, or the table opens.
  const [el, setEl] = useState<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(0)
  const [ownTable, setTable] = useState(false)
  const table = props.table ?? ownTable
  const [active, setActive] = useState(false)
  const [brush, setBrush] = useState<{ a: number; b: number } | null>(null)
  const [announce, setAnnounce] = useState('')

  useEffect(() => {
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [el])

  const axis = props.axis ?? !compact
  const H = props.height ?? (compact ? 52 : 150)
  const padB = axis ? 22 : 6
  const plotW = Math.max(10, width - PAD.l - PAD.r)
  const hasData = traces.some((t) => t.values.some((v) => v != null))

  // The axis. A percentage keeps 0-100; anything else rounds up from its own largest reading.
  const geom = useMemo(() => {
    let max = 0
    for (const t of traces) {
      for (const v of t.values) if (v != null && Math.abs(v) > max) max = Math.abs(v)
      if (t.envelope) for (const v of t.envelope) if (v != null && Math.abs(v) > max) max = Math.abs(v)
    }
    for (const r of props.refs ?? []) max = Math.max(max, r.value)
    if (props.sharedMax != null) max = Math.max(max, props.sharedMax)
    const count = compact ? 1 : props.mirrored ? 2 : 4
    let sc = scaleFor(unit, max)
    let ticks = props.yMax != null ? niceTicks(props.yMax, 1, 4) : niceTicks(max || 1, sc.div, count)
    // Rounding up can carry the top tick into the next unit (1,000 kb/s): label it in that unit.
    const up = scaleFor(unit, ticks[ticks.length - 1])
    if (props.yMax == null && up.div !== sc.div) { sc = up; ticks = niceTicks(max || 1, sc.div, count) }
    const { div, suffix } = sc
    const top = props.yMax ?? ticks[ticks.length - 1]
    return { div, suffix, ticks, top }
  }, [traces, props.refs, props.sharedMax, props.yMax, props.mirrored, unit, compact])

  const x = (i: number) => PAD.l + (n > 1 ? (i / (n - 1)) * plotW : plotW / 2)
  const mid = props.mirrored ? PAD.t + H / 2 : PAD.t + H
  const y = (v: number, down = false) => {
    if (props.mirrored) return mid + (down ? 1 : -1) * (Math.min(v, geom.top) / geom.top) * (H / 2)
    return PAD.t + H - (Math.min(v, geom.top) / geom.top) * H
  }
  const indexAt = (clientX: number) => {
    const r = el?.getBoundingClientRect()
    if (!r || n < 2) return 0
    return Math.max(0, Math.min(n - 1, Math.round(((clientX - r.left - PAD.l) / plotW) * (n - 1))))
  }

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const i = indexAt(e.clientX)
    setActive(true)
    setHover(i)
    if (!brush || e.pointerType !== 'mouse') return
    // The button came up somewhere this display never heard about (a window switch, a menu).
    if (e.buttons === 0) setBrush(null)
    else setBrush({ a: brush.a, b: i })
  }
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const i = indexAt(e.clientX)
    setBrush({ a: i, b: i })
  }
  const onUp = () => {
    if (brush && Math.abs(brush.b - brush.a) >= 2) {
      const a = Math.min(brush.a, brush.b), b = Math.max(brush.a, brush.b)
      // Point i stands for the step that ends at it, so the stretch starts one step earlier.
      bench.zoom(timeAt(w, a) - w.step, timeAt(w, b))
    }
    setBrush(null)
  }
  const onLeave = () => {
    if (brush) return
    setActive(false)
    setHover(null)
  }
  const say = (i: number) => {
    const t = traces[0]
    const v = t?.values[i]
    setAnnounce(`${stepLabel(timeAt(w, i), w.step)}: ${traces.map((tr) => `${tr.label} ${fmt(unit, tr.values[i])}`).join(', ')}${v == null ? ', no reading' : ''}`)
  }
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const cur = hover ?? n - 1
    let next: number | null = null
    if (e.key === 'ArrowLeft') next = cur - (e.shiftKey ? 10 : 1)
    else if (e.key === 'ArrowRight') next = cur + (e.shiftKey ? 10 : 1)
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = n - 1
    else if (e.key === 'Escape') { setHover(null); setActive(false); setBrush(null); return }
    if (next == null) return
    e.preventDefault()
    next = Math.max(0, Math.min(n - 1, next))
    setActive(true)
    setHover(next)
    say(next)
  }

  const shown = hover ?? lastIndex(traces)
  // Percentages say so in their subtitle; anything else names the unit its ticks are in.
  const axisUnit = unit !== 'pct' && geom.suffix ? geom.suffix : null
  const readout = shown == null ? null
    : props.readout ? props.readout(shown)
    : <Figure>{fmt(unit, traces[0]?.values[shown])}</Figure>

  // A strip in a group that is showing its table: the group draws one table for all its strips.
  if (compact && table) return null

  const Outer = compact ? 'div' : 'section'
  return (
    <Outer className={cn('min-w-0', !compact && 'cabinet rounded-[4px] p-[5px]')} aria-label={compact ? undefined : title}>
      {!compact && (
        <header className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1">
          <h3 className="font-plate text-[15px] font-semibold tracking-[0.01em] text-text">{title}</h3>
          {(sub || axisUnit) && <span className="text-[12.5px] text-text-faint">{[sub, axisUnit && `axis in ${axisUnit}`].filter(Boolean).join(', ')}</span>}
          <div className="ml-auto flex items-baseline gap-2">
            {hasData && readout}
            {hasData && <span className="text-[12px] text-text-faint">{hover != null ? 'at the crosshair' : w.zoomed && shown != null ? `at ${hm(timeAt(w, shown))}` : 'latest'}</span>}
          </div>
          {hasData && (
            <button type="button" className="switch h-7 px-2 text-[13px]" aria-pressed={table} aria-label={`${title} table`} onClick={() => setTable((v) => !v)}>
              Table
            </button>
          )}
        </header>
      )}
      <div className={cn(!compact && 'face rounded-[2px] p-2')}>
        {compact && (
          <div className="flex items-baseline justify-between gap-3 px-1 pb-1">
            <span className="font-plate text-[14px] font-medium text-text">{title}{sub && <span className="ml-2 font-sans text-[12px] font-normal text-text-faint">{sub}</span>}</span>
            <span className="flex items-baseline gap-2">{hasData && readout}</span>
          </div>
        )}
        {!hasData ? (
          <div className="scope overflow-hidden" style={{ height: H + PAD.t + padB }}>
            <span className="hatch block h-2 w-full" aria-hidden />
            <p className="px-4 py-3 text-[13px] text-text-faint">{empty ?? 'Nothing was reported in this stretch.'}</p>
          </div>
        ) : table ? (
          <DataTable traces={traces} unit={unit} title={title} />
        ) : (
          <div
            ref={setEl}
            className="scope relative touch-pan-y select-none outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-locate"
            style={{ height: H + PAD.t + padB }}
            tabIndex={0}
            role="group"
            aria-roledescription="chart"
            aria-label={`${props.name ?? title}${sub ? `, ${sub}` : ''}. Arrow keys move the crosshair; the Table switch lists every reading.`}
            onPointerMove={onMove}
            onPointerDown={onDown}
            onPointerUp={onUp}
            onPointerLeave={onLeave}
            onPointerCancel={() => { setBrush(null); onLeave() }}
            onLostPointerCapture={() => setBrush(null)}
            onBlur={() => { setActive(false); setHover(null) }}
            onKeyDown={onKey}
          >
            {width > 0 && (
              <svg width={width} height={H + PAD.t + padB} className="block" aria-hidden>
                <StaticLayer
                  w={w} n={n}
                  uid={uid} traces={traces} width={width} H={H} padB={padB} axis={axis}
                  geomTop={geom.top} ticks={geom.ticks} div={geom.div}
                  mirrored={!!props.mirrored} halves={props.halves} refs={props.refs} limits={props.limits}
                  unit={unit} compact={!!compact}
                />
                {hover != null && <HoverLayer i={hover} traces={traces} x={x} y={y} top={PAD.t} bottom={PAD.t + H} limits={props.limits} />}
                {brush && Math.abs(brush.b - brush.a) >= 1 && (
                  <rect
                    x={x(Math.min(brush.a, brush.b))} width={Math.abs(x(brush.b) - x(brush.a))} y={PAD.t} height={H}
                    style={{ fill: 'color-mix(in srgb, var(--locate) 14%, transparent)', stroke: 'var(--locate)' }} strokeWidth={1}
                  />
                )}
              </svg>
            )}
            {active && hover != null && width > 0 && !brush && (
              <Tooltip
                i={hover} traces={traces} unit={unit} extra={props.extra} limits={props.limits}
                left={x(hover)} width={width} top={PAD.t + 4}
              />
            )}
            <span className="sr-only" aria-live="polite">{announce}</span>
          </div>
        )}
        {(caption || (legend && traces.length > 1)) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 pt-2 text-[12.5px] leading-snug text-text-faint">
            {legend && traces.length > 1 && traces.map((t) => (
              <span key={t.key} className="inline-flex items-center gap-1.5">
                <LineKey t={t} limits={props.limits} />
                {t.label}
              </span>
            ))}
            {caption && <span className="min-w-0">{caption}</span>}
          </div>
        )}
      </div>
    </Outer>
  )
}

/**
 * Small multiples: one quantity per strip, on one shared axis and one shared time grid, in one
 * cabinet. Three measures that would need three colours on one plot need none this way.
 */
export function StripGroup({ title, sub, unit, strips, caption, sharedMax }: {
  title: string
  sub?: string
  unit: Unit
  strips: Array<Omit<TimeChartProps, 'compact' | 'unit' | 'table' | 'sharedMax'>>
  caption?: ReactNode
  sharedMax?: number
}) {
  const [table, setTable] = useState(false)
  const all = strips.flatMap((s) => s.traces.map((t) => ({ ...t, label: s.traces.length > 1 ? `${s.title} ${t.label}` : s.title })))
  const hasData = all.some((t) => t.values.some((v) => v != null))
  return (
    <section className="cabinet min-w-0 rounded-[4px] p-[5px]" aria-label={title}>
      <header className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1">
        <h3 className="font-plate text-[15px] font-semibold tracking-[0.01em] text-text">{title}</h3>
        {sub && <span className="text-[12.5px] text-text-faint">{sub}</span>}
        {hasData && (
          <button type="button" className="switch ml-auto h-7 px-2 text-[13px]" aria-pressed={table} aria-label={`${title} table`} onClick={() => setTable((v) => !v)}>
            Table
          </button>
        )}
      </header>
      <div className="face space-y-2 rounded-[2px] p-2">
        {table && hasData
          ? <DataTable traces={all} unit={unit} title={title} />
          : strips.map((s, k) => (
              <TimeChart key={s.title} {...s} name={`${title}: ${s.title}`} unit={unit} compact table={false} axis={k === strips.length - 1} sharedMax={sharedMax} />
            ))}
        {caption && <p className="px-1 pt-1 text-[12.5px] leading-snug text-text-faint">{caption}</p>}
      </div>
    </section>
  )
}

function lastIndex(traces: Trace[]): number | null {
  let best: number | null = null
  for (const t of traces) for (let i = t.values.length - 1; i >= 0; i--) if (t.values[i] != null) { if (best == null || i > best) best = i; break }
  return best
}

/** A figure read off a display, in the header. */
export function Figure({ children, tone, big }: { children: ReactNode; tone?: 'warn' | 'alarm'; big?: boolean }) {
  return (
    <span className={cn('font-plate font-semibold leading-none', big ? 'text-[28px] tracking-[-0.01em]' : 'text-[19px]', tone === 'alarm' ? 'text-alarm' : tone === 'warn' ? 'text-warn' : 'text-text')}>
      {children}
    </span>
  )
}

function LineKey({ t, limits }: { t: Trace; limits?: { warnAt: number; critAt: number } }) {
  const c = t.scale ? scaleColour(0, limits) : inkVar(t.ink ?? 1)
  return <span aria-hidden className="inline-block h-[2px] w-3.5 rounded-full" style={{ background: c }} />
}

interface StaticProps {
  /** Passed in, not read from the bench: the bench changes on every crosshair move. */
  w: Window
  n: number
  uid: string
  traces: Trace[]
  width: number
  H: number
  padB: number
  axis: boolean
  geomTop: number
  ticks: number[]
  div: number
  mirrored: boolean
  halves?: [string, string]
  refs?: Array<{ value: number; label: string }>
  limits?: { warnAt: number; critAt: number }
  unit: Unit
  compact: boolean
}

/**
 * Everything that does not move with the pointer: graticule, gaps, traces, limits. Memoised, so
 * sweeping the crosshair across ten displays redraws only the crosshair.
 */
const StaticLayer = memo(function StaticLayer(p: StaticProps) {
  const { w, n } = p
  const plotW = Math.max(10, p.width - PAD.l - PAD.r)
  const x = (i: number) => PAD.l + (n > 1 ? (i / (n - 1)) * plotW : plotW / 2)
  const mid = p.mirrored ? PAD.t + p.H / 2 : PAD.t + p.H
  const y = (v: number, down = false) => p.mirrored
    ? mid + (down ? 1 : -1) * (Math.min(v, p.geomTop) / p.geomTop) * (p.H / 2)
    : PAD.t + p.H - (Math.min(v, p.geomTop) / p.geomTop) * p.H
  const gid = `g${p.uid}`, hid = `h${p.uid}`, cid = `c${p.uid}`, wid = `w${p.uid}`
  const half = n > 1 ? plotW / (n - 1) / 2 : plotW / 2

  // Steps where no trace has a reading: hatched, the one mark for "not measured".
  const gaps = runs(Array.from({ length: n }, (_, i) => (p.traces.some((t) => t.values[i] != null) ? null : 1)))
  const time = timeTicks(w.start, w.end, plotW)
  const tickVals = p.mirrored ? [...p.ticks.slice(1).map((t) => -t).reverse(), ...p.ticks] : p.ticks

  return (
    <>
      <defs>
        <clipPath id={cid}><rect x={PAD.l} y={PAD.t - 1} width={plotW} height={p.H + 2} /></clipPath>
        {p.limits && (
          <>
            <linearGradient id={gid} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={y(0)} y2={y(p.geomTop)}>
              <stop offset={0} style={{ stopColor: 'var(--seg-live)' }} />
              <stop offset={p.limits.warnAt / p.geomTop} style={{ stopColor: 'var(--seg-live)' }} />
              <stop offset={p.limits.warnAt / p.geomTop} style={{ stopColor: 'var(--seg-warn)' }} />
              <stop offset={p.limits.critAt / p.geomTop} style={{ stopColor: 'var(--seg-warn)' }} />
              <stop offset={p.limits.critAt / p.geomTop} style={{ stopColor: 'var(--seg-alarm)' }} />
              <stop offset={1} style={{ stopColor: 'var(--seg-alarm)' }} />
            </linearGradient>
            {/* Only light past the amber line glows: a healthy trace never does. */}
            <clipPath id={wid}><rect x={PAD.l} y={0} width={plotW} height={y(p.limits.warnAt)} /></clipPath>
          </>
        )}
        <pattern id={hid} width={4} height={4} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width={1} height={4} style={{ fill: 'var(--text)' }} opacity={0.22} />
        </pattern>
      </defs>

      {/* Graticule: solid hairlines, one step off the display. */}
      {tickVals.map((t) => (
        <g key={t}>
          <line x1={PAD.l} x2={PAD.l + plotW} y1={y(Math.abs(t), t < 0)} y2={y(Math.abs(t), t < 0)}
            style={{ stroke: t === 0 ? 'var(--scope-base)' : 'var(--scope-grid)' }} strokeWidth={1} shapeRendering="crispEdges" />
          {(!p.compact || t === p.ticks[p.ticks.length - 1]) && (
            <text x={PAD.l - 6} y={y(Math.abs(t), t < 0) + 3.5} textAnchor="end" className="font-plate tnum" fontSize={11} style={{ fill: 'var(--text-faint)' }}>
              {p.unit === 'pct' ? t : tick(Math.abs(t), p.div)}
            </text>
          )}
        </g>
      ))}
      {p.axis && time.at.map((t) => {
        const i = (t - w.start) / w.step
        const xx = x(i)
        if (xx < PAD.l + 14 || xx > PAD.l + plotW - 14) return null
        return (
          <g key={t}>
            <line x1={xx} x2={xx} y1={PAD.t} y2={PAD.t + p.H} style={{ stroke: 'var(--scope-grid)' }} strokeWidth={1} shapeRendering="crispEdges" />
            <text x={xx} y={PAD.t + p.H + 15} textAnchor="middle" className="font-plate tnum" fontSize={11} style={{ fill: 'var(--text-faint)' }}>{time.label(t)}</text>
          </g>
        )
      })}

      {gaps.map(([a, b]) => {
        const x0 = Math.max(PAD.l, x(a) - half), x1 = Math.min(PAD.l + plotW, x(b) + half)
        return (
          <g key={a}>
            <rect x={x0} y={PAD.t} width={Math.max(1, x1 - x0)} height={p.H} fill={`url(#${hid})`} />
            {x1 - x0 > 64 && !p.compact && (
              <text x={(x0 + x1) / 2} y={PAD.t + p.H / 2 + 4} textAnchor="middle" fontSize={12} className="font-plate"
                style={{ fill: 'var(--text-faint)', paintOrder: 'stroke', stroke: 'var(--scope)', strokeWidth: 4 }}>
                No data
              </text>
            )}
          </g>
        )
      })}

      <g clipPath={`url(#${cid})`}>
        {p.traces.map((t) => {
          const colour = traceColour(t, gid)
          const segs = runs(t.values)
          const pts = (a: number, b: number, vals: Vals) => {
            let d = ''
            for (let i = a; i <= b; i++) d += `${i === a ? 'M' : 'L'}${x(i).toFixed(1)},${y(vals[i]!, t.down).toFixed(1)}`
            return d
          }
          const base = p.mirrored ? mid : PAD.t + p.H
          const line = segs.map(([a, b]) => pts(a, b, t.values)).join('')
          const area = t.bare ? '' : segs.map(([a, b]) => `${pts(a, b, t.values)}L${x(b).toFixed(1)},${base}L${x(a).toFixed(1)},${base}Z`).join('')
          let haze = ''
          if (t.envelope) {
            for (const [a, b] of runs(t.values.map((v, i) => (v != null && t.envelope![i] != null ? v : null)))) {
              let d = ''
              for (let i = a; i <= b; i++) d += `${i === a ? 'M' : 'L'}${x(i).toFixed(1)},${y(t.envelope[i]!, t.down).toFixed(1)}`
              for (let i = b; i >= a; i--) d += `L${x(i).toFixed(1)},${y(t.values[i]!, t.down).toFixed(1)}`
              haze += `${d}Z`
            }
          }
          const singles = segs.filter(([a, b]) => a === b)
          return (
            <g key={t.key}>
              {area && <path d={area} style={{ fill: colour }} opacity={t.scale ? 0.14 : 0.08} />}
              {haze && <path d={haze} style={{ fill: colour }} opacity={t.scale ? 0.26 : 0.18} />}
              {t.scale && p.limits && (
                <path d={line} fill="none" style={{ stroke: colour, opacity: 'var(--trace-glow)', filter: 'blur(2.5px)' }}
                  strokeWidth={3} clipPath={`url(#${wid})`} />
              )}
              <path d={line} fill="none" style={{ stroke: colour }} strokeWidth={t.ink && t.ink > 2 ? 1.5 : 2}
                strokeLinejoin="round" strokeLinecap="round" />
              {singles.map(([a]) => <circle key={a} cx={x(a)} cy={y(t.values[a]!, t.down)} r={1.75} style={{ fill: colour }} />)}
            </g>
          )
        })}
      </g>

      {/* Limits and references: dashed, in the secondary ink, each ending in its number. */}
      {(p.refs ?? []).map((r) => r.value <= p.geomTop && (
        <g key={r.label}>
          <line x1={PAD.l} x2={PAD.l + plotW} y1={y(r.value)} y2={y(r.value)} style={{ stroke: 'var(--text-dim)' }}
            strokeWidth={1.5} strokeDasharray="6 4" opacity={0.7} />
          <text x={PAD.l + plotW - 4} y={y(r.value) - 4} textAnchor="end" fontSize={11} className="font-plate tnum"
            style={{ fill: 'var(--text-dim)', paintOrder: 'stroke', stroke: 'var(--scope)', strokeWidth: 4 }}>
            {r.label}
          </text>
        </g>
      ))}
      {p.mirrored && p.halves && (
        <>
          <text x={PAD.l + 6} y={PAD.t + 12} fontSize={11.5} className="font-plate" style={{ fill: 'var(--text-faint)', paintOrder: 'stroke', stroke: 'var(--scope)', strokeWidth: 4 }}>↑ {p.halves[0]}</text>
          <text x={PAD.l + 6} y={PAD.t + p.H - 5} fontSize={11.5} className="font-plate" style={{ fill: 'var(--text-faint)', paintOrder: 'stroke', stroke: 'var(--scope)', strokeWidth: 4 }}>↓ {p.halves[1]}</text>
        </>
      )}
    </>
  )
})

function HoverLayer({ i, traces, x, y, top, bottom, limits }: {
  i: number; traces: Trace[]; x: (i: number) => number; y: (v: number, down?: boolean) => number
  top: number; bottom: number; limits?: { warnAt: number; critAt: number }
}) {
  const xx = x(i)
  return (
    <g>
      <line x1={xx} x2={xx} y1={top} y2={bottom} style={{ stroke: 'var(--locate)' }} strokeWidth={1} shapeRendering="crispEdges" />
      {traces.map((t) => {
        const v = t.values[i]
        if (v == null) return null
        const c = t.scale ? scaleColour(v, limits) : inkVar(t.ink ?? 1)
        return <circle key={t.key} cx={xx} cy={y(v, t.down)} r={4} style={{ fill: c, stroke: 'var(--scope)' }} strokeWidth={2} />
      })}
    </g>
  )
}

function Tooltip({ i, traces, unit, extra, limits, left, width, top }: {
  i: number; traces: Trace[]; unit: Unit; extra?: (i: number) => Array<[string, string]>
  limits?: { warnAt: number; critAt: number }; left: number; width: number; top: number
}) {
  const { w } = useBench()
  const flip = left > width * 0.58
  const rows = extra?.(i) ?? []
  return (
    <div
      className="cabinet pointer-events-none absolute z-20 min-w-[168px] max-w-[260px] rounded-[4px] px-3 py-2"
      style={flip ? { right: width - left + 12, top } : { left: left + 12, top }}
    >
      <p className="font-plate tnum text-[12.5px] text-text-faint">{stepLabel(timeAt(w, i), w.step)}</p>
      <ul className="mt-1 space-y-0.5">
        {traces.map((t) => {
          const v = t.values[i]
          const env = t.envelope?.[i]
          return (
            <li key={t.key} className="flex items-center gap-2">
              <LineKey t={t} limits={limits} />
              <span className="font-plate tnum text-[15px] font-semibold text-text">{v == null ? 'No reading' : fmt(unit, v)}</span>
              <span className="text-[12.5px] text-text-faint">{t.label}</span>
              {env != null && v != null && env > v * 1.02 && <span className="ml-auto text-[12px] text-text-dim">peak {fmt(unit, env)}</span>}
            </li>
          )
        })}
      </ul>
      {rows.length > 0 && (
        <dl className="mt-1.5 grid grid-cols-[1fr_auto] gap-x-4 border-t border-line-soft pt-1.5 text-[12.5px]">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-text-faint">{k}</dt>
              <dd className="font-plate tnum text-right text-text-dim">{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

/** Every reading, newest first: the chart's twin for anyone who would rather read than look. */
function DataTable({ traces, unit, title }: { traces: Trace[]; unit: Unit; title: string }) {
  const { w, n } = useBench()
  const order = Array.from({ length: n }, (_, k) => n - 1 - k)
  const peaks = traces.filter((t) => t.envelope)
  return (
    <div className="max-h-[260px] overflow-auto rounded-[2px] bg-rail">
      <table className="w-full text-[13px]">
        <caption className="sr-only">{title}, every reading, newest first</caption>
        <thead className="sticky top-0 bg-cabinet text-left text-text-faint">
          <tr>
            <th scope="col" className="px-3 py-1.5 font-normal">Time (UTC)</th>
            {traces.map((t) => <th key={t.key} scope="col" className="px-3 py-1.5 text-right font-normal">{t.label}</th>)}
            {peaks.map((t) => <th key={`${t.key}-p`} scope="col" className="px-3 py-1.5 text-right font-normal">{t.label} peak</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-line-soft">
          {order.map((i) => (
            <tr key={i}>
              <th scope="row" className="whitespace-nowrap px-3 py-1 text-left font-normal text-text-dim">{stepLabel(timeAt(w, i), w.step).replace(' UTC', '')}</th>
              {traces.map((t) => <td key={t.key} className="px-3 py-1 text-right font-plate tnum text-text">{t.values[i] == null ? <span className="text-text-faint">no reading</span> : fmt(unit, t.values[i])}</td>)}
              {peaks.map((t) => <td key={`${t.key}-p`} className="px-3 py-1 text-right font-plate tnum text-text-dim">{fmt(unit, t.envelope![i])}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
