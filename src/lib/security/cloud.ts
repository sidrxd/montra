import { risky, type DropletView } from './firewall.ts'
import { PORTS, portInfo } from './ports.ts'
import type { Message } from './warnings'

/** What changed in DigitalOcean since MONTRA last looked. No network here, so all of it can be tested. */

interface Seen {
  name: string
  walls: string[]
  /** Risky ports the firewall lets everyone through to. Empty without a firewall: then it is every port. */
  risky: number[]
  node: boolean
  /** When it appeared, if that was after MONTRA began to look. */
  since?: number
  /** The check one day later was done. */
  asked?: boolean
}

export type CloudKind = 'new' | 'gone' | 'bare' | 'guarded' | 'opened' | 'closed' | 'unwatched' | 'unread' | 'key'
export interface CloudChange { at: number; kind: CloudKind; names: string[]; ip?: string; walls?: string[]; ports?: number[]; node?: boolean; note?: string }

export interface CloudState {
  version: 1
  /** The first reading. It is the starting point, so it announces nothing. */
  since?: number
  lastOk?: number
  /** The risky ports MONTRA knew at the last reading: a longer list in a new release is not a change in DigitalOcean. */
  ports: number[]
  droplets: Record<string, Seen>
  changes: CloudChange[]
  /** Recorded, but not sent yet. */
  untold: CloudChange[]
  failingSince?: number
  failTold?: boolean
  strangeSince?: number
  key?: { endsAt: number | null; checkedAt: number; told?: number }
  lastTellError?: string
}
export const EMPTY_CLOUD: CloudState = { version: 1, ports: [], droplets: {}, changes: [], untold: [] }

export interface CloudReading {
  /** Null when DigitalOcean could not be read. */
  droplets: DropletView[] | null
  error?: string
  /** Is this droplet in Teleport, does it have a Wazuh agent? Null when that could not be read. */
  watched?: (d: DropletView) => { teleport: boolean; wazuh: boolean | null } | null
  /** When the key ends. Left out when it was not asked this time. */
  keyEndsAt?: number | null
}

const HOUR = 3_600_000, DAY = 24 * HOUR
/** Days before the end of the key on which to say so. */
const KEY_DAYS = [3, 14]

/** Droplets old enough for the question "is anyone watching it?", which needs Teleport and Wazuh. */
export const toAsk = (s: CloudState, now: number) => Object.values(s.droplets).some((d) => d.since && !d.asked && !d.node && now - d.since >= DAY)

export function decideCloud(s: CloudState, r: CloudReading, now: number): CloudState {
  const found: CloudChange[] = []
  const key = keyState(s, r, now, found)
  if (!r.droplets) {
    const failingSince = s.failingSince ?? now
    const say = !s.failTold && now - failingSince >= HOUR
    if (say) found.push({ at: now, kind: 'unread', names: [], note: r.error })
    return record({ ...s, key, failingSince, failTold: s.failTold || say }, found, now)
  }

  const after: Record<string, Seen> = {}
  for (const d of r.droplets) after[d.id] = { name: d.name, walls: d.firewalls, risky: risky(d), node: d.node, since: s.droplets[d.id]?.since, asked: s.droplets[d.id]?.asked }
  const good = { ...s, key, failingSince: undefined, failTold: undefined, strangeSince: undefined, lastOk: now, ports: PORTS.filter((p) => p.risk === 'never').map((p) => p.port), droplets: after }
  if (!s.since) return record({ ...good, since: now }, found, now)
  if (!s.strangeSince && strange(s.droplets, after)) return record({ ...s, key, strangeSince: now }, found, now)

  // One rule often covers many droplets, so the same change on several of them is one line.
  const add = (kind: CloudKind, name: string, ports: number[] = []) => {
    const same = found.find((c) => c.kind === kind && String(c.ports ?? []) === String(ports))
    if (same) same.names.push(name)
    else found.push({ at: now, kind, names: [name], ports })
  }
  for (const d of r.droplets) {
    const was = s.droplets[d.id], is = after[d.id]
    if (!was) {
      is.since = now
      found.push({ at: now, kind: 'new', names: [d.name], ip: d.ips[0], walls: is.walls, ports: is.risky, node: d.node })
      continue
    }
    if (was.walls.length && !is.walls.length) add('bare', d.name)
    else if (!was.walls.length && is.walls.length) add('guarded', d.name, is.risky)
    else {
      const opened = is.risky.filter((p) => !was.risky.includes(p) && s.ports.includes(p))
      const closed = was.risky.filter((p) => !is.risky.includes(p) && good.ports.includes(p))
      if (opened.length) add('opened', d.name, opened)
      if (closed.length) add('closed', d.name, closed)
    }
    const w = is.since && !is.asked && !is.node && now - is.since >= DAY ? r.watched?.(d) : null
    if (w) {
      is.asked = true
      const missing = [...(w.teleport ? [] : ['is not in Teleport']), ...(w.wazuh === false ? ['has no Wazuh agent'] : [])]
      if (missing.length) found.push({ at: now, kind: 'unwatched', names: [d.name], note: missing.join(' and ') })
    }
  }
  for (const [id, was] of Object.entries(s.droplets)) if (!after[id]) found.push({ at: now, kind: 'gone', names: [was.name], node: was.node })
  return record(good, found, now)
}

/** More than half gone or without a firewall all at once is more often a bad answer than the truth, so a second look decides. */
function strange(before: Record<string, Seen>, after: Record<string, Seen>): boolean {
  const ids = Object.keys(before)
  const hit = ids.filter((id) => !after[id] || (before[id].walls.length > 0 && !after[id].walls.length))
  return ids.length >= 5 && hit.length > ids.length / 2
}

function keyState(s: CloudState, r: CloudReading, now: number, found: CloudChange[]): CloudState['key'] {
  if (r.keyEndsAt === undefined) return s.key
  const endsAt = r.keyEndsAt
  // The end is worked out from "seconds left", so it moves a little. A new key moves it by days.
  const same = s.key?.endsAt != null && endsAt !== null && Math.abs(s.key.endsAt - endsAt) < DAY / 2
  const told = same ? s.key?.told : undefined
  const mark = endsAt === null || endsAt < now ? undefined : KEY_DAYS.find((d) => endsAt - now <= d * DAY)
  if (mark === undefined || (told !== undefined && told <= mark)) return { endsAt, checkedAt: now, told }
  found.push({ at: now, kind: 'key', names: [], note: new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long' }).format(endsAt!) })
  return { endsAt, checkedAt: now, told: mark }
}

/** The cluster's own comings and goings, and good news, are kept but not sent. */
const worthSending = (c: CloudChange) => (c.kind === 'gone' ? !c.node : c.kind === 'new' ? !c.node || toneOf(c) === 'alarm' : c.kind !== 'guarded' && c.kind !== 'closed')

const record = (s: CloudState, found: CloudChange[], now: number): CloudState => ({
  ...s,
  changes: [...found, ...s.changes].slice(0, 200),
  untold: [...s.untold.filter((c) => now - c.at < DAY), ...found.filter(worthSending)],
})

/* ------------------------------------------------------------------ words */

export function toneOf(c: CloudChange): 'alarm' | 'warn' | 'live' | 'unknown' {
  if (c.kind === 'bare' || c.kind === 'opened') return 'alarm'
  if (c.kind === 'new') return !c.walls?.length || c.ports?.length ? 'alarm' : c.node ? 'unknown' : 'warn'
  if (c.kind === 'guarded') return c.ports?.length ? 'warn' : 'live'
  if (c.kind === 'closed') return 'live'
  return c.kind === 'gone' && c.node ? 'unknown' : 'warn'
}

const who = (n: string[]) => (n.length > 6 ? `${n.slice(0, 5).join(', ')} and ${n.length - 5} more` : n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}` : (n[0] ?? ''))
const services = (ports: number[] = []) => ports.map((p) => `${portInfo(p).name} (${p})`).join(', ')
const ALL = 'so every port is open to the internet'

export function sentence(c: CloudChange): string {
  const n = who(c.names), many = c.names.length > 1
  switch (c.kind) {
    case 'new': return `${n}${c.ip ? ` (${c.ip})` : ''} is a new ${c.node ? 'machine of the Kubernetes cluster' : 'droplet'}. ${!c.walls?.length ? `It has no firewall, ${ALL}.` : c.ports?.length ? `Its firewall lets everyone through to ${services(c.ports)}.` : `Firewall: ${c.walls.join(', ')}.`}`
    case 'gone': return `${n} was deleted.`
    case 'bare': return `${n} ${many ? 'have' : 'has'} no firewall any more, ${ALL}.`
    case 'guarded': return `${n} now ${many ? 'have' : 'has'} a firewall${c.ports?.length ? `, but it lets everyone through to ${services(c.ports)}` : ''}.`
    case 'opened': return `The firewall now lets everyone through to ${services(c.ports)} on ${n}.`
    case 'closed': return `The firewall no longer lets everyone through to ${services(c.ports)} on ${n}.`
    case 'unwatched': return `${n} was created a day ago and still ${c.note}.`
    case 'unread': return `DigitalOcean could not be read for an hour, so new droplets and firewall changes go unnoticed.${c.note ? ` ${c.note}` : ''}`
    case 'key': return `MONTRA’s key for DigitalOcean ends on ${c.note}. Make a new read-only key and enter it under Settings, Connections, DigitalOcean.`
  }
}

function headline(c: CloudChange): string {
  const n = who(c.names), many = c.names.length > 1
  switch (c.kind) {
    case 'new': return `New droplet: ${n}${c.walls?.length ? '' : ', without a firewall'}`
    case 'gone': return `Droplet deleted: ${n}`
    case 'bare': return `${n} lost ${many ? 'their' : 'its'} firewall`
    case 'opened': return `Firewall opened to everyone: ${n}`
    case 'unwatched': return `Nobody is watching ${n}`
    case 'unread': return 'MONTRA cannot read DigitalOcean'
    case 'key': return 'MONTRA’s DigitalOcean key ends soon'
    default: return sentence(c)
  }
}

const MOST = 12
export function cloudMessage(list: CloudChange[]): Message | null {
  if (!list.length) return null
  const worst = [...list].sort((a, b) => Number(toneOf(b) === 'alarm') - Number(toneOf(a) === 'alarm'))
  return {
    urgent: toneOf(worst[0]) === 'alarm',
    summary: list.length === 1 ? headline(list[0]) : `DigitalOcean: ${list.length} changes to look at`,
    lines: [...worst.slice(0, MOST).map(sentence), ...(worst.length > MOST ? [`and ${worst.length - MOST} more, in MONTRA under Security, Cloud firewalls`] : [])],
  }
}
