/**
 * The daily report, as data. One report per server per day, all of a day's in one file.
 * No I/O here, so the shapes can be read on their own.
 */

export type Status = 'critical' | 'attention' | 'nodata' | 'good'
export const STATUSES: Status[] = ['critical', 'attention', 'nodata', 'good']
export const STATUS_WORD: Record<Status, string> = { critical: 'Critical', attention: 'Attention', nodata: 'Not enough data', good: 'Good' }

export type Source = 'grafana' | 'wazuh' | 'kuma' | 'montra'
export const SOURCES: Source[] = ['grafana', 'wazuh', 'kuma', 'montra']
export const SOURCE_NAME: Record<Source, string> = { grafana: 'Grafana', wazuh: 'Wazuh', kuma: 'Uptime Kuma', montra: 'Security checks' }

/** `failed`: it covers this server but could not be read. `none`: it does not cover this server. Neither is ever "good". */
export type CellState = 'critical' | 'attention' | 'good' | 'failed' | 'none'
export interface Cell { state: CellState; text: string; /** Some of it could not be read, whatever the rest found. */ partial?: true }

export interface Finding {
  /** The same problem has the same key every day, or "new" and "solved" would be wrong. No changing figures in it. */
  key: string
  source: Source
  /** `info` is worth reading and never changes the status. */
  level: 'critical' | 'attention' | 'info'
  what: string
  fix?: string
  /** Log lines and the like. Dropped from the stored report after a week. */
  lines?: string[]
  /** The first day it was reported without a break. */
  since?: string
  /** Absent when there was no earlier report to compare with. */
  change?: 'new' | 'still'
}

export interface Disk { mount: string; usedPct: number; size: number; /** Bytes a day, when it fills: since its last clean-up, or over the week. */ perDay: number | null; daysLeft: number | null; cleanedAt?: number }
export interface Figure { now: number | null; day: number | null; peak: number | null; week: number | null }
export interface Figures { cpu: Figure; mem: Figure; load: Figure; cores: number | null; disks: Disk[]; bootAt: number | null; /** Lines that mention an error, last 24 h. Null when its logs do not arrive. */ errors: number | null }
export interface Outage { from: number; /** Absent while it lasts. */ to?: number; /** It was already down when MONTRA first looked, so it began some time before `from`. */ earlier?: true }
export interface Site { id: string; name: string; target: string; up: boolean | null; upDay: number | null; responseMs: number | null; certDays: number | null; outages: Outage[] }

export interface Explained { summary: string; cause: string; sure: 'high' | 'medium' | 'low'; steps: string[]; /** Steps left out because they would have changed something. */ left?: number; model: string; tokens: number }

export interface ServerReport {
  server: string
  product?: string
  status: Status
  cells: Record<Source, Cell>
  findings: Finding[]
  /** Reported last time, and gone now. */
  solved: { source: Source; what: string }[]
  /** Reported last time, and its source could not be read today: neither solved nor confirmed. */
  unchecked: Finding[]
  /** Its status in the report before. */
  before?: Status
  figures: Figures | null
  sites: Site[]
  /** An intruder was found here: evidence is kept, so nothing may be restarted or updated. */
  investigation?: boolean
  maybeCustomer?: boolean
  /** In a model's words. Absent when it was not asked, with the reason beside it. */
  explained?: Explained
  notExplained?: 'limit' | 'failed' | 'customer' | 'investigation'
}

export interface DayReport {
  version: 1
  day: string
  at: number
  ms: number
  how: 'schedule' | 'now'
  /** The day it was compared with. */
  previous?: string
  /** What went wrong while collecting, said once and not on every server. */
  problems: string[]
  /** What the explanations took, when they were asked for. */
  ai?: { wanted: number; written: number; tokens: number; problem?: string; limit?: number }
  /** Wazuh warnings that many servers had at once. */
  everywhere?: { title: string; servers: number; last: number; keys?: true }[]
  servers: ServerReport[]
  /** Monitors no server could be found for. */
  unmatched: Site[]
}

/** One line per day, so a month of statuses is read without opening thirty files. */
export interface DayIndex { day: string; at: number; statuses: Record<string, Status>; /** Error lines by server: what a usual day is judged from. */ errors: Record<string, number> }
