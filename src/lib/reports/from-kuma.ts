import 'server-only'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { every } from '../security/every'
import { readJson, writeJson } from '../store'
import { readUptime, type UptimeMonitor } from '../uptime-kuma'
import { EMPTY_NOTES, note, type KumaNotes } from './outages'
import type { Site } from './types'

const FILE = 'reports-outages.json'
export const readNotes = () => readJson<KumaNotes>(FILE, EMPTY_NOTES)

/** Every minute: which monitors are down. Uptime Kuma not answering changes nothing, so the gap shows as one. */
export function startOutageNotes() {
  every('outage notes', 60_000, 20_000, async () => {
    const u = await readUptime()
    if (u.state === 'ok' && u.monitors.length) writeJson(FILE, note(readNotes(), u.monitors, Date.now()))
  })
}

async function address(m: UptimeMonitor): Promise<string | null> {
  if (!m.hostname) return null
  if (isIP(m.hostname)) return m.hostname
  return lookup(m.hostname, 4).then((r) => r.address, () => null)
}

/**
 * Each monitor, and the servers it speaks for: those whose nginx serves the name, or else the one that has its address.
 * A name behind Cloudflare or a load balancer leads to neither, and is listed as not matched.
 */
export async function sites(byName: (host: string) => string[], byAddress: (ip: string) => string | undefined): Promise<{ site: Site; servers: string[] }[]> {
  const u = await readUptime()
  if (u.state !== 'ok') throw new Error(u.state === 'error' ? u.message : 'Uptime Kuma is not connected.')
  const notes = readNotes()
  return Promise.all(u.monitors.map(async (m) => {
    let servers = m.hostname ? byName(m.hostname) : []
    if (!servers.length) { const ip = await address(m), s = ip && byAddress(ip); servers = s ? [s] : [] }
    return {
      servers,
      site: { id: m.id, name: m.name, target: m.target, up: m.status === 'down' ? false : m.status === null ? null : true, upDay: m.upDay, responseMs: m.responseMs, certDays: m.certDays, outages: notes.outages[m.id] ?? [] },
    }
  }))
}
