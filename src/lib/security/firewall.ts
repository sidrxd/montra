import type { Accepted } from './outside'
import { PORTS } from './ports.ts'

/**
 * Reads DigitalOcean's answer. Pure, so the rules can be tested.
 * Rules of every firewall on a droplet add up; a deny rule beats every allow.
 * A droplet with no firewall lets everything through.
 */
export interface DoRule { protocol: string; ports: string; action?: 'allow' | 'deny'; sources?: { addresses?: string[] } }
export interface DoFirewall { id: string; name: string; status: string; droplet_ids: number[] | null; tags: string[] | null; inbound_rules: DoRule[] | null }
export interface DoDroplet { id: number; name: string; status: string; tags?: string[]; region?: { slug?: string }; networks?: { v4?: { ip_address: string; type: string }[]; v6?: { ip_address: string; type: string }[] } }

const ANYONE = new Set(['0.0.0.0/0', '::/0'])
type Range = [number, number]

function range(ports: string): Range | null {
  if (ports === '0' || ports === 'all' || ports === '') return [1, 65535]
  const m = /^(\d+)(?:-(\d+))?$/.exec(ports.trim())
  return m ? [Number(m[1]), Number(m[2] ?? m[1])] : null
}

/** Take one range out of a list of ranges. */
function minus(list: Range[], [a, b]: Range): Range[] {
  return list.flatMap(([x, y]): Range[] => (b < x || a > y ? [[x, y]] : [...(x < a ? [[x, a - 1] as Range] : []), ...(y > b ? [[b + 1, y] as Range] : [])]))
}

function join(list: Range[]): Range[] {
  const out: Range[] = []
  for (const [a, b] of [...list].sort((p, q) => p[0] - q[0])) {
    const last = out[out.length - 1]
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b)
    else out.push([a, b])
  }
  return out
}

export interface DropletView {
  id: number
  name: string
  region: string
  ips: string[]
  ips6: string[]
  on: boolean
  firewalls: string[]
  /** A machine of a Kubernetes cluster. The cluster adds and removes these by itself. */
  node: boolean
  /** TCP port ranges anyone on the internet may reach, as the rules read. */
  open: Range[]
}

/** Is this droplet behind this firewall? Attached by itself or by a tag. */
const guards = (f: DoFirewall, d: DoDroplet) => Boolean(f.droplet_ids?.includes(d.id) || f.tags?.some((t) => d.tags?.includes(t)))

export function viewDroplets(droplets: DoDroplet[], firewalls: DoFirewall[]): DropletView[] {
  return droplets.map((d) => {
    const mine = firewalls.filter((f) => guards(f, d))
    const rules = mine.flatMap((f) => f.inbound_rules ?? []).filter((r) => r.protocol === 'tcp' && r.sources?.addresses?.some((a) => ANYONE.has(a)))
    const pick = (action: 'allow' | 'deny') => rules.filter((r) => (r.action ?? 'allow') === action).map((r) => range(r.ports)).filter((r): r is Range => r !== null)
    const open = mine.length ? pick('deny').reduce(minus, join(pick('allow'))) : [[1, 65535] as Range]
    return {
      id: d.id, name: d.name, region: d.region?.slug ?? '', on: d.status === 'active', firewalls: mine.map((f) => f.name), open,
      node: d.tags?.some((t) => t === 'k8s' || t.startsWith('k8s:')) ?? false,
      ips: (d.networks?.v4 ?? []).filter((n) => n.type === 'public').map((n) => n.ip_address),
      ips6: (d.networks?.v6 ?? []).filter((n) => n.type === 'public').map((n) => n.ip_address),
    }
  })
}

/** One outside address that firewalls let in further than the public. */
export interface Guest {
  address: string
  firewalls: string[]
  /** Droplets it may reach on every port. */
  wide: string[]
  /** Droplets it may reach only on `ports`. */
  narrow: string[]
  ports: string[]
}
const INSIDE = /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|f[cd]|fe80)/i
const isEvery = (ports: string) => { const r = range(ports); return Boolean(r && r[0] === 1 && r[1] === 65535) }

/** Everyone but the public, our private network and rules nobody uses. The widest first. */
export function guestsOf(droplets: DoDroplet[], firewalls: DoFirewall[]): Guest[] {
  const by = new Map<string, { firewalls: Set<string>; reach: Map<string, Set<string>> }>()
  for (const f of firewalls) {
    const behind = droplets.filter((d) => guards(f, d)).map((d) => d.name)
    if (!behind.length) continue
    for (const r of f.inbound_rules ?? []) for (const a of r.action === 'deny' ? [] : r.sources?.addresses ?? []) {
      const address = a.replace(/\/(32|128)$/, '')
      if (ANYONE.has(a) || INSIDE.test(address)) continue
      const g = by.get(address) ?? { firewalls: new Set(), reach: new Map() }
      g.firewalls.add(f.name)
      for (const n of behind) g.reach.set(n, (g.reach.get(n) ?? new Set()).add(r.ports))
      by.set(address, g)
    }
  }
  return [...by].map(([address, g]): Guest => {
    const [wide, narrow] = [true, false].map((all) => [...g.reach].filter(([, ports]) => [...ports].some(isEvery) === all))
    return {
      address, firewalls: [...g.firewalls].sort(), wide: wide.map(([n]) => n).sort(), narrow: narrow.map(([n]) => n).sort(),
      ports: [...new Set(narrow.flatMap(([, p]) => [...p]))].sort((a, b) => parseInt(a) - parseInt(b)),
    }
  }).sort((a, b) => b.wide.length - a.wide.length || b.narrow.length - a.narrow.length || a.address.localeCompare(b.address))
}

export interface GuestRow extends Guest { customer: boolean; accepted?: Accepted }
/** Those that are none of our own servers. */
export const strangers = (list: Guest[], ours: { servers: Record<string, string>; customers: string[] }, accepted: Record<string, Accepted>): GuestRow[] =>
  list.filter((g) => !Object.hasOwn(ours.servers, g.address)).map((g) => ({ ...g, customer: ours.customers.includes(g.address), accepted: accepted[g.address] }))
    .sort((a, b) => Number(Boolean(a.accepted)) - Number(Boolean(b.accepted)))

export interface Powers { readOnly: boolean | null; beyond: string[]; endsAt: number | null }

/** Read-only means every permission is a read. An answer that lists none proves nothing. */
export function powersOf(info: unknown, now: number): Powers {
  const i = (info ?? {}) as { scopes?: unknown; expires_in_seconds?: unknown }
  const scopes = Array.isArray(i.scopes) ? i.scopes.filter((x): x is string => typeof x === 'string') : []
  const beyond = scopes.filter((x) => x !== 'read' && !x.endsWith(':read'))
  return { readOnly: scopes.length ? !beyond.length : null, beyond, endsAt: typeof i.expires_in_seconds === 'number' && i.expires_in_seconds > 0 ? now + i.expires_in_seconds * 1000 : null }
}

/** Ports that should never be open to everyone, and that this droplet's firewalls let through. */
export const risky = (d: DropletView) => (d.firewalls.length ? PORTS.filter((p) => p.risk === 'never' && allows(d, p.port)).map((p) => p.port) : [])
/** DigitalOcean's name for a server and its own name can differ, so its addresses in the scans count too. */
export const serverNames = (servers: Record<string, { ips?: string[] }> = {}) => {
  const byIp = new Map(Object.entries(servers).flatMap(([name, s]) => (s.ips ?? []).map((ip) => [ip, name] as const)))
  return (d: DropletView) => [d.name, ...d.ips.flatMap((ip) => byIp.get(ip) ?? [])]
}
export const allows = (d: DropletView, port: number) => d.open.some(([a, b]) => port >= a && port <= b)
export const rangeText = (open: Range[]) => (open.length === 1 && open[0][0] === 1 && open[0][1] === 65535 ? 'every port' : open.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(', '))
