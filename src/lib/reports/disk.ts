/**
 * How fast a disk fills, from its free space over the last week. Pure.
 *
 * Counted from the last clean-up. The big database disks here are emptied by hand every 4 to 15 days, and a week's average
 * takes the clean-up for slow growth: it can give weeks to a disk that has a day.
 */
export interface Pace { /** Bytes a day. */ perDay: number; /** When its last clean-up ended. Absent when there was none this week. */ since?: number }
type Point = [seconds: number, free: number]

/** Free space rising by less than this share of the disk is ordinary coming and going. */
const CLEANED = 0.02
/** Too short a stretch says nothing about a day. */
const LEAST = 12 * 3600
/** Emptied this often in a week, it looks after itself, and only what is left over counts. */
const ROUTINE = 4
const DAY = 86_400

/** Stretches of filling, newest first. Each begins at its fullest free space and ends before the next clean-up. */
function stretches(p: Point[], size: number): Point[][] {
  const out: Point[][] = []
  let end = p.length - 1
  while (end > 0) {
    let peak = end, i = end - 1
    for (; i >= 0 && p[i][1] >= p[peak][1] - size * CLEANED; i--) if (p[i][1] >= p[peak][1]) peak = i
    out.push(p.slice(peak, end + 1))
    if (i < 0) break
    // Back over the clean-up itself, to the lowest point before it.
    while (i > 0 && p[i - 1][1] <= p[i][1]) i--
    end = i
  }
  return out
}

/** The slower of the plain average and the trend, so one big file is not taken for a habit. */
function rate(p: Point[]): number {
  const days = (p[p.length - 1][0] - p[0][0]) / DAY, mt = p.reduce((s, [t]) => s + t, 0) / p.length, mv = p.reduce((s, [, v]) => s + v, 0) / p.length
  const slope = p.reduce((s, [t, v]) => s + (t - mt) * (v - mv), 0) / p.reduce((s, [t]) => s + (t - mt) ** 2, 0)
  return Math.min((p[0][1] - p[p.length - 1][1]) / days, -slope * DAY)
}
const long = (p: Point[]) => p.length > 2 && p[p.length - 1][0] - p[0][0] >= LEAST

/** Null when it does not fill, or nobody can tell yet. */
export function pace(points: Point[], size: number): Pace | null {
  const all = stretches(points, size)
  if (all.length > ROUTINE) return long(points) && rate(points) > 0 ? { perDay: rate(points) } : null
  // Just cleaned: it will most likely fill as fast as it did before.
  const from = all.find(long)
  if (!from) return null
  const perDay = rate(from)
  return perDay > 0 ? { perDay, ...(all.length > 1 ? { since: all[0][0][0] * 1000 } : {}) } : null
}
