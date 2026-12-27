import 'server-only'
import { existsSync, readdirSync } from 'node:fs'
import { dataDir, readJson, removeFile, writeJson } from '../store'
import type { DayIndex, DayReport } from './types'

/**
 * In MONTRA's data folder (0600):
 *   report-<day>.json     a day's reports, all servers. Written once, whole: a restart half-way leaves the old one or none.
 *   reports-index.json    each day's statuses and error counts
 *   reports-settings.json, reports-state.json
 * Reports are kept 90 days, the log lines in them 7.
 */
const DAYS = 90, LINES_DAYS = 7
const file = (day: string) => `report-${day}.json`
export const isDay = (v: string) => /^\d{4}-\d\d-\d\d$/.test(v) && Number.isFinite(Date.parse(v))

export const readDay = (day: string) => (isDay(day) ? readJson<DayReport | null>(file(day), null) : null)
/** Newest first. */
export const readIndex = () => readJson<DayIndex[]>('reports-index.json', [])

const older = (day: string, than: string, days: number) => Date.parse(than) - Date.parse(day) >= days * 86_400_000

export function saveDay(r: DayReport) {
  writeJson(file(r.day), r)
  const line: DayIndex = {
    day: r.day, at: r.at, statuses: Object.fromEntries(r.servers.map((s) => [s.server, s.status])),
    errors: Object.fromEntries(r.servers.flatMap((s) => (s.figures?.errors == null ? [] : [[s.server, s.figures.errors]]))),
  }
  writeJson('reports-index.json', [line, ...readIndex().filter((d) => d.day !== r.day)].filter((d) => !older(d.day, r.day, DAYS)).sort((a, b) => b.day.localeCompare(a.day)))
  tidy(r.day)
}

function tidy(today: string) {
  if (!existsSync(/* turbopackIgnore: true */ dataDir())) return
  for (const name of readdirSync(/* turbopackIgnore: true */ dataDir())) {
    const day = /^report-(\d{4}-\d\d-\d\d)\.json$/.exec(name)?.[1]
    if (!day) continue
    if (older(day, today, DAYS)) { removeFile(name); continue }
    if (!older(day, today, LINES_DAYS)) continue
    const r = readDay(day)
    if (r?.servers.some((s) => [...s.findings, ...s.unchecked].some((f) => f.lines))) {
      const bare = <T extends { lines?: string[] }>(f: T): T => ({ ...f, lines: undefined })
      writeJson(name, { ...r, servers: r.servers.map((s) => ({ ...s, findings: s.findings.map(bare), unchecked: s.unchecked.map(bare) })) })
    }
  }
}

export interface ReportSettings { on: boolean; /** HH:MM, India. */ at: string; skip: string[]; /** Explanations by the model. */ ai: boolean; /** The most tokens in a day. */ tokens: number; /** Grafana contact point for the morning message; '' for none. */ notifyTo: string }
export const DEFAULT_SETTINGS: ReportSettings = { on: true, at: '06:30', skip: [], ai: false, tokens: 300_000, notifyTo: '' }
export const readSettings = (): ReportSettings => ({ ...DEFAULT_SETTINGS, ...readJson<Partial<ReportSettings>>('reports-settings.json', {}) })
export const writeSettings = (s: ReportSettings) => writeJson('reports-settings.json', s)

export interface ReportState { /** The day the morning run was last done for. */ doneFor?: string; /** Tries for that day. */ tries?: number; nextTryAt?: number; lastError?: string; lastErrorAt?: number; /** The day the message went out for. */ toldFor?: string; tellTriedAt?: number; tellError?: string }
export const readState = () => readJson<ReportState>('reports-state.json', {})
export const writeState = (s: ReportState) => writeJson('reports-state.json', s)

/** Tokens used on that day, by every report made on it. */
export const readSpent = (day: string) => { const s = readJson<{ day?: string; tokens?: number }>('reports-ai.json', {}); return s.day === day ? s.tokens ?? 0 : 0 }
export const writeSpent = (day: string, tokens: number) => writeJson('reports-ai.json', { day, tokens })
