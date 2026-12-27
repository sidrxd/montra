import type { OpenPort } from './outside'
import { adviceFor, SIGN, type ProgramRow } from './programs.ts'
import type { Agent } from './warnings'
import type { WebRow } from './websites'

/** What the scans found on one server. A field that is absent was not measured. */
export interface ServerScan {
  /** Matches a customer project by name: no outside test without written permission. */
  maybeCustomer?: boolean
  os?: string
  osUnsupported?: boolean
  ips?: string[]
  intrusion?: { state: 'found' | 'none' | 'unchecked'; note?: string }
  emptyPasswords?: string[]
  listens?: number[]
  openCaches?: number[]
  openDatabases?: number
  sshPasswords?: boolean
  sshRoot?: boolean
  hostFirewall?: boolean
  restartNeeded?: boolean
  securityUpdates?: number
  flaws?: Record<'system' | 'app' | 'container', { critical: number; high: number }>
  kernel?: { version: string; high?: number; exploited?: string[]; ransom?: string[] }
  exploited?: Flaw[]
  /** When the server sent the software list this was judged from. Absent for the first scan. */
  listAt?: string
}
export interface Flaw { id: string; title: string; ransom: boolean; area: string; packages: string[]; fixed: string; places: number }
export interface Snapshot { version: 1; builtAt: string; at: { intrusion: string; settings: string; flaws: string }; servers: Record<string, ServerScan> }

export type Level = 'act' | 'soon' | 'unknown' | 'ok'
export interface Issue { level: 'act' | 'soon'; what: string; fix: string }

/** One layer of protection on one server. `null` = nobody knows, never "fine". */
export type Layer = 'good' | 'poor' | 'bad' | null
export interface LayerView { state: Layer; text: string }
export const LAYERS = ['traces', 'flaws', 'outside', 'firewall', 'metrics', 'agent'] as const
export type LayerKey = (typeof LAYERS)[number]
export const LAYER_NAME: Record<LayerKey, string> = { traces: 'Intruder check', flaws: 'Flaw scan', outside: 'Outside test', firewall: 'Firewall', metrics: 'Monitoring', agent: 'Wazuh agent' }

export interface Input {
  scan?: ServerScan
  /** Open ports from the outside test, or null when this server was not tested. */
  open: OpenPort[] | null
  /** From DigitalOcean: firewall names, or null when not known. */
  cloudFirewalls: string[] | null
  reporting: boolean | null
  /** From Wazuh: this server's agent, or null when it has none or Wazuh could not be read. */
  agent?: Agent | null
  /** Whether Wazuh could be read at all. */
  wazuhRead?: boolean
  /** Serious warnings in the last day. */
  serious?: number
  /** What the weekly test found on this server's websites. */
  web?: Pick<WebRow, 'site' | 'what' | 'verdict' | 'accepted'>[]
  /** What the server's own watcher reported in the last week. */
  programs?: Pick<ProgramRow, 'sign' | 'file' | 'running' | 'accepted'>[]
}
export interface Verdict { level: Level; issues: Issue[]; layers: Record<LayerKey, LayerView> }

const n = (x: number, one: string, many = `${one}s`) => `${x} ${x === 1 ? one : many}`

const KEEP = 'Do not update or restart this server: that destroys the evidence. The rebuild solves it.'

/**
 * The verdict on one server. "ok" needs every layer that finds problems to have looked;
 * otherwise the best a server can be is "unknown".
 */
export function assess({ scan, open, cloudFirewalls, reporting, agent, wazuhRead = true, serious = 0, web = [], programs = [] }: Input): Verdict {
  const issues: Issue[] = []
  const act = (what: string, fix: string) => issues.push({ level: 'act', what, fix })
  const soon = (what: string, fix: string) => issues.push({ level: 'soon', what, fix })

  const tr = scan?.intrusion
  // The evidence is on this server: no advice here may tell anyone to update or restart it.
  const keep = tr?.state === 'found'
  if (tr?.state === 'found') act(tr.note ?? 'An intruder was found.', 'Take a snapshot, then rebuild on a new server and restore data only.')
  const odd = programs.filter((p) => !p.accepted), jobs = odd.filter((p) => p.sign === 'job').length
  for (const p of odd.filter((p) => p.sign !== 'job').slice(0, 3)) act(`${SIGN[p.sign].what} ${p.running ? 'is running' : 'was running this week'}: ${p.file}`, adviceFor(p.sign))
  if (jobs) soon(`${n(jobs, 'new scheduled job or service', 'new scheduled jobs or services')} this week`, 'Listed below. If nobody on the team did it, open an incident.')
  const bad = (open ?? []).filter((p) => p.risk === 'never' && !p.accepted)
  const review = (open ?? []).filter((p) => p.risk === 'review' && !p.accepted)
  if (bad.length) act(`Open to the internet: ${bad.map((p) => `${p.service} (${p.port})`).join(', ')}`, 'Close these ports in the cloud firewall.')
  const publicCache = bad.filter((p) => scan?.openCaches?.includes(p.port))
  if (publicCache.length) act(`The cache on port ${publicCache.map((p) => p.port).join(', ')} is reachable and has no password`, 'Close the port today, then set a password.')

  const weak = web.filter((w) => !w.accepted)
  const wide = weak.filter((w) => w.verdict === 'act').map((w) => `${w.what.charAt(0).toLowerCase()}${w.what.slice(1)} on ${w.site}`)
  if (wide.length) act(`From the internet: ${[...new Set(wide)].slice(0, 4).join(', ')}${wide.length > 4 ? ' and more' : ''}`, 'Listed below, each with what to do.')
  const lesser = weak.filter((w) => w.verdict === 'look').length
  if (lesser) soon(`${n(lesser, 'smaller weak point')} on its websites`, 'Fix them, or mark them as expected.')

  const flaws = scan?.exploited ?? []
  const ids = new Set(flaws.filter((f) => f.area !== 'kernel').map((f) => f.id))
  if (ids.size) soon(`${n(ids.size, 'flaw')} in installed software that attackers already use`, keep ? KEEP : 'Install the fixed versions listed below.')
  const k = scan?.kernel
  if (k?.exploited?.length) soon(`${n(k.exploited.length, 'kernel flaw')} that attackers already use`, keep ? KEEP : 'Install updates and plan a restart.')
  if (scan?.osUnsupported) soon(`${scan.os} no longer gets free security updates`, 'Move to a supported version, or buy extended support.')
  if (scan?.emptyPasswords?.length) soon(`No password on: ${scan.emptyPasswords.join(', ')}`, scan.sshPasswords ? 'Set a password or lock the account.' : 'Lock the account, once sudo no longer depends on it.')
  if (scan?.openCaches?.length && !publicCache.length) soon(`A cache without a password on port ${scan.openCaches.join(', ')}`, 'Set a password, so one hacked server does not open the rest.')
  if (scan?.sshPasswords) soon('SSH accepts passwords', 'Allow keys only.')
  if (review.length) soon(`Check whether the internet should reach ${review.map((p) => `${p.service} (${p.port})`).join(', ')}`, 'Close them, or mark them as expected.')

  // "Soon", not "now": Wazuh reports what is unusual, and a person has to say whether it is an attack.
  if (serious) soon(`${n(serious, 'serious warning')} from Wazuh in the last day`, 'Read them below. If nobody on the team did it, open an incident.')
  if (agent?.state === 'silent') soon('The Wazuh agent went silent', 'Check that the server is up and that nobody stopped the agent.')

  const layers: Verdict['layers'] = {
    traces: tr?.state === 'found' ? { state: 'bad', text: 'Intruder found' } : tr?.state === 'none' ? { state: 'good', text: 'No trace found' } : { state: null, text: tr?.note ?? 'Never checked' },
    flaws: !scan?.flaws ? { state: null, text: 'Never scanned' } : ids.size || k?.exploited?.length ? { state: 'poor', text: 'Flaws attackers already use' } : k && k.exploited ? { state: 'good', text: 'Scanned, none that attackers use' } : { state: null, text: 'Software scanned; kernel could not be matched' },
    outside: open === null ? { state: null, text: scan?.maybeCustomer ? 'Not tested: may belong to a customer' : 'Not tested' } : bad.length ? { state: 'bad', text: `${n(bad.length, 'port')} to close` } : review.length ? { state: 'poor', text: `${n(review.length, 'port')} to look at` } : { state: 'good', text: 'Nothing unexpected open' },
    firewall: cloudFirewalls ? (cloudFirewalls.length ? { state: 'good', text: `Cloud firewall: ${cloudFirewalls.join(', ')}` } : scan?.hostFirewall ? { state: 'good', text: 'Firewall on the server itself' } : { state: 'bad', text: 'No firewall' }) : scan?.hostFirewall ? { state: 'good', text: 'Firewall on the server itself' } : { state: null, text: scan?.hostFirewall === false ? 'None on the server; the cloud side is not connected' : 'Not known' },
    metrics: reporting === true ? { state: 'good', text: 'Reporting' } : reporting === false ? { state: 'bad', text: 'Silent' } : { state: null, text: 'Could not be matched' },
    agent: !wazuhRead ? { state: null, text: 'Wazuh could not be read' } : !agent ? { state: null, text: 'Not installed' } : agent.state === 'watching' ? { state: 'good', text: 'Watching' } : agent.state === 'silent' ? { state: 'bad', text: 'Silent' } : { state: 'poor', text: 'Installed, never connected' },
  }
  if (layers.firewall.state === 'bad') act('No firewall in front of this server', 'Attach a DigitalOcean firewall that allows only what it needs.')

  const looked = layers.traces.state !== null && layers.flaws.state !== null && layers.outside.state !== null
  const level: Level = issues.some((i) => i.level === 'act') ? 'act' : issues.length ? 'soon' : looked ? 'ok' : 'unknown'
  issues.sort((a, b) => (a.level === b.level ? 0 : a.level === 'act' ? -1 : 1))
  return { level, issues, layers }
}

export interface Weakness { id: string; title: string; ransom: boolean; areas: string[]; packages: string[]; servers: string[] }

/** Every flaw attackers already use, once, with the servers that have it: most servers first. */
export function weaknesses(servers: Record<string, ServerScan>): Weakness[] {
  const by = new Map<string, { title: string; ransom: boolean; areas: Set<string>; packages: Set<string>; servers: Set<string> }>()
  const add = (id: string, title: string, ransom: boolean, area: string, packages: string[], server: string) => {
    const w = by.get(id) ?? { title: '', ransom: false, areas: new Set<string>(), packages: new Set<string>(), servers: new Set<string>() }
    w.title ||= title
    w.ransom ||= ransom
    w.areas.add(area)
    packages.forEach((p) => w.packages.add(p))
    w.servers.add(server)
    by.set(id, w)
  }
  for (const [name, s] of Object.entries(servers)) {
    for (const f of s.exploited ?? []) add(f.id, f.title, f.ransom, f.area, f.packages, name)
    for (const id of s.kernel?.exploited ?? []) add(id, '', s.kernel!.ransom?.includes(id) ?? false, 'kernel', [], name)
  }
  return [...by].map(([id, w]) => ({ id, title: w.title || 'Linux kernel flaw', ransom: w.ransom, areas: [...w.areas].sort(), packages: [...w.packages].slice(0, 6), servers: [...w.servers].sort() }))
    .sort((a, b) => Number(b.ransom) - Number(a.ransom) || b.servers.length - a.servers.length || a.id.localeCompare(b.id))
}
