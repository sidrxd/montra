import 'server-only'
import { candidateNames } from '../fleet'
import { readForReport, wazuhConfigured } from '../security/wazuh'
import { readInventory } from '../teleport'
import type { Host } from '../types'
import { compare } from './diff'
import { everywhere } from './everywhere'
import { checksFor } from './from-checks'
import { errorLines, fleetAlerts, fleetErrors, fleetMetrics } from './from-grafana'
import { sites as readSites } from './from-kuma'
import { judge, manyErrors, type Input } from './rules'
import { readDay, readIndex, readSettings } from './store'
import type { DayReport } from './types'

const say = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0].slice(0, 300)
type Got<T> = { ok: T } | { failed: string }
const got = <T>(p: Promise<T>): Promise<Got<T>> => p.then((ok) => ({ ok }), (e) => ({ failed: say(e) }))

/** Reads the three sources and MONTRA's own checks once for all servers, then judges each. Changes nothing anywhere. */
export async function buildDay(day: string, how: DayReport['how']): Promise<{ report: DayReport; incomplete: boolean }> {
  const now = Date.now(), problems: string[] = []
  const index = readIndex().filter((d) => d.day < day)
  const previous = index.length ? readDay(index[0].day) : null

  const [inventory, metrics, alerts, logs, wazuh] = await Promise.all([
    got(readInventory()), got(fleetMetrics()), got(fleetAlerts(now)), got(fleetErrors(now)),
    wazuhConfigured() ? readForReport(now - 86_400_000) : null,
  ])
  let hosts: Pick<Host, 'hostname' | 'product' | 'teleportName' | 'id' | 'addr'>[]
  if ('ok' in inventory && inventory.ok.length) hosts = inventory.ok
  else if (previous) {
    hosts = previous.servers.map((s) => ({ hostname: s.server, product: s.product, teleportName: s.server, id: '', addr: null }))
    problems.push(`Teleport could not be read, so this uses the server list of ${previous.day}.`)
  } else throw new Error(`Teleport could not be read, so there is no list of servers. ${'failed' in inventory ? inventory.failed : ''}`)
  const skip = new Set(readSettings().skip)
  hosts = [...new Map(hosts.map((h) => [h.hostname, h])).values()].filter((h) => !skip.has(h.hostname)).sort((a, b) => a.hostname.localeCompare(b.hostname))

  if ('failed' in metrics) problems.push(`Metrics could not be read. ${metrics.failed}`)
  if ('failed' in alerts) problems.push(`Alerts could not be read. ${alerts.failed}`)
  else if (alerts.ok.more) problems.push('Grafana holds more alert changes for this day than were read, so some that fired and ended may be missing.')
  if ('failed' in logs) problems.push(`Logs could not be read. ${logs.failed}`)
  if (!wazuh) problems.push('Wazuh is not connected to MONTRA here.')
  else {
    if (!wazuh.agents || !wazuh.serious) problems.push('Wazuh could not be read.')
    if (wazuh.more) problems.push('Wazuh holds more serious warnings for this day than were read.')
  }

  const wide = everywhere(wazuh?.serious ?? [])
  const checks = checksFor(now)
  const names = new Map(hosts.map((h) => [h.hostname, candidateNames(h as Host)]))
  const owner = new Map<string, string>(), byIp = new Map<string, string>()
  for (const h of hosts) {
    for (const n of names.get(h.hostname)!) if (!owner.has(n)) owner.set(n, h.hostname)
    for (const ip of [...(checks.scan(h.hostname)?.ips ?? []), h.addr?.replace(/:\d+$/, '')]) if (ip) byIp.set(ip, h.hostname)
  }
  const served = 'ok' in metrics ? metrics.ok.sites : new Map<string, string[]>()
  const kuma = await got(readSites((name) => [...new Set((served.get(name) ?? []).flatMap((i) => owner.get(i) ?? []))], (ip) => byIp.get(ip)))
  if ('failed' in kuma) problems.push(`Uptime Kuma could not be read. ${kuma.failed}`)

  let looked = 0
  const servers: DayReport['servers'] = []
  for (const h of hosts) {
    const own = names.get(h.hostname)!, scan = checks.scan(h.hostname)
    const usualErrors = index.slice(0, 7).flatMap((d) => d.errors[h.hostname] ?? [])
    let m: Input['metrics'] = null, lines: string[] = []
    if ('failed' in metrics) m = metrics
    else {
      const at = own.find((n) => metrics.ok.now.has(n))
      if (at) {
        const part = metrics.ok.of(at)
        const log = 'ok' in logs ? own.find((n) => logs.ok.sends.has(n)) : undefined
        if (log && 'ok' in logs) {
          part.figures.errors = logs.ok.errors.get(log) ?? 0
          if (manyErrors(part.figures.errors, usualErrors) && looked++ < 10) lines = await errorLines(log, now).catch(() => [])
        }
        m = { ok: part }
      } else if (own.some((n) => metrics.ok.week.has(n))) m = 'silent'
    }
    const serious = wazuh?.serious?.filter((e) => e.server === h.hostname)
    const agent = wazuh?.agents?.find((a) => a.name === h.hostname) ?? null
    const r = judge({
      server: h.hostname, product: h.product, now, metrics: m, usualErrors, errorLines: lines,
      alerts: 'failed' in alerts ? alerts : [...new Map(own.flatMap((n) => alerts.ok.by.get(n) ?? []).map((a) => [a.name, a])).values()],
      ...('failed' in logs ? { logsFailed: logs.failed } : {}),
      // Its list of agents is enough to know that a server has none.
      wazuh: !wazuh ? { off: true } : !wazuh.agents || (agent && !serious) ? { failed: 'Wazuh could not be read' } : { agent, serious: (serious ?? []).filter((e) => !wide.is(e)), shared: (serious ?? []).filter(wide.is) },
      sites: 'failed' in kuma ? kuma : kuma.ok.filter((k) => k.servers.includes(h.hostname)).map((k) => k.site),
      checks: checks.of(h.hostname), investigation: scan?.intrusion?.state === 'found', maybeCustomer: scan?.maybeCustomer,
    })
    servers.push(compare(r, previous?.servers.find((s) => s.server === h.hostname), day))
  }
  return {
    incomplete: 'failed' in inventory || 'failed' in metrics || 'failed' in alerts || 'failed' in kuma,
    report: { version: 1, day, at: now, ms: Date.now() - now, how, ...(previous ? { previous: previous.day } : {}), problems, everywhere: wide.all, servers, unmatched: 'ok' in kuma ? kuma.ok.filter((k) => !k.servers.length).map((k) => k.site) : [] },
  }
}
