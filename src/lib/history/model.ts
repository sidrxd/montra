/**
 * A host's history, as the bench page draws it. Shared by the server (which reads it from the
 * metrics store) and the browser (which draws it), so nothing here may import server-only code.
 *
 * Every series is one array of values on one time grid: point i is the reading for the step that
 * ends at `start + i * step`. A missing reading is null, never 0: the charts hatch it.
 */

export type RangeKey = '1h' | '6h' | '24h' | '7d' | '30d'

/** Seconds. The step is the scrape interval (60 s) at the short end, so nothing is averaged away. */
export const RANGES: Record<RangeKey, { seconds: number; step: number; label: string; words: string }> = {
  '1h': { seconds: 3600, step: 60, label: '1 h', words: 'the last hour' },
  '6h': { seconds: 6 * 3600, step: 60, label: '6 h', words: 'the last 6 hours' },
  '24h': { seconds: 86400, step: 300, label: '24 h', words: 'the last 24 hours' },
  '7d': { seconds: 7 * 86400, step: 1800, label: '7 d', words: 'the last 7 days' },
  '30d': { seconds: 30 * 86400, step: 7200, label: '30 d', words: 'the last 30 days' },
}
export const RANGE_KEYS = Object.keys(RANGES) as RangeKey[]
export const DEFAULT_RANGE: RangeKey = '24h'

/** Metrics are scraped once a minute; nothing finer exists. */
export const SCRAPE_SECONDS = 60
/** The narrowest zoom: ten readings. */
export const MIN_ZOOM_SECONDS = 10 * 60
/** The metrics store keeps about a month; a window may not start further back than this. */
export const MAX_LOOKBACK_SECONDS = 45 * 86400
/** At most this many points per series. */
export const MAX_POINTS = 360

const ZOOM_STEPS = [60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600]

export interface Window {
  /** Unix seconds, multiples of step. */
  start: number
  end: number
  step: number
  /** True when the window is a hand-picked stretch rather than one of the presets. */
  zoomed: boolean
}

export function isRangeKey(v: unknown): v is RangeKey {
  return typeof v === 'string' && v in RANGES
}

/** Points on the grid, both ends included. */
export function pointCount(w: Window): number {
  return Math.round((w.end - w.start) / w.step) + 1
}

/** A preset, ending at the most recent whole step. */
export function windowFor(range: RangeKey, nowSec: number): Window {
  const { seconds, step } = RANGES[range]
  const end = Math.floor(nowSec / step) * step
  return { start: end - seconds, end, step, zoomed: false }
}

/**
 * A stretch picked by dragging across a chart, or pasted in a link. Clamped to what the store can
 * hold and to now, widened to at least ten minutes, and given the finest step that keeps it under
 * MAX_POINTS. Returns null when the numbers make no sense.
 */
export function windowForZoom(fromSec: number, toSec: number, nowSec: number): Window | null {
  if (!Number.isFinite(fromSec) || !Number.isFinite(toSec)) return null
  let from = Math.max(Math.min(fromSec, toSec), nowSec - MAX_LOOKBACK_SECONDS)
  let to = Math.min(Math.max(fromSec, toSec), nowSec)
  // Entirely older than the store keeps, or entirely in the future: nothing to show.
  if (to <= from) return null
  if (to - from < MIN_ZOOM_SECONDS) {
    const mid = (from + to) / 2
    from = mid - MIN_ZOOM_SECONDS / 2
    to = mid + MIN_ZOOM_SECONDS / 2
    if (to > nowSec) { from -= to - nowSec; to = nowSec }
  }
  const span = to - from
  const step = ZOOM_STEPS.find((s) => span / s <= MAX_POINTS) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1]
  const start = Math.floor(from / step) * step
  const end = Math.min(Math.ceil(to / step) * step, Math.floor(nowSec / step) * step)
  if (end - start < step) return null
  return { start, end, step, zoomed: true }
}

/** The rate and averaging window for a step: the step itself, but never under two scrapes. */
export function lookback(step: number): number {
  return Math.max(step, 2 * SCRAPE_SECONDS)
}

/** Four significant figures: enough for any chart, a third of the bytes. */
export function trim(v: number): number {
  if (!Number.isFinite(v)) return v
  return v === 0 ? 0 : Number(v.toPrecision(4))
}

/** Raw [unix seconds, value] pairs onto the window's grid; a step with no reading stays null. */
export function toGrid(values: Array<[number, number]>, w: Window): Vals {
  const n = pointCount(w)
  const out: Vals = new Array(n).fill(null)
  for (const [t, v] of values) {
    const i = Math.round((t - w.start) / w.step)
    if (i >= 0 && i < n && Number.isFinite(v)) out[i] = trim(v)
  }
  return out
}

export type Vals = Array<number | null>
export type ByDevice = Record<string, Vals>

export interface FsNow { mount: string; fstype: string; device: string; size: number; avail: number }
export interface ContainerUse {
  name: string
  image: string
  /** Average CPU over the window, in cores. */
  cpu: number | null
  /** Average working-set memory over the window, in bytes. */
  mem: number | null
  /** Working-set memory now; null when it is not running now. */
  memNow: number | null
}

export interface HostHistory {
  instance: string
  window: Window
  /** When this was read (milliseconds). */
  readAt: number
  cores: number | null
  /** Bytes. */
  memTotal: number | null
  /** Percent of all cores, by systemd mode name (user, system, iowait...). */
  cpuModes: Record<string, Vals>
  /** Highest busy percent inside each step. Only when a step spans several readings. */
  cpuBusyMax: Vals | null
  memUsed: Vals
  memUsedMax: Vals | null
  /** Bytes. */
  swapUsed: Vals
  load1: Vals
  load1Max: Vals | null
  load15: Vals
  /** Bytes per second, per physical interface. */
  netRx: ByDevice
  netTx: ByDevice
  /** Bytes per second, per whole disk. */
  diskRead: ByDevice
  diskWrite: ByDevice
  /** Percent of time each disk was busy. */
  diskBusy: ByDevice
  /** Bytes used on /. */
  rootUsed: Vals
  rootSize: number | null
  /** Percent of time at least one task waited, from the kernel's pressure stall information. */
  psiCpu: Vals
  psiMemory: Vals
  psiIo: Vals
  tcp: Vals
  procs: Vals
  memNow: { total: number; available: number; free: number; swapTotal: number | null; swapFree: number | null } | null
  filesystems: FsNow[]
  containers: ContainerUse[]
  errors: string[]
}

/** The busy share of a step: everything but idle. Null when no mode was read. */
export function busyAt(modes: Record<string, Vals>, i: number): number | null {
  const idle = modes.idle?.[i]
  if (idle != null) return Math.max(0, Math.min(100, 100 - idle))
  let sum: number | null = null
  for (const [m, v] of Object.entries(modes)) {
    if (m !== 'idle' && v[i] != null) sum = (sum ?? 0) + v[i]!
  }
  return sum
}

/** Sum across devices at each step; null where no device had a reading. */
export function sumDevices(by: ByDevice, n: number): Vals {
  const out: Vals = new Array(n).fill(null)
  for (const v of Object.values(by)) {
    for (let i = 0; i < n; i++) if (v[i] != null) out[i] = (out[i] ?? 0) + v[i]!
  }
  return out
}

/** Mean of the readings that exist. */
export function mean(v: Vals): number | null {
  let s = 0, k = 0
  for (const x of v) if (x != null) { s += x; k++ }
  return k ? s / k : null
}

/** Largest reading and where it is. */
export function peak(v: Vals): { value: number; i: number } | null {
  let best: { value: number; i: number } | null = null
  v.forEach((x, i) => { if (x != null && (!best || x > best.value)) best = { value: x, i } })
  return best
}

/** The last reading that exists, and where. */
export function latest(v: Vals): { value: number; i: number } | null {
  for (let i = v.length - 1; i >= 0; i--) if (v[i] != null) return { value: v[i]!, i }
  return null
}

/**
 * Total of a per-second rate over the window. Each point stands for the step that ends at it, so
 * point 0 covers the step before the window starts and is not counted.
 */
export function integrate(v: Vals, step: number): number | null {
  let s = 0, any = false
  for (let i = 1; i < v.length; i++) if (v[i] != null) { s += v[i]! * step; any = true }
  return any ? s : null
}

/**
 * Least-squares slope of a series, per second. Needs readings spread over at least a quarter of
 * the series, so a short burst cannot pass for a trend.
 */
export function slope(v: Vals, step: number): number | null {
  const pts: Array<[number, number]> = []
  v.forEach((y, i) => { if (y != null) pts.push([i * step, y]) })
  if (pts.length < 8 || (pts[pts.length - 1][0] - pts[0][0]) < (v.length * step) / 4) return null
  const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length
  const my = pts.reduce((a, p) => a + p[1], 0) / pts.length
  let num = 0, den = 0
  for (const [x, y] of pts) { num += (x - mx) * (y - my); den += (x - mx) ** 2 }
  return den ? num / den : null
}

/** Seconds inside the window spent at or above a level, counting each step whole (point 0 is outside it). */
export function timeAbove(v: Vals, level: number, step: number): number {
  let k = 0
  for (let i = 1; i < v.length; i++) if (v[i] != null && v[i]! >= level) k++
  return k * step
}
