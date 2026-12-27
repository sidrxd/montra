/**
 * When checks run. Times are India Standard Time, which is UTC+05:30 all year
 * (no daylight saving), so a fixed offset is exact. Pure, for `node --test`.
 */
import type { Schedule, Tier } from './types'

export const IST_OFFSET_MS = 330 * 60_000
const MIN = 60_000
const DAY = 1440 * MIN
const WEEK = 7 * DAY

/** Interval choices. Every one divides a day, so slots line up with IST midnight. */
export const EVERY_MINUTES = [5, 10, 15, 30, 60, 120, 180, 240, 360, 720] as const
export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

export const DEFAULT_SCHEDULE: Schedule = { kind: 'daily', at: '07:00' }

/** The most often a check of each tier may run, in minutes (see the plan, section 5). */
export const FLOOR_MINUTES: Record<Tier, number> = { free: 5, metered: 60, canary: 360 }

function parseAt(at: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(at)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

/** Problems with a schedule, in words; empty when it is valid. */
export function scheduleProblems(s: Schedule): string[] {
  if (s.kind === 'every') {
    return (EVERY_MINUTES as readonly number[]).includes(s.minutes) ? [] : [`Choose one of the intervals offered (${EVERY_MINUTES.join(', ')} minutes).`]
  }
  const p: string[] = []
  if (parseAt(s.at) == null) p.push('The time must be HH:MM, 24-hour (07:00, 18:30).')
  if (s.kind === 'weekly' && !(Number.isInteger(s.day) && s.day >= 0 && s.day <= 6)) p.push('Choose a day of the week.')
  return p
}

/** Minutes between runs, for floors and cost estimates. */
export function intervalMinutes(s: Schedule): number {
  return s.kind === 'every' ? s.minutes : s.kind === 'daily' ? 1440 : 10080
}

/** Runs in 30 days, for the cost line on the form. */
export function runsPerMonth(s: Schedule): number {
  return Math.round((30 * 1440) / intervalMinutes(s))
}

/**
 * The first run time strictly after `after` (milliseconds since the epoch, UTC).
 * `offsetMs` spreads checks that share a slot over its first minute; it is added
 * after the slot is found, so it never moves a run into the next slot.
 */
export function nextRun(s: Schedule, after: number, offsetMs = 0): number {
  const local = after + IST_OFFSET_MS - offsetMs // IST wall clock as if it were UTC
  let slot: number
  if (s.kind === 'every') {
    const step = s.minutes * MIN
    slot = Math.floor(local / step) * step + step
  } else {
    const at = (parseAt(s.at) ?? 0) * MIN
    const dayStart = Math.floor(local / DAY) * DAY
    if (s.kind === 'daily') {
      slot = dayStart + at
      if (slot <= local) slot += DAY
    } else {
      // 1970-01-01 (day 0 of the epoch) was a Thursday.
      const weekday = (Math.floor(local / DAY) + 4) % 7
      slot = dayStart + ((s.day - weekday + 7) % 7) * DAY + at
      if (slot <= local) slot += WEEK
    }
  }
  return slot - IST_OFFSET_MS + offsetMs
}

/** A stable 0-59 s spread for a check id, so checks due together do not all fire at once. */
export function spreadMs(id: string): number {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return (h % 60) * 1000
}

export function describeSchedule(s: Schedule): string {
  if (s.kind === 'every') {
    if (s.minutes < 60) return `Every ${s.minutes} minutes`
    const h = s.minutes / 60
    return h === 1 ? 'Every hour' : `Every ${h} hours`
  }
  if (s.kind === 'daily') return `Daily at ${s.at} IST`
  return `Weekly on ${DAY_NAMES[s.day]} at ${s.at} IST`
}

/** Read a schedule from form values; null when the kind is unknown. */
export function scheduleFrom(kind: string, minutes: string, at: string, day: string): Schedule | null {
  if (kind === 'every') return { kind, minutes: Number(minutes) }
  if (kind === 'daily') return { kind, at: at.trim() }
  if (kind === 'weekly') return { kind, day: Number(day), at: at.trim() }
  return null
}
