/** What Wazuh says, in MONTRA's words. No network here, so all of it can be tested. */

export interface Agent { name: string; state: 'watching' | 'silent' | 'never'; lastSeen: number | null; version?: string }
/** One kind of warning on one server, over the last week. */
export interface WarningGroup { server: string; rule: string; title: string; level: string; category: string; count: number; last: number }
/** One event that deserves a person's eyes. */
export interface Serious { id: string; server: string; rule: string; title: string; level: string; path?: string; at: number }

export interface Wazuh {
  configured: boolean
  /** Null means it could not be read, never "none". */
  agents: Agent[] | null
  groups: WarningGroup[] | null
  serious: Serious[] | null
  /** Known attacks tried on our websites this week that the website refused, and from how many addresses. */
  refused: { count: number; addresses: number } | null
  /** Wazuh holds more than MONTRA read. */
  more: boolean
  errors: string[]
}
export const NO_WAZUH: Wazuh = { configured: false, agents: null, groups: null, serious: null, refused: null, more: false, errors: [] }

/** Where intruders like to leave things. Wazuh itself rates a new file there "low". */
export const SPOTS = ['/var/lib/postgresql/', '/var/lib/pgsql/', '/var/spool/cron/', '/root/.ssh/']
const SPOT = /^(\/var\/lib\/(postgresql|pgsql)|\/var\/spool\/cron|\/root\/\.ssh|\/home\/[^/]+\/\.ssh)\//
/** Written by ordinary work: command histories, the list of servers someone connected to. */
const ORDINARY = /(_history|\.lesshst|\.viminfo|\/known_hosts(\.old)?|\.sw[a-p]|~)$/

export const isSerious = (level: string, path?: string) => level === 'high' || level === 'critical' || Boolean(path && SPOT.test(path) && !ORDINARY.test(path))

/**
 * The same thing again and again on one server is one line, or it buries the rest. Newest first, as it came. By rule and
 * file, not by title: a title may hold the whole command or the attacker's address.
 */
export function together(list: Serious[]): (Serious & { count: number })[] {
  const by = new Map<string, Serious & { count: number }>()
  for (const e of list) {
    const k = `${e.server}|${e.rule}|${e.path ?? ''}`, had = by.get(k)
    if (had) had.count++
    else by.set(k, { ...e, title: e.title.length > 170 ? `${e.title.slice(0, 170).trimEnd()}…` : e.title, count: 1 })
  }
  return [...by.values()]
}

const LEVELS = ['critical', 'high', 'medium', 'low', 'informational']
export const levelRank = (l: string) => { const i = LEVELS.indexOf(l); return i < 0 ? LEVELS.length : i }
export const LEVEL_NAME: Record<string, string> = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', informational: 'For information' }

export function viewAgents(rows: { name?: string; status?: string; lastKeepAlive?: string; version?: string }[]): Agent[] {
  return rows.filter((r) => r.name).map((r): Agent => {
    const seen = r.lastKeepAlive ? Date.parse(r.lastKeepAlive) : NaN
    return { name: r.name!, state: r.status === 'active' ? 'watching' : r.status === 'disconnected' ? 'silent' : 'never', lastSeen: Number.isFinite(seen) ? seen : null, version: r.version }
  }).sort((a, b) => a.name.localeCompare(b.name))
}

/* ------------------------------------------------------------------ messages */

export interface WatchState {
  /** Nothing older than this is announced: it was there when MONTRA started watching. */
  since: number
  lastOk: number
  /** Events already handled, by id. */
  seen: Record<string, number>
  /** The same warning on the same server is told once a day. */
  told: Record<string, number>
  silent: string[]
  failingSince?: number
  failTold?: boolean
  lastTellError?: string
}
export const startWatch = (now: number): WatchState => ({ since: now, lastOk: now, seen: {}, told: {}, silent: [] })

const MIN = 60_000, DAY = 86_400_000
/** Wazuh judges events in batches, so one can appear some minutes after it happened. */
export const lookFrom = (s: WatchState) => Math.max(s.since, s.lastOk - 30 * MIN)

export interface Message { urgent: boolean; summary: string; lines: string[] }

/** What to say now, and what to remember once it was said. */
export function decide(s: WatchState, w: Pick<Wazuh, 'agents' | 'serious' | 'errors'>, now: number): { next: WatchState; message: Message | null } {
  if (!w.agents || !w.serious) {
    const failingSince = s.failingSince ?? now
    if (s.failTold || now - failingSince < 15 * MIN) return { next: { ...s, failingSince }, message: null }
    return { next: { ...s, failingSince, failTold: true }, message: { urgent: true, summary: 'MONTRA cannot read Wazuh', lines: [`For ${Math.round((now - failingSince) / MIN)} minutes. New attacks may go unnoticed until it answers again.`, ...w.errors] } }
  }
  const from = lookFrom(s)
  const seen = Object.fromEntries(Object.entries(s.seen).filter(([, at]) => at >= from - 30 * MIN))
  const told = Object.fromEntries(Object.entries(s.told).filter(([, at]) => now - at < DAY))
  const say: Serious[] = []
  for (const e of w.serious) {
    if (e.at < from || seen[e.id]) continue
    seen[e.id] = e.at
    const key = `${e.server}|${e.rule}|${e.path ?? ''}`
    if (told[key]) continue
    told[key] = now
    say.push(e)
  }
  // Ten minutes: a restart is not news.
  const quiet = w.agents.filter((a) => a.state === 'silent' && now - (a.lastSeen ?? 0) > 10 * MIN).map((a) => a.name)
  const newlyQuiet = quiet.filter((n) => !s.silent.includes(n))
  const stillSilent = w.agents.filter((a) => a.state === 'silent' && (s.silent.includes(a.name) || newlyQuiet.includes(a.name))).map((a) => a.name)
  const next: WatchState = { since: s.since, lastOk: now, seen, told, silent: stillSilent }
  if (!say.length && !newlyQuiet.length) return { next, message: null }
  const lines = [...say.slice(0, 12).map((e) => `${e.server}: ${e.title}`), ...(say.length > 12 ? [`and ${say.length - 12} more, in MONTRA under Security, Warnings`] : []), ...newlyQuiet.map((n) => `${n}: the Wazuh agent went silent. The server may be down, or someone stopped it.`)]
  const servers = new Set([...say.map((e) => e.server), ...newlyQuiet])
  return { next, message: { urgent: say.length > 0, summary: say.length ? `Security warning on ${servers.size === 1 ? [...servers][0] : `${servers.size} servers`}` : `Wazuh lost sight of ${newlyQuiet.length === 1 ? newlyQuiet[0] : `${newlyQuiet.length} servers`}`, lines } }
}
