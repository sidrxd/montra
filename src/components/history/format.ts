/**
 * How the bench prints a figure. Sizes are binary (a "GB" is 1024³, as everywhere else in
 * MONTRA); network speeds are bits per second in thousands, as every link is sold.
 */

export type Unit = 'pct' | 'bytes' | 'bytesps' | 'bitsps' | 'count' | 'load'

const BIN = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
const BITS = ['b/s', 'kb/s', 'Mb/s', 'Gb/s', 'Tb/s']

function digits(v: number): string {
  const a = Math.abs(v)
  if (a === 0) return '0'
  if (a < 10) return v.toFixed(a < 1 ? 2 : 1).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1')
  if (a < 100) return v.toFixed(a < 20 ? 1 : 0).replace(/\.0$/, '')
  return Math.round(v).toLocaleString('en-GB')
}

/** The divisor and suffix that keep the largest value of an axis readable. */
export function scaleFor(unit: Unit, max: number): { div: number; suffix: string } {
  const a = Math.abs(max)
  if (unit === 'pct') return { div: 1, suffix: '%' }
  if (unit === 'bytes' || unit === 'bytesps') {
    let k = 0
    while (a / 1024 ** k >= 1024 && k < BIN.length - 1) k++
    return { div: 1024 ** k, suffix: unit === 'bytesps' ? `${BIN[k]}/s` : BIN[k] }
  }
  if (unit === 'bitsps') {
    let k = 0
    while ((a * 8) / 1000 ** k >= 1000 && k < BITS.length - 1) k++
    return { div: 1000 ** k / 8, suffix: BITS[k] }
  }
  return { div: 1, suffix: '' }
}

/** One figure with its unit, scaled on its own. */
export function fmt(unit: Unit, v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—'
  if (unit === 'pct') {
    const a = Math.abs(v)
    if (a === 0) return '0%'
    if (a < 0.1) return '<0.1%'
    return `${a < 10 ? v.toFixed(1).replace(/\.0$/, '') : Math.round(v)}%`
  }
  if (unit === 'load') return v.toFixed(v < 10 ? 2 : 1)
  if (unit === 'count') return Math.round(v).toLocaleString('en-GB')
  const { div, suffix } = scaleFor(unit, v)
  return `${digits(v / div)} ${suffix}`
}

/** An axis tick: the number only, in the axis's own unit. */
export function tick(v: number, div: number): string {
  return digits(v / div)
}

/**
 * Round ticks from zero to a little above the largest value: steps of 1, 2, 2.5 or 5 times a
 * power of ten, in the axis's display unit, so a disk axis reads 0 / 20 / 40 MB/s, not 0 / 21.
 */
export function niceTicks(max: number, div: number, count = 4): number[] {
  if (!(max > 0)) return [0, div]
  const m = max / div
  const raw = m / count
  const p = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((f) => f * p).find((s) => s >= raw) ?? 10 * p
  const top = Math.ceil(m / step - 1e-9) * step
  const out: number[] = []
  for (let v = 0; v <= top + step / 1e6; v += step) out.push(v * div)
  return out
}

const HM = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' })
const DM = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const DMHM = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' })

export const hm = (sec: number) => HM.format(sec * 1000)
export const dm = (sec: number) => DM.format(sec * 1000)
export const dmhm = (sec: number) => DMHM.format(sec * 1000).replace(',', '')

/** The stretch a point stands for: one reading, or "13:55–14:00" for an averaged step. */
export function stepLabel(t: number, step: number): string {
  if (step <= 60) return `${dmhm(t)} UTC`
  const from = t - step
  return dm(from) === dm(t) ? `${dm(t)}, ${hm(from)}–${hm(t)} UTC` : `${dmhm(from)} – ${dmhm(t)} UTC`
}

/** A length of time in words: 45 min, 3 h 10 min, 4 days. */
export function duration(sec: number): string {
  const s = Math.max(0, Math.round(sec))
  if (s < 90) return `${s} s`
  if (s < 90 * 60) return `${Math.round(s / 60)} min`
  const h = Math.floor(s / 3600)
  if (h < 48) {
    const m = Math.round((s - h * 3600) / 60)
    return m ? `${h} h ${m} min` : `${h} h`
  }
  const d = Math.round(s / 86400)
  return `${d} ${d === 1 ? 'day' : 'days'}`
}

/** Time-axis ticks: the widest round interval that still leaves ~84px per label. */
export function timeTicks(start: number, end: number, plotW: number): { at: number[]; label: (t: number) => string } {
  const span = end - start
  const steps = [300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400, 2 * 86400, 5 * 86400, 7 * 86400]
  const every = steps.find((s) => (s / span) * plotW >= 84) ?? steps[steps.length - 1]
  const at: number[] = []
  for (let t = Math.ceil(start / every) * every; t <= end; t += every) at.push(t)
  const label = every >= 86400
    ? (t: number) => dm(t)
    : (t: number) => (t % 86400 === 0 ? dm(t) : hm(t))
  return { at, label }
}
