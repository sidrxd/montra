import type { Risk } from './ports'
import { portInfo } from './ports.ts'

/** The outside test's record and the rules for reading it. Pure: the prober and the store are elsewhere. */

export interface Target { ip: string; name: string }
export interface AddressResult {
  name: string
  /** Open port -> when MONTRA first saw it open. */
  open: Record<string, number>
  at: number
}
export interface Change { at: number; ip: string; name: string; port: number; kind: 'opened' | 'closed' }
export interface Accepted { reason: string; by: string; at: number }
export interface OutsideFile {
  version: 1
  results: Record<string, AddressResult>
  changes: Change[]
  /** `ip:port` someone said is meant to be open. */
  accepted: Record<string, Accepted>
  lastRun?: { startedAt: number; finishedAt: number; addresses: number; error?: string }
  /** The first complete run is the starting point: it announces nothing. */
  baselineAt?: number
  /** Openings found but not told yet, so a failed message is tried again. */
  untold: Change[]
  lastTellError?: string
}

export const EMPTY_OUTSIDE: OutsideFile = { version: 1, results: {}, changes: [], accepted: {}, untold: [] }
export const portKey = (ip: string, port: number) => `${ip}:${port}`
const KEEP_CHANGES = 500

export type Found = Map<string, { name: string; open: number[] }>

/**
 * Is a run believable? If nothing at all is open, or most addresses that had open ports
 * now show none, the likelier story is that this server lost its own way out. Such a run
 * must not be recorded as "everything is closed".
 */
export function doubt(prev: OutsideFile, found: Found): string | null {
  const all = [...found.values()]
  if (!all.length) return 'There was no address to test.'
  if (all.every((f) => !f.open.length)) return 'Not one port answered, which more likely means this server could not get out. The previous result is kept.'
  const before = [...found.keys()].filter((ip) => Object.keys(prev.results[ip]?.open ?? {}).length)
  const gone = before.filter((ip) => !found.get(ip)!.open.length)
  if (before.length >= 10 && gone.length > before.length / 2) return `${gone.length} of ${before.length} addresses went silent at once, which more likely means a network problem here. The previous result is kept.`
  return null
}

/** Fold a run into the record. Openings on an address never tested before are part of the starting point, except risky ones. */
export function merge(prev: OutsideFile, found: Found, startedAt: number, finishedAt: number): { next: OutsideFile; opened: Change[] } {
  const error = doubt(prev, found)
  const lastRun = { startedAt, finishedAt, addresses: found.size, ...(error ? { error } : {}) }
  if (error) return { next: { ...prev, lastRun }, opened: [] }
  const results: OutsideFile['results'] = {}
  const changes: Change[] = []
  const first = !prev.baselineAt
  for (const [ip, f] of found) {
    const was = prev.results[ip]
    const open: Record<string, number> = {}
    for (const p of f.open) {
      open[p] = was?.open[p] ?? finishedAt
      if (!was?.open[p] && !first && (was || portInfo(p).risk === 'never')) changes.push({ at: finishedAt, ip, name: f.name, port: p, kind: 'opened' })
    }
    for (const p of Object.keys(was?.open ?? {})) if (!(p in open)) changes.push({ at: finishedAt, ip, name: f.name, port: Number(p), kind: 'closed' })
    results[ip] = { name: f.name, open, at: finishedAt }
  }
  const accepted = { ...prev.accepted }
  // "Expected" is about one opening. Once it closes, a later one has to be looked at again.
  for (const c of changes) if (c.kind === 'closed') delete accepted[portKey(c.ip, c.port)]
  const opened = changes.filter((c) => c.kind === 'opened')
  return {
    next: { ...prev, results, accepted, changes: [...changes, ...prev.changes].slice(0, KEEP_CHANGES), lastRun, baselineAt: prev.baselineAt ?? finishedAt, untold: [...prev.untold, ...opened] },
    opened,
  }
}

export interface OpenPort { ip: string; name: string; port: number; service: string; risk: Risk; why: string; since: number; accepted?: Accepted }

export function openPorts(f: OutsideFile): OpenPort[] {
  return Object.entries(f.results).flatMap(([ip, r]) => Object.entries(r.open).map(([p, since]) => {
    const i = portInfo(Number(p))
    return { ip, name: r.name, port: i.port, service: i.name, risk: i.risk, why: i.why, since, accepted: f.accepted[portKey(ip, i.port)] }
  }))
}
