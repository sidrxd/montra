/** Incident clocks. Pure. */

export type ReportState = 'undecided' | 'reported' | 'not-needed'
export interface IncidentNote { at: number; by: string; text: string }
export interface Incident {
  id: string
  title: string
  severity: 'critical' | 'high' | 'medium'
  servers: string[]
  /** When someone on the team first knew: every legal clock starts here. */
  noticedAt: number
  /** Personal data may have been read. Starts the DPDP clock too. */
  personalData: 'yes' | 'no' | 'unknown'
  certIn: ReportState
  board: ReportState
  status: 'open' | 'contained' | 'closed'
  notes: IncidentNote[]
  createdAt: number
  createdBy: string
}

const H = 3_600_000
export interface Clock { key: 'certIn' | 'board'; label: string; due: number; state: ReportState; left: number; overdue: boolean; law: string }

/**
 * CERT-In: 6 hours from noticing. Data Protection Board: 72 hours for the full report.
 * Whether either applies is for counsel; the clock runs until someone records an answer.
 */
export function clocks(i: Incident, now: number): Clock[] {
  const c = (key: Clock['key'], label: string, hours: number, law: string): Clock => {
    const due = i.noticedAt + hours * H
    return { key, label, due, state: i[key], left: due - now, overdue: i[key] === 'undecided' && now > due, law }
  }
  const out = [c('certIn', 'CERT-In report', 6, 'CERT-In Directions of 28 April 2022: within 6 hours of noticing. Partial details are accepted.')]
  if (i.personalData !== 'no') out.push(c('board', 'Data Protection Board report', 72, 'DPDP Rules 2025, Rule 7: the full report within 72 hours. This duty starts about 13 May 2027.'))
  return out
}

export function leftText(ms: number): string {
  const m = Math.floor(Math.abs(ms) / 60_000)
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60)
  const t = d ? `${d} d ${h} h` : h ? `${h} h ${m % 60} min` : `${m} min`
  return ms >= 0 ? `${t} left` : `${t} ago`
}

/** `2026-12-24T12:31` typed as Indian time, to ms. Null when it is not a real past time. */
export function parseIst(s: string, now: number): number | null {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s)) return null
  const t = Date.parse(`${s}:00+05:30`)
  return Number.isFinite(t) && t <= now + 60_000 ? t : null
}
