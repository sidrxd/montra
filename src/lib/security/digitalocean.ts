import 'server-only'
import { getConfig } from '../config'
import { guestsOf, powersOf, viewDroplets, type DoDroplet, type DoFirewall, type DropletView, type Guest, type Powers } from './firewall'

/** DigitalOcean, read only: a few GET lists. The token never leaves this file. */

const API = 'https://api.digitalocean.com/v2'
const KEEP_MS = 5 * 60_000

export type Cloud = { state: 'unconfigured' } | { state: 'error'; message: string } | { state: 'ok'; droplets: DropletView[]; guests: Guest[]; reserved: Reserved[] | null; balancers: Balancer[] | null; readAt: number }
/** An address kept for us, whichever droplet it leads to now. */
export interface Reserved { ip: string; droplet: string | null }
export interface Balancer { ip: string; name: string }

const why = (status: number, what: string) =>
  status === 401 ? 'DigitalOcean rejected the token. It may have expired or been deleted.'
  : status === 403 ? `This token may not read ${what}. It needs droplet:read, firewall:read, tag:read, reserved_ip:read and load_balancer:read.`
  : status === 429 ? 'DigitalOcean asked MONTRA to slow down. Try again in a few minutes.'
  : `DigitalOcean answered ${status} when asked for ${what}.`

async function list<T>(token: string, path: 'droplets' | 'firewalls' | 'reserved_ips' | 'load_balancers'): Promise<T[]> {
  const out: T[] = []
  for (let page = 1; page <= 20; page++) {
    const res = await fetch(`${API}/${path}?per_page=200&page=${page}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(12_000) })
      .catch(() => { throw new Error('DigitalOcean did not answer.') })
    if (!res.ok) throw new Error(why(res.status, path))
    const body = (await res.json()) as Record<string, unknown> & { links?: { pages?: { next?: string } } }
    const rows = body[path]
    if (!Array.isArray(rows)) throw new Error(`DigitalOcean’s list of ${path} was not in the expected form.`)
    out.push(...(rows as T[]))
    if (!body.links?.pages?.next) return out
  }
  throw new Error(`DigitalOcean lists more ${path} than MONTRA reads.`)
}

export async function readCloud(token: string): Promise<{ droplets: DropletView[]; guests: Guest[] }> {
  const [d, f] = await Promise.all([list<DoDroplet>(token, 'droplets'), list<DoFirewall>(token, 'firewalls')])
  return { droplets: viewDroplets(d, f), guests: guestsOf(d, f) }
}

/** Null when they could not be read: a token without reserved_ip:read may not. */
const readReserved = (token: string): Promise<Reserved[] | null> =>
  list<{ ip: string; droplet: { name: string } | null }>(token, 'reserved_ips').then((l) => l.map((r) => ({ ip: r.ip, droplet: r.droplet?.name ?? null })), () => null)
/** Null as above. A new one has no address for its first minutes. */
const readBalancers = (token: string): Promise<Balancer[] | null> =>
  list<{ name: string; ip?: string; ipv6?: string }>(token, 'load_balancers').then((l) => l.flatMap((b) => [b.ip, b.ipv6].filter((ip): ip is string => Boolean(ip)).map((ip) => ({ ip, name: b.name }))), () => null)

/** What a token may do and when it ends, from DigitalOcean itself (doctl asks the same address). */
export async function cloudPowers(token: string): Promise<Powers> {
  const res = await fetch('https://cloud.digitalocean.com/v1/oauth/token/info', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8_000) }).catch(() => null)
  return powersOf(res?.ok ? await res.json().catch(() => null) : null, Date.now())
}

/** When MONTRA's own key ends: null for never, undefined when DigitalOcean did not say. */
export async function keyEndsAt(): Promise<number | null | undefined> {
  const p = await cloudPowers((await getConfig()).digitalocean.token.value)
  return p.readOnly === null ? undefined : p.endsAt
}

const g = globalThis as unknown as { __montraCloud?: { token: string; at: number; droplets: DropletView[]; guests: Guest[]; reserved: Reserved[] | null; balancers: Balancer[] | null } }

export async function getCloud(): Promise<Cloud> {
  const token = (await getConfig()).digitalocean.token.value
  if (!token) return { state: 'unconfigured' }
  const c = g.__montraCloud
  if (c && c.token === token && Date.now() - c.at < KEEP_MS) return { state: 'ok', droplets: c.droplets, guests: c.guests, reserved: c.reserved, balancers: c.balancers, readAt: c.at }
  try {
    const [{ droplets, guests }, reserved, balancers] = await Promise.all([readCloud(token), readReserved(token), readBalancers(token)])
    g.__montraCloud = { token, at: Date.now(), droplets, guests, reserved, balancers }
    return { state: 'ok', droplets, guests, reserved, balancers, readAt: Date.now() }
  } catch (e) {
    return { state: 'error', message: e instanceof Error ? e.message : 'DigitalOcean could not be read.' }
  }
}
