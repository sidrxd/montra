import 'server-only'
import { randomBytes } from 'node:crypto'
import { statSync } from 'node:fs'
import path from 'node:path'
import { appendLine, dataDir, decrypt, encrypt, readJson, readText, removeFile, writeJson, writeText } from '@/lib/store'
import { DEFAULT_SCHEDULE, nextRun, spreadMs } from './schedule'
import type { Kind, Outcome, Schedule, Status } from './types'

/**
 * MONTRA's own record of third-party checks, in its data folder (0600):
 *   checks.json         the checks and their settings; secret values encrypted (enc.v1.)
 *   checks-state.json   next run, last result, confirmed state, what people were last told
 *   check-<id>.jsonl    each check's history, pruned to 30 days / 5,000 runs
 * Read-modify-write steps below never await in between, so the scheduler and a
 * Server Action in the same process cannot interleave and lose an update.
 */

export interface CheckDef {
  id: string
  template: string
  name: string
  products: string[]
  /** Non-secret settings, as typed. */
  values: Record<string, string>
  /** Secret settings, encrypted. Never sent to a browser. */
  secrets: Record<string, string>
  schedule: Schedule
  enabled: boolean
  notify: boolean
  /** An admin accepted the cost of running a metered check more often than hourly. */
  costAccepted: boolean
  createdAt: string
  createdBy: string
  updatedAt: string
  updatedBy: string
}

export interface ChecksSettings {
  /** Grafana contact point that gets failure / recovery messages and the summary; '' = record only. */
  notifyTo: string
  /** Daily summary time (HH:MM IST), or '' for none. */
  summaryAt: string
  defaultSchedule: Schedule
  /** Bearer token for /api/checks/metrics, encrypted; '' until one is made. */
  metricsToken: string
}

interface ChecksFile { version: 1; checks: CheckDef[]; settings: ChecksSettings }

export interface CheckState {
  nextRunAt?: number
  lastRunAt?: number
  last?: Outcome & { how: Run; flaky?: boolean }
  /** The state after a failure was confirmed by a retry. */
  confirmed?: Status
  confirmedSince?: number
  /** What people were last told, and when. */
  told?: Status
  toldAt?: number
  /** A failed run-now waiting for its confirming retry. */
  confirmAt?: number
}

export interface Meta {
  summarySentFor?: string
  lastTick?: number
  lastNotifyAt?: number
  lastNotifyError?: string
  lastNotifyErrorAt?: number
}
interface StateFile { checks: Record<string, CheckState>; meta: Meta }

export type Run = 'schedule' | 'now' | 'confirm'

export interface ResultLine { at: number; how: Run; status: Status; kind?: Kind; reason: string; http?: number; ms: number; value?: Outcome['value']; flaky?: boolean; excerpt?: string }

const FILE = 'checks.json'
const STATE = 'checks-state.json'
const resultsFile = (id: string) => `check-${id.replace(/[^a-z0-9_]/gi, '')}.jsonl`

const DEFAULTS: ChecksSettings = { notifyTo: '', summaryAt: '07:15', defaultSchedule: DEFAULT_SCHEDULE, metricsToken: '' }

function read(): ChecksFile {
  const f = readJson<Partial<ChecksFile>>(FILE, {})
  return { version: 1, checks: f.checks ?? [], settings: { ...DEFAULTS, ...(f.settings ?? {}) } }
}

export const listChecks = (): CheckDef[] => read().checks
/** The time a page is read at (request time: the session read before it marks the page dynamic). */
export const readAt = (): number => Date.now()
export const getCheck = (id: string): CheckDef | undefined => read().checks.find((c) => c.id === id)
export const checksSettings = (): ChecksSettings => read().settings

export function newCheckId(): string {
  return 'ck_' + randomBytes(8).toString('base64url').replace(/[-_]/g, '').slice(0, 10).toLowerCase()
}

/** Encrypt the secret values that were typed; keep the stored ones for those left blank. */
export function sealSecrets(typed: Record<string, string>, keep: Record<string, string> = {}): Record<string, string> {
  const out = { ...keep }
  for (const [k, v] of Object.entries(typed)) if (v) out[k] = encrypt(v)
  return out
}

/** Decrypted secrets; a value that no longer decrypts (a changed server secret) comes back ''. */
export function openSecrets(def: CheckDef): Record<string, string> {
  return Object.fromEntries(Object.entries(def.secrets).map(([k, v]) => [k, decrypt(v) ?? '']))
}

export function saveCheck(def: CheckDef) {
  const f = read()
  const i = f.checks.findIndex((c) => c.id === def.id)
  if (i >= 0) f.checks[i] = def; else f.checks.push(def)
  writeJson(FILE, f)
  // A new or rescheduled check gets its next run from now.
  const st = readState()
  const prev = st.checks[def.id] ?? {}
  st.checks[def.id] = { ...prev, nextRunAt: def.enabled ? nextRun(def.schedule, Date.now(), spreadMs(def.id)) : undefined }
  writeState(st)
}

export function removeCheck(id: string) {
  const f = read()
  f.checks = f.checks.filter((c) => c.id !== id)
  writeJson(FILE, f)
  const st = readState()
  delete st.checks[id]
  writeState(st)
}

export function saveSettings(patch: Partial<ChecksSettings>) {
  const f = read()
  f.settings = { ...f.settings, ...patch }
  writeJson(FILE, f)
}

export function readState(): StateFile {
  const s = readJson<Partial<StateFile>>(STATE, {})
  return { checks: s.checks ?? {}, meta: s.meta ?? {} }
}

export function writeState(s: StateFile) {
  writeJson(STATE, s)
}

/** Change one check's state in a single synchronous step. */
export function patchState(id: string, fn: (s: CheckState) => CheckState) {
  const st = readState()
  st.checks[id] = fn(st.checks[id] ?? {})
  writeState(st)
}

export function patchMeta(fn: (m: Meta) => Meta) {
  const st = readState()
  st.meta = fn(st.meta)
  writeState(st)
}

const KEEP_MS = 30 * 86_400_000
const KEEP_LINES = 5000

export function appendResult(id: string, line: ResultLine) {
  const name = resultsFile(id)
  appendLine(name, JSON.stringify(line))
  // Prune when the file passes ~1.5 MB: drop lines older than 30 days, keep the last 5,000.
  try {
    if (statSync(/* turbopackIgnore: true */ path.join(dataDir(), name)).size > 1_500_000) {
      const cut = Date.now() - KEEP_MS
      const kept = (readText(name) ?? '').split('\n').filter(Boolean).filter((l) => { try { return (JSON.parse(l) as ResultLine).at >= cut } catch { return false } }).slice(-KEEP_LINES)
      writeText(name, kept.join('\n') + '\n')
    }
  } catch { /* pruning is best effort */ }
}

export function readResults(id: string, sinceMs = KEEP_MS): ResultLine[] {
  const cut = Date.now() - sinceMs
  const out: ResultLine[] = []
  for (const l of (readText(resultsFile(id)) ?? '').split('\n')) {
    if (!l) continue
    try { const r = JSON.parse(l) as ResultLine; if (r.at >= cut) out.push(r) } catch { /* skip a torn line */ }
  }
  return out
}

export function removeResults(id: string) {
  removeFile(resultsFile(id))
}

/** One line to MONTRA's audit log: who did what to which check. Never values. */
export function audit(event: string, user: string, check: { id: string; name: string }, detail?: string) {
  appendLine('audit.log', JSON.stringify({ t: new Date().toISOString(), event: `checks.${event}`, user, check: check.id, name: check.name, ...(detail ? { detail } : {}) }))
}
