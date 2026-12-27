import 'server-only'
import net from 'node:net'
import os from 'node:os'
import { testContactPoint } from '../alerting/notify'
import { checksSettings } from '../checks/store'
import { getCloud } from './digitalocean'
import { merge, type Found, type Target } from './outside'
import { PORTS } from './ports'
import { readOutside, readSnapshot, writeOutside } from './store'

/**
 * The outside test: from MONTRA's own server, try to open each listed port on each of our
 * public addresses, then hang up. No data is sent and no sign-in is tried.
 *
 * Deliberately slow (40 at a time, every six hours): it must never look like an attack to our
 * hosting companies, or slow down a server. Servers whose names match a customer project are
 * never tested: that needs their written permission.
 */
const EVERY_MS = 6 * 3_600_000
const PARALLEL = 40
const TIMEOUT_MS = 3_000
const MAYBE_CUSTOMER = /customer/i

const g = globalThis as unknown as { __montraOutside?: { started: boolean; running: boolean } }
const S = (g.__montraOutside ??= { started: false, running: false })

/** Where security messages go: its own setting first, else the contact point the third-party checks use. */
export const securityNotifyTo = () => process.env.MONTRA_SECURITY_NOTIFY || checksSettings().notifyTo

export const outsideRunning = () => S.running
export const outsideOff = () => process.env.MONTRA_OUTSIDE_TEST === 'off'

function once(ip: string, port: number): Promise<'open' | 'refused' | 'silent'> {
  return new Promise((resolve) => {
    const s = net.connect({ host: ip, port, timeout: TIMEOUT_MS })
    const end = (r: 'open' | 'refused' | 'silent') => { s.destroy(); resolve(r) }
    s.once('connect', () => end('open'))
    s.once('timeout', () => end('silent'))
    s.once('error', (e: NodeJS.ErrnoException) => end(e.code === 'ECONNREFUSED' ? 'refused' : 'silent'))
  })
}

const ownAddresses = () => Object.values(os.networkInterfaces()).flatMap((l) => (l ?? []).map((a) => a.address)).concat(process.env.MONTRA_OWN_IP ?? [])

/**
 * Which server each of our public addresses leads to, for the weekly website test: it only touches these.
 * Null while DigitalOcean cannot be read, because a list with holes would call our own websites strangers.
 */
export async function ourAddresses(): Promise<{ servers: Record<string, string>; customers: string[] } | null> {
  const cloud = await getCloud()
  if (cloud.state === 'error' || (cloud.state === 'ok' && !(cloud.reserved && cloud.balancers))) return null
  const servers: Record<string, string> = {}, customers: string[] = []
  const put = (ip: string, name: string, customer = MAYBE_CUSTOMER.test(name)) => { if (!net.isIP(ip)) return; if (customer) customers.push(ip); else servers[ip] ??= name }
  for (const [name, s] of Object.entries(readSnapshot()?.servers ?? {})) for (const ip of s.ips ?? []) put(ip, name, s.maybeCustomer || MAYBE_CUSTOMER.test(name))
  if (cloud.state === 'ok') {
    for (const d of cloud.droplets) for (const ip of [...d.ips, ...d.ips6]) put(ip, d.name)
    for (const r of cloud.reserved ?? []) if (r.droplet) put(r.ip, r.droplet)
    for (const b of cloud.balancers ?? []) put(b.ip, `Load balancer ${b.name}`)
  }
  for (const ip of ownAddresses()) put(ip, os.hostname(), false)
  return { servers, customers }
}

/** Our public addresses: from the scans, and from DigitalOcean when connected, so new droplets are included. */
export async function targets(): Promise<Target[]> {
  const out = new Map<string, string>()
  for (const [name, s] of Object.entries(readSnapshot()?.servers ?? {})) if (!s.maybeCustomer && !MAYBE_CUSTOMER.test(name)) for (const ip of s.ips ?? []) out.set(ip, name)
  const cloud = await getCloud()
  if (cloud.state === 'ok') for (const d of cloud.droplets) if (d.on && !MAYBE_CUSTOMER.test(d.name)) for (const ip of d.ips) if (!out.has(ip)) out.set(ip, d.name)
  // A server reaches its own address without leaving, past every firewall, so that result would be wrong.
  const own = new Set(ownAddresses())
  return [...out].filter(([ip]) => net.isIPv4(ip) && !own.has(ip)).map(([ip, name]) => ({ ip, name }))
}

export async function runOutside(): Promise<void> {
  if (S.running) return
  S.running = true
  try {
    const startedAt = Date.now()
    const list = await targets()
    const found: Found = new Map(list.map((t) => [t.ip, { name: t.name, open: [] as number[] }]))
    // Port by port across all servers, so no single server gets a burst.
    const jobs = PORTS.flatMap((p) => list.map((t) => ({ ip: t.ip, port: p.port })))
    let next = 0
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      while (next < jobs.length) {
        const j = jobs[next++]
        let r = await once(j.ip, j.port)
        if (r === 'silent') r = await once(j.ip, j.port) // one lost packet is not a closed port
        if (r === 'open') found.get(j.ip)!.open.push(j.port)
      }
    }))
    // Read again: someone may have marked a port as expected while this ran.
    writeOutside(merge(readOutside(), found, startedAt, Date.now()).next)
    await tell()
  } finally {
    S.running = false
  }
}

/** One message for everything newly open. */
async function tell(): Promise<void> {
  const f = readOutside()
  // A port that closed again, or was marked as expected, before the message got out is not news.
  const due = f.untold.filter((c) => f.results[c.ip]?.open[c.port] && !f.accepted[`${c.ip}:${c.port}`])
  const notifyTo = securityNotifyTo()
  if (!due.length) { if (f.untold.length) writeOutside({ ...f, untold: [] }); return }
  if (!notifyTo) return
  const { portInfo } = await import('./ports')
  const never = due.filter((c) => portInfo(c.port).risk === 'never').length
  let error: string | undefined
  try {
    await testContactPoint(notifyTo, {
      labels: { alertname: 'Newly open to the internet', severity: never ? 'critical' : 'warning', source: 'montra' },
      annotations: {
        summary: `${due.length} port${due.length === 1 ? '' : 's'} newly open to the internet`,
        description: due.map((c) => `${c.name} (${c.ip}): ${portInfo(c.port).name}, port ${c.port}`).join('\n').slice(0, 3500),
      },
    })
  } catch (e) { error = e instanceof Error ? e.message : String(e) }
  const now = readOutside()
  writeOutside({ ...now, lastTellError: error, untold: error ? now.untold : now.untold.filter((c) => !due.some((d) => d.at === c.at && d.ip === c.ip && d.port === c.port)) })
}

export function startOutsideTest() {
  if (S.started || outsideOff()) return
  S.started = true
  const tick = async () => {
    try {
      const f = readOutside()
      if (!S.running && Date.now() - (f.lastRun?.startedAt ?? 0) >= EVERY_MS) await runOutside()
      else if (!S.running && f.untold.length) await tell()
    } catch (e) { console.error('MONTRA outside test:', e instanceof Error ? e.message : e) }
  }
  setTimeout(() => void tick(), 60_000).unref?.()
  setInterval(() => void tick(), 10 * 60_000).unref?.()
}
