import type { ReportSettings, ReportState } from './store'

const IST = 330 * 60_000
export const istDay = (now: number) => new Date(now + IST).toISOString().slice(0, 10)
export const MOST_TRIES = 4
export const AGAIN_MS = 15 * 60_000

/** Is the morning run due? After the set time once a day, also late when MONTRA was down, and again when a source did not answer. */
export function due(s: Pick<ReportSettings, 'on' | 'at'>, st: ReportState, now: number): boolean {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(s.at)
  if (!s.on || !m) return false
  if (st.doneFor === istDay(now)) return st.nextTryAt !== undefined && now >= st.nextTryAt
  return Math.floor(((now + IST) % 86_400_000) / 60_000) >= Number(m[1]) * 60 + Number(m[2])
}

/** Is the morning message due? Once the day's run has ended, for good or bad; tried again every ten minutes for three hours. */
export function tellDue(notifyTo: string, st: ReportState, setAt: string, now: number): boolean {
  const today = istDay(now), [h, m] = setAt.split(':').map(Number)
  const past = Math.floor(((now + IST) % 86_400_000) / 60_000) - (h * 60 + m)
  return Boolean(notifyTo) && st.doneFor === today && st.nextTryAt === undefined && st.toldFor !== today && past < 180 && now - (st.tellTriedAt ?? 0) >= 10 * 60_000
}
