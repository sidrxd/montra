import 'server-only'
import { randomBytes } from 'node:crypto'
import { appendLine, readJson, readText, writeJson } from '../store'
import { stable } from './http'

/**
 * Every alerting write goes through `runChange`:
 *   snapshot (the "before", recorded first) -> apply -> read back -> compare -> record.
 * If the read-back does not match what was meant, the snapshot is restored and the
 * change is recorded as restored. Records live in alerting-changes.jsonl in the data
 * folder; a "pending" line is written before Grafana is touched, so a crash mid-change
 * still leaves the before-state on disk.
 *
 * `known` is MONTRA's last-known copy of every resource; drift is anything in Grafana
 * that differs from it without MONTRA having made the change.
 */

export type Kind = 'rule' | 'group' | 'contact' | 'routes' | 'mute' | 'template' | 'silence' | 'settings'
export type Action = 'create' | 'update' | 'delete' | 'pause' | 'resume' | 'restore' | 'silence' | 'expire' | 'adopt' | 'lock' | 'trial' | 'promote' | 'bulk'

export interface ChangeRecord {
  id: string
  at: string
  by: string
  kind: Kind
  action: Action
  key: string
  title: string
  summary: string
  before: unknown
  after: unknown
  outcome: 'pending' | 'applied' | 'restored' | 'failed'
  error?: string
}

const LOG = 'alerting-changes.jsonl'
const KNOWN = 'alerting-known.json'

function write(r: ChangeRecord) {
  appendLine(LOG, JSON.stringify(r))
}

/** Newest first; one entry per change (the last line written for its id wins). */
export function listChanges(limit = 300): ChangeRecord[] {
  const text = readText(LOG) ?? ''
  const byId = new Map<string, ChangeRecord>()
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      const r = JSON.parse(line) as ChangeRecord
      byId.set(r.id, r)
    } catch { /* a torn line from a crash: skip it */ }
  }
  return [...byId.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit)
}

export function getChange(id: string): ChangeRecord | null {
  return listChanges(100000).find((r) => r.id === id) ?? null
}

/* ------------------------------------------------------------- known state */

type Known = Record<string, string>

export function readKnown(): Known { return readJson<Known>(KNOWN, {}) }

export function remember(key: string, value: unknown | null) {
  const k = { ...readKnown() }
  if (value === null || value === undefined) delete k[key]
  else k[key] = stable(value)
  writeJson(KNOWN, k)
}

export function rememberAll(entries: Record<string, unknown>) {
  writeJson(KNOWN, Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, stable(v)])))
}

export interface Drift { key: string; kind: 'changed' | 'added' | 'removed'; known: unknown; current: unknown }

export function computeDrift(current: Record<string, unknown>): { baseline: boolean; drift: Drift[] } {
  const known = readKnown()
  if (Object.keys(known).length === 0) return { baseline: false, drift: [] }
  const drift: Drift[] = []
  for (const [key, v] of Object.entries(current)) {
    const s = stable(v)
    // Both sides normalized the same way (sorted keys, volatile fields dropped), so a diff shows only real changes.
    if (!(key in known)) drift.push({ key, kind: 'added', known: null, current: JSON.parse(s) })
    else if (known[key] !== s) drift.push({ key, kind: 'changed', known: JSON.parse(known[key]), current: JSON.parse(s) })
  }
  for (const key of Object.keys(known)) if (!(key in current)) drift.push({ key, kind: 'removed', known: JSON.parse(known[key]), current: null })
  return { baseline: true, drift }
}

/* ------------------------------------------------------------- the pipeline */

export interface RunOpts<T> {
  by: string
  kind: Kind
  action: Action
  key: string
  title: string
  summary: string
  before: unknown
  apply: () => Promise<void>
  /** Read the resource back from Grafana after applying; null when it no longer exists. */
  readBack: () => Promise<T | null>
  /** null when the read-back matches what was meant, otherwise what is wrong. */
  check: (after: T | null) => string | null
  /** Put the "before" back. Omit when there is nothing to undo (e.g. a create that failed). */
  restore?: () => Promise<void>
  /** Keep MONTRA's known copy of this resource in step (default: yes). */
  track?: boolean
}

export type RunResult<T> = { ok: true; id: string; after: T | null } | { ok: false; id: string; error: string; restored: boolean }

export async function runChange<T>(o: RunOpts<T>): Promise<RunResult<T>> {
  const base: ChangeRecord = {
    id: randomBytes(8).toString('hex'), at: new Date().toISOString(), by: o.by, kind: o.kind, action: o.action,
    key: o.key, title: o.title, summary: o.summary, before: o.before, after: null, outcome: 'pending',
  }
  write(base)
  try {
    await o.apply()
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e)
    write({ ...base, outcome: 'failed', error })
    return { ok: false, id: base.id, error, restored: false }
  }
  let after: T | null = null
  let mismatch: string | null
  try {
    after = await o.readBack()
    mismatch = o.check(after)
  } catch (e) {
    mismatch = `Could not read it back: ${e instanceof Error ? e.message : String(e)}`
  }
  if (mismatch) {
    let restored = false
    if (o.restore) {
      try { await o.restore(); restored = true } catch { restored = false }
    }
    write({ ...base, after, outcome: restored ? 'restored' : 'failed', error: mismatch })
    return { ok: false, id: base.id, error: `${mismatch}${restored ? ' The previous version was put back.' : ' Putting the previous version back also failed: check it in Grafana.'}`, restored }
  }
  write({ ...base, after, outcome: 'applied' })
  if (o.track !== false) remember(o.key, after)
  void announce(base, o)
  return { ok: true, id: base.id, after }
}

/** One line to the chosen contact point (decision D7). Never blocks or fails a change. */
async function announce(r: ChangeRecord, o: { title: string; summary: string }) {
  try {
    const { announceChange } = await import('./notify')
    await announceChange(`${o.title}: ${o.summary}`, r.by, r.id)
  } catch { /* announcing is best effort */ }
}

/* ------------------------------------------------------------- rate limit */

const recent = new Map<string, number[]>()
/** At most 40 alerting writes per person per minute: enough for real work, not for a runaway script. */
export function rateLimited(user: string): boolean {
  const now = Date.now()
  const list = (recent.get(user) ?? []).filter((t) => now - t < 60_000)
  if (list.length >= 40) { recent.set(user, list); return true }
  list.push(now)
  recent.set(user, list)
  return false
}
