import { weaknesses, type ServerScan, type Snapshot } from './assess.ts'
import type { Message } from './warnings'

/** The daily flaw scan: how its result joins the other checks, and what is worth saying about it. Pure, so it can be tested. */

/** Written by a daily Trivy run over the servers' software lists. That script is not part of this copy. */
export interface FlawFile {
  version: 1; builtAt: string; flawsKnownTo: string; usedByAttackersKnownTo: string; unreadable: string[]; servers: Record<string, ServerScan>
  /** When the two lists of known flaws were last fresh. A scan that runs on old lists misses new flaws just the same. */
  feedsAt?: string
}

/** The daily scan replaces what the first one said about installed software. The other checks stay as they are. */
export function withFlaws(base: Snapshot | null, f: FlawFile | null): Snapshot | null {
  if (!base || !f || f.version !== 1 || !f.servers || Date.parse(f.builtAt) < Date.parse(base.at.flaws)) return base
  const servers = { ...base.servers }
  for (const [name, s] of Object.entries(f.servers)) servers[name] = { ...servers[name], ...s }
  return { ...base, servers, at: { ...base.at, flaws: f.builtAt } }
}

/** One flaw on some servers, one server with some flaws fixed, a server's first scan, or the scan itself standing still. */
export interface FlawNews { at: number; kind: 'found' | 'fixed' | 'first' | 'stale'; servers: string[]; ids: string[]; title?: string; packages?: string[]; ransom?: boolean }
export interface FlawState {
  version: 1
  builtAt?: string
  /** Flaws attackers use, by server, at the last scan. */
  known: Record<string, string[]>
  changes: FlawNews[]
  untold: FlawNews[]
  staleTold?: boolean
  lastTellError?: string
}
export const EMPTY_FLAWS: FlawState = { version: 1, known: {}, changes: [], untold: [] }

const DAY = 86_400_000

export function decideFlaws(s: FlawState, f: FlawFile | null, now: number): FlawState {
  if (!f) return s
  const old = now - Math.min(Date.parse(f.builtAt), Date.parse(f.feedsAt ?? f.builtAt)) > 3 * DAY
  const age = (x: FlawState): FlawState => old === Boolean(x.staleTold) ? x : old ? record({ ...x, staleTold: true }, [{ at: now, kind: 'stale', servers: [], ids: [] }], now) : { ...x, staleTold: undefined }
  if (f.builtAt === s.builtAt) return age(s)
  const rows = weaknesses(f.servers)
  const known: FlawState['known'] = Object.fromEntries(Object.keys(f.servers).map((n) => [n, [] as string[]]))
  for (const w of rows) for (const n of w.servers) known[n].push(w.id)
  const next = age({ ...s, builtAt: f.builtAt, known: { ...s.known, ...known } })
  // The first scan is the starting point: the page shows it, no message repeats it.
  if (!s.builtAt) return next
  const news: FlawNews[] = []
  for (const w of rows) {
    const servers = w.servers.filter((n) => s.known[n] && !s.known[n].includes(w.id))
    if (servers.length) news.push({ at: now, kind: 'found', servers, ids: [w.id], title: w.title, packages: w.packages, ransom: w.ransom })
  }
  for (const [n, ids] of Object.entries(known)) {
    const fixed = (s.known[n] ?? []).filter((id) => !ids.includes(id))
    if (!s.known[n]) news.push({ at: now, kind: 'first', servers: [n], ids })
    else if (fixed.length) news.push({ at: now, kind: 'fixed', servers: [n], ids: fixed })
  }
  return record(next, news, now)
}

const record = (s: FlawState, news: FlawNews[], now: number): FlawState => ({
  ...s,
  changes: [...news, ...s.changes].slice(0, 200),
  untold: [...s.untold.filter((c) => now - c.at < DAY), ...news.filter((c) => c.kind === 'found' || c.kind === 'stale')],
})

const who = (n: string[]) => (n.length > 6 ? `${n.slice(0, 5).join(', ')} and ${n.length - 5} more` : n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}` : (n[0] ?? ''))
const flaws = (n: number) => `${n} ${n === 1 ? 'flaw' : 'flaws'} that attackers use`

export const flawTone = (c: FlawNews) => (c.kind === 'found' ? 'alarm' : c.kind === 'fixed' ? 'live' : c.kind === 'stale' ? 'warn' : c.ids.length ? 'warn' : 'live')
export function flawSentence(c: FlawNews): string {
  switch (c.kind) {
    case 'found': return `Attackers use ${c.ids[0]}${c.packages?.length ? ` in ${c.packages.join(', ')}` : ''}. Found on ${who(c.servers)}.${c.title ? ` ${c.title.replace(/\.?$/, '.')}` : ''}${c.ransom ? ' Ransomware uses it too.' : ''}`
    case 'fixed': return `${c.servers[0]}: ${flaws(c.ids.length)} ${c.ids.length === 1 ? 'is' : 'are'} fixed.`
    case 'first': return `${c.servers[0]} was scanned for the first time: ${c.ids.length ? flaws(c.ids.length) : 'nothing that attackers use'}.`
    case 'stale': return 'For three days the flaw scan has not finished, or could not fetch the list of known flaws. Until it does, new flaws go unnoticed.'
  }
}

const MOST = 10
export function flawMessage(list: FlawNews[]): Message | null {
  const found = list.filter((c) => c.kind === 'found')
  if (!found.length) return list.length ? { urgent: false, summary: 'The flaw scan stands still', lines: list.slice(0, 1).map(flawSentence) } : null
  const worst = [...found].sort((a, b) => Number(b.ransom ?? false) - Number(a.ransom ?? false) || b.servers.length - a.servers.length)
  const servers = new Set(found.flatMap((c) => c.servers))
  return {
    urgent: worst.some((c) => c.ransom),
    summary: `${found.length === 1 ? 'A new flaw' : `${found.length} new flaws`} that attackers use, on ${servers.size === 1 ? [...servers][0] : `${servers.size} servers`}`,
    lines: [...worst.slice(0, MOST).map(flawSentence), ...(worst.length > MOST ? [`and ${worst.length - MOST} more, in MONTRA under Security, Weaknesses`] : [])],
  }
}
