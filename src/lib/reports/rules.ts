import { GONE, type AlertOn } from './alerts.ts'
import { together, type Agent, type Serious } from '../security/warnings.ts'
import type { Cell, Disk, Figures, Finding, ServerReport, Site, Source, Status } from './types'

/**
 * What counts as a problem. Pure: the same input gives the same report, whatever any model later writes about it.
 * The limits are together at the top because they are meant to be tuned.
 */
export const LIMITS = {
  disk: { critical: 95, attention: 85, criticalDays: 3, attentionDays: 14, /** A forecast for a nearly empty disk is noise. */ forecastFrom: 50 },
  /** Memory above 90% for this many minutes in all. */
  memoryMinutes: 60,
  errors: { times: 3, least: 100, daysNeeded: 3 },
  /** Shorter than this is one missed check. */
  outageMinutes: 2,
  certDays: 14,
}

/** The system's own errands: harmless when they fail. */
const ERRAND = /^(fwupd-refresh|openipmi|snapd\.apparmor|systemd-networkd-wait-online|motd-news|apt-news|esm-cache)\.service$/

export interface MetricsPart { figures: Figures; /** Minutes above 90% in the last day. */ memoryHighMinutes: number; failedUnits: string[]; goneContainers: string[] }
export interface Input {
  server: string
  product?: string
  now: number
  /** `null`: no metrics are stored for it. `silent`: it sent them this week and stopped. */
  metrics: { ok: MetricsPart } | { failed: string } | 'silent' | null
  alerts: AlertOn[] | { failed: string }
  /** The log store itself. A server whose logs do not arrive has `figures.errors` null. */
  logsFailed?: string
  usualErrors: number[]
  errorLines?: string[]
  wazuh: { agent: Agent | null; serious: Serious[]; /** On very many servers at once: see everywhere.ts. */ shared?: Serious[] } | { failed: string } | { off: true }
  sites: Site[] | { failed: string }
  /** From MONTRA's own checks. `null`: this server was never checked. */
  checks: Finding[] | null
  investigation?: boolean
  maybeCustomer?: boolean
}

const n = (x: number, one: string, many = `${one}s`) => `${x.toLocaleString('en-IN')} ${x === 1 ? one : many}`
const some = (list: string[], most = 4) => (list.length > most ? `${list.slice(0, most).join(', ')} and ${list.length - most} more` : list.join(', '))
const pct = (x: number) => `${Math.floor(x)}%`
export const minutes = (m: number) => (m < 90 ? n(Math.max(1, Math.round(m)), 'minute') : m < 48 * 60 ? `${(m / 60).toFixed(m < 600 ? 1 : 0)} hours` : `${Math.round(m / 1440)} days`)
const GB = 1024 ** 3
export const bytes = (b: number) => (b >= 1000 * GB ? `${(b / GB / 1024).toFixed(1)} TB` : b >= GB ? `${(b / GB).toFixed(1)} GB` : `${Math.round(b / 1024 ** 2)} MB`)

/** The middle one of the days before, or null while there are too few of them. */
export const usualDay = (days: number[]) => (days.length < LIMITS.errors.daysNeeded ? null : [...days].sort((a, b) => a - b)[Math.floor(days.length / 2)])
export function manyErrors(errors: number, days: number[]): boolean {
  const usual = usualDay(days)
  return usual !== null && errors >= LIMITS.errors.least && errors >= LIMITS.errors.times * Math.max(usual, 1)
}

function disk(d: Disk): Finding | null {
  const L = LIMITS.disk
  const days = d.daysLeft !== null && d.usedPct >= L.forecastFrom ? d.daysLeft : Infinity
  const level = d.usedPct >= L.critical || days <= L.criticalDays ? 'critical' : d.usedPct >= L.attention || days <= L.attentionDays ? 'attention' : null
  if (!level) return null
  const soon = days <= 30 && d.perDay ? ` It fills by ${bytes(d.perDay)} a day${d.cleanedAt ? `, counted since space was freed on ${DATE.format(new Date(d.cleanedAt))}` : ''}: full in about ${days < 2 ? n(Math.max(1, Math.round(days * 24)), 'hour') : n(Math.round(days), 'day')}.` : ''
  return { key: `disk:${d.mount}`, source: 'grafana', level, what: `${d.mount} is ${pct(d.usedPct)} full.${soon}`, fix: `See what takes the space: sudo du -xh --max-depth=2 ${/^[\w./-]+$/.test(d.mount) ? d.mount : '/'} | sort -h | tail` }
}

/** The report says these itself from the metrics, in better words. */
const SAME_AS = { disk: /disk space|space utilization/i, unit: /^systemd service (down|stuck)/i }

function fromGrafana(i: Input): { cell: Cell; findings: Finding[] } {
  const f: Finding[] = []
  const add = (key: string, level: Finding['level'], what: string, fix?: string) => f.push({ key, source: 'grafana', level, what, ...(fix ? { fix } : {}) })
  const missing: string[] = []
  const m = i.metrics && typeof i.metrics === 'object' && 'ok' in i.metrics ? i.metrics.ok : null
  if (i.metrics === 'silent') add('silent', 'critical', 'It stopped sending metrics.', 'Check that the server is up, then the agent on it: systemctl status alloy')
  if (i.metrics && typeof i.metrics === 'object' && 'failed' in i.metrics) missing.push('metrics')
  if (m) {
    for (const d of m.figures.disks) { const x = disk(d); if (x) f.push(x) }
    if (m.memoryHighMinutes > LIMITS.memoryMinutes) add('memory', 'attention', `Memory was above 90% for ${minutes(m.memoryHighMinutes)} of the last 24 hours.`, 'See what uses it: ps -eo pid,comm,rss --sort=-rss | head')
    const errands = m.failedUnits.filter((u) => ERRAND.test(u)), failed = m.failedUnits.filter((u) => !ERRAND.test(u))
    if (errands.length) add('errands', 'info', `Failed, and harmless as a rule: ${some(errands)}.`)
    for (const u of failed.slice(0, 10)) add(`unit:${u}`, 'attention', `${u} has failed.`, `systemctl status ${u}; journalctl -u ${u} -n 50`)
    if (failed.length > 10) add('units', 'attention', `${failed.length - 10} more services have failed.`, 'systemctl --failed')
    if (m.goneContainers.length) add('containers', 'info', `${n(m.goneContainers.length, 'container')} that ran yesterday ${m.goneContainers.length === 1 ? 'is' : 'are'} gone: ${some(m.goneContainers)}.`)
    const up = m.figures.bootAt === null ? Infinity : i.now - m.figures.bootAt
    if (up < 86_400_000) add('restart', 'info', `The server restarted ${minutes(up / 60_000)} ago.`)
    const e = m.figures.errors
    const usual = usualDay(i.usualErrors)
    if (e !== null && usual !== null && manyErrors(e, i.usualErrors)) {
      f.push({ key: 'errors', source: 'grafana', level: 'attention', what: `${e.toLocaleString('en-IN')} lines in the system log mention an error. A usual day has ${usual.toLocaleString('en-IN')}.`, fix: 'journalctl -p err --since "24 hours ago"', ...(i.errorLines?.length ? { lines: i.errorLines } : {}) })
    }
  }
  if (i.logsFailed) missing.push('logs')
  if (!Array.isArray(i.alerts)) missing.push('alerts')
  else {
    const said = { disk: f.some((x) => x.key.startsWith('disk:')), unit: f.some((x) => x.key.startsWith('unit:') || x.key === 'errands') }
    // Loudest first, because several rules watch the same disk and only the first of them is said.
    for (const a of [...i.alerts].sort((x, y) => RANK[x.level] - RANK[y.level])) {
      if (i.metrics === 'silent' && GONE.test(a.name)) continue
      if (SAME_AS.unit.test(a.name) && said.unit && a.about.every((u) => m?.failedUnits.includes(u))) continue
      if (SAME_AS.disk.test(a.name)) { if (said.disk) continue; said.disk = true }
      const about = a.about.length ? ` (${some(a.about, 3)})` : ''
      if (a.firing) add(`alert:${a.name}`, a.level, `The alert "${a.name}" is firing${about}.`)
      else add(`alert:${a.name}`, a.level === 'info' ? 'info' : 'attention', `The alert "${a.name}" fired ${a.times === 1 ? 'once' : `${a.times} times`} in the last 24 hours and is over${about}.`)
    }
  }
  if (i.metrics === null) {
    const c = cell(f, [], '')
    return { findings: f, cell: f.some((x) => x.level !== 'info') ? c : { state: 'none', text: 'Sends no metrics, or under a name MONTRA does not know' } }
  }
  return { findings: f, cell: cell(f, missing, 'Read, nothing to report') }
}

const RANK = { critical: 0, attention: 1, info: 2 }
/** A part that could not be read keeps a source from being "good", and never hides what the other parts found. */
function cell(f: Finding[], missing: string[], good: string): Cell {
  const worst = f.filter((x) => x.level !== 'info').sort((a, b) => RANK[a.level] - RANK[b.level])[0]
  const not = missing.length ? `Could not be read: ${missing.join(', ')}` : ''
  const partial = not ? { partial: true as const } : {}
  if (worst) return { state: worst.level as 'critical' | 'attention', text: not ? `${worst.what} ${not}` : worst.what, ...partial }
  return not ? { state: 'failed', text: not, ...partial } : { state: 'good', text: good }
}

function fromWazuh(w: Input['wazuh']): { cell: Cell; findings: Finding[] } {
  if ('off' in w) return { findings: [], cell: { state: 'none', text: 'Wazuh is not connected to MONTRA' } }
  if ('failed' in w) return { findings: [], cell: { state: 'failed', text: 'Could not be read' } }
  const f: Finding[] = together(w.serious).slice(0, 12).map((e) => ({
    key: `wazuh:${e.rule}:${e.path ?? ''}`, source: 'wazuh', level: e.level === 'critical' ? 'critical' : 'attention',
    what: `${e.title.slice(0, 240)}${e.path ? `: ${e.path}` : ''}${e.count > 1 ? ` (${e.count.toLocaleString('en-IN')} times)` : ''}`,
    fix: 'If nobody on the team did it, open an incident.',
  }))
  for (const e of together(w.shared ?? [])) f.push({ key: `everywhere:${e.rule}:${e.path ?? ''}`, source: 'wazuh', level: 'info', what: `${e.title.slice(0, 240)}. The same on many servers: see the top of the report.` })
  if (w.agent?.state === 'silent') f.unshift({ key: 'agent', source: 'wazuh', level: 'attention', what: 'The Wazuh agent went silent.', fix: 'Check that the server is up and that nobody stopped the agent.' })
  if (!f.length && (!w.agent || w.agent.state === 'never')) return { findings: [], cell: { state: 'none', text: w.agent ? 'The agent never connected' : 'No agent on this server' } }
  return { findings: f, cell: cell(f, [], 'Agent reporting, nothing serious') }
}

const IST = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false })
const clock = (t: number) => IST.format(new Date(t))
const DATE = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })
/** An hour alone would be read as today's. */
const when = (t: number, now: number) => `${DATE.format(new Date(t)) === DATE.format(new Date(now)) ? '' : `${DATE.format(new Date(t))}, `}${clock(t)} IST`

function fromKuma(sites: Input['sites'], now: number): { cell: Cell; findings: Finding[] } {
  if (!Array.isArray(sites)) return { findings: [], cell: { state: 'failed', text: 'Could not be read' } }
  if (!sites.length) return { findings: [], cell: { state: 'none', text: 'Uptime Kuma watches nothing on this server' } }
  const f: Finding[] = []
  const unread = sites.filter((s) => s.up === null)
  for (const s of sites) {
    const last = s.outages.find((o) => !o.to)
    const down = s.upDay === null ? 0 : (1 - s.upDay) * 1440
    const seen = s.outages.filter((o) => o.to && o.to > now - 86_400_000)
    if (s.up === false) f.push({ key: `site:${s.id}`, source: 'kuma', level: 'critical', what: `${s.name} is down${last ? `, since ${last.earlier ? 'before ' : ''}${when(last.from, now)}` : ''} (${s.target}).`, fix: 'Open it in Uptime Kuma to see the error.' })
    else if (down >= LIMITS.outageMinutes) f.push({ key: `site:${s.id}`, source: 'kuma', level: 'attention', what: `${s.name} was down for about ${minutes(down)} in the last 24 hours${seen.length ? `: ${some(seen.map((o) => `${o.earlier ? 'before ' : ''}${clock(o.from)} to ${clock(o.to!)}`), 3)} IST` : ''} (${s.target}).` })
    if (s.certDays !== null && s.certDays <= LIMITS.certDays) f.push({ key: `cert:${s.id}`, source: 'kuma', level: 'attention', what: s.certDays <= 0 ? `The certificate of ${s.name} has expired.` : `The certificate of ${s.name} ends in ${n(Math.round(s.certDays), 'day')}.`, fix: 'On its server: sudo certbot renew --dry-run' })
  }
  return { findings: f, cell: cell(f, unread.map((s) => s.name), sites.length === 1 ? 'Up all day' : `All ${sites.length} up all day`) }
}

function fromChecks(i: Input): { cell: Cell; findings: Finding[] } {
  const f = [...(i.checks ?? [])]
  if (i.investigation) f.unshift({ key: 'investigation', source: 'montra', level: 'critical', what: 'An intruder was found here. The server is under investigation.', fix: 'Do not restart or update it: that destroys the evidence. Rebuild on a new server.' })
  if (i.checks === null && !f.length) return { findings: [], cell: { state: 'none', text: 'Never checked' } }
  return { findings: f, cell: cell(f, [], 'Nothing new') }
}

/** The worst source decides. "Good" needs the metrics, and every source that covers this server to have been read. */
export function statusOf(cells: Record<Source, Cell>): Status {
  const all = Object.values(cells)
  if (all.some((c) => c.state === 'critical')) return 'critical'
  if (all.some((c) => c.state === 'attention')) return 'attention'
  if (cells.grafana.state === 'none' || all.some((c) => c.state === 'failed')) return 'nodata'
  return 'good'
}

export function judge(i: Input): ServerReport {
  const g = fromGrafana(i), w = fromWazuh(i.wazuh), k = fromKuma(i.sites, i.now), c = fromChecks(i)
  const cells = { grafana: g.cell, wazuh: w.cell, kuma: k.cell, montra: c.cell }
  // Nothing may tell anyone to restart or repair a server whose evidence is kept.
  const keep = (x: Finding): Finding => (i.investigation && x.key !== 'investigation' ? { ...x, fix: undefined } : x)
  return {
    server: i.server, product: i.product, status: statusOf(cells), cells,
    findings: [...c.findings, ...g.findings, ...k.findings, ...w.findings].map(keep).sort((a, b) => RANK[a.level] - RANK[b.level]),
    solved: [], unchecked: [],
    figures: i.metrics && typeof i.metrics === 'object' && 'ok' in i.metrics ? i.metrics.ok.figures : null,
    sites: Array.isArray(i.sites) ? i.sites : [],
    ...(i.investigation ? { investigation: true } : {}), ...(i.maybeCustomer ? { maybeCustomer: true } : {}),
  }
}
