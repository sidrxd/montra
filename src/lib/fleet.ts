import 'server-only'
import { cache } from 'react'
import { io } from 'next/cache'
import { getInventory, SourceError } from './teleport'
import { getAlertRules, query } from './grafana'
import { configuredSources } from './config'
import { requireUser } from './auth/dal'
import { getUptime, type Uptime } from './uptime-kuma'
import type { AlertRule, Container, FleetSummary, Host, ServiceUrl } from './types'
import hostMap from '@/data/host-map.json'

/**
 * Teleport node name -> OS hostname, which is what the metrics instance label
 * uses. The two often differ. Fill src/data/host-map.json, again after
 * adding or renaming servers.
 */
const OS_NAME: Record<string, string> = hostMap.map

/** Every name a host might report metrics under, best first. */
export function candidateNames(h: Host): string[] {
  return [OS_NAME[h.teleportName], OS_NAME[h.hostname], h.hostname, h.teleportName, h.id]
    .filter((v, i, a): v is string => Boolean(v) && a.indexOf(v) === i)
}

export interface FleetData {
  hosts: Host[]
  alerts: AlertRule[]
  urls: ServiceUrl[]
  containers: Container[]
  /** Uptime Kuma, the outside watcher. Its own state, because "not connected"
   *  is not an error and must not be drawn as "all up". */
  uptime: Uptime
  summary: FleetSummary
  errors: string[]
  /** Which sources are connected, read once per request. */
  sources: Awaited<ReturnType<typeof configuredSources>>
}

/** Metrics label `instance` does not always equal the Teleport name - AWS boxes
 *  report as ip-172-31-*, some hosts report a different hostname entirely. Match
 *  on hostname first, then the Teleport label, then the node name. */
function indexHosts(hosts: Host[]) {
  const by = new Map<string, Host>()
  for (const h of hosts) {
    for (const k of candidateNames(h)) {
      if (k && !by.has(k)) by.set(k, h)
    }
  }
  return by
}

async function safe<T>(label: string, fn: () => Promise<T>, errors: string[]): Promise<T | null> {
  try {
    return await fn()
  } catch (e) {
    errors.push(e instanceof SourceError ? `${e.source}: ${e.message}` : `${label}: ${String(e)}`)
    return null
  }
}

/** One read per request, however many parts of the page ask for it. */
export const getFleet = cache(readFleet)

async function readFleet(): Promise<FleetData> {
  // A live read stamped with the time it happened: tell Next this is request-time
  // work, so it stops prerendering here instead of baking a timestamp into the page.
  await io()
  // Close to the data: nothing is read for a visitor who is not signed in.
  await requireUser()
  const errors: string[] = []
  let unmatchedInstances: string[] = []
  const sources = await configuredSources()
  // Independent of everything below, so it runs alongside it.
  const uptimeRead = getUptime()

  const hosts = (await safe('teleport', getInventory, errors)) ?? []
  const alerts = sources.grafana ? ((await safe('grafana', getAlertRules, errors)) ?? []) : []

  let urls: ServiceUrl[] = []
  let containers: Container[] = []

  if (sources.metrics && hosts.length) {
    const byKey = indexHosts(hosts)

    // Identity is the hard part here, not availability.
    //
    // node_uname_info is one series per real host (73 of them), unlike up==1 which
    // also carries blackbox probe targets whose 'instance' is a probed URL. Even
    // so, the instance label is the OS hostname, and Teleport's hostname differs
    // on many nodes - celery-1 reports as ip-10-0-1-23, vps-1 as
    // tracking. A failed match therefore means 'cannot tell', NOT 'silent'.
    const uname = await safe('metrics', () => query('node_uname_info'), errors)
    if (uname) {
      const instances = new Set(uname.map((r) => r.metric.instance).filter(Boolean))
      const claimed = new Set<string>()
      for (const h of hosts) {
        const key = candidateNames(h).find((k) => instances.has(k))
        if (key) {
          h.reporting = true
          claimed.add(key)
        } else {
          h.reporting = null
          h.reportingNote = 'No metrics instance matches this Teleport name — its OS hostname is probably different, so this is unresolved, not silent'
        }
      }
      unmatchedInstances = [...instances].filter((i) => !claimed.has(i))
    }

    const failed = await safe('metrics', () => query('count by (instance) (systemd_unit_state{state="failed"} == 1)'), errors)
    for (const r of failed ?? []) {
      const h = byKey.get(r.metric.instance)
      if (h) h.metrics = { ...h.metrics, failedUnits: r.value }
    }

    const cont = await safe('metrics', () => query('container_last_seen{name!=""}'), errors)
    if (cont) {
      containers = cont
        .map((r) => ({
          name: r.metric.name,
          image: r.metric.image ?? '',
          host: r.metric.instance ?? '',
          // An instance that is an address rather than a hostname means the
          // scrape job never set `instance`, so several hosts share one label.
          hostUnidentified: /^(\d{1,3}\.){3}\d{1,3}(:\d+)?$/.test(r.metric.instance ?? ''),
        }))
        .filter((c) => c.name)
        .sort((a, b) => a.name.localeCompare(b.name))
      const perHost = new Map<string, number>()
      for (const c of containers) perHost.set(c.host, (perHost.get(c.host) ?? 0) + 1)
      for (const [inst, n] of perHost) {
        const h = byKey.get(inst)
        if (h) h.metrics = { ...h.metrics, containers: n }
      }
    }

    const vhosts = await safe('metrics', () => query('nginx_vhost'), errors)
    if (vhosts) {
      urls = vhosts
        .map((r) => ({ host: r.metric.instance, serverName: r.metric.server_name, https: null, httpVersion: null, statusCode: null }))
        .filter((u) => u.serverName)
        .sort((a, b) => a.serverName.localeCompare(b.serverName))
      for (const u of urls) {
        const h = byKey.get(u.host)
        if (h) h.metrics = { ...h.metrics, vhosts: [...(h.metrics?.vhosts ?? []), u.serverName] }
      }
    }
  }

  const uptime = await uptimeRead
  if (uptime.state === 'error') errors.push(`uptime-kuma: ${uptime.message}`)

  const reportingKnown = hosts.some((h) => h.reporting !== null)
  const summary: FleetSummary = {
    hostsEnrolled: hosts.length,
    hostsReporting: reportingKnown ? hosts.filter((h) => h.reporting === true).length : -1,
    hostsSilent: reportingKnown ? hosts.filter((h) => h.reporting === false).length : -1,
    hostsUnmatched: reportingKnown ? hosts.filter((h) => h.reporting === null).length : -1,
    instancesUnmatched: reportingKnown ? unmatchedInstances.length : -1,
    alertsFiring: alerts.filter((a) => a.state === 'firing').length,
    alertsPaused: alerts.filter((a) => a.state === 'paused').length,
    vhostCount: urls.length,
    stale: errors.length > 0,
    generatedAt: new Date().toISOString(),
    sourceErrors: errors,
  }

  const data = { hosts, alerts, urls, containers, uptime, summary, errors, sources }
  last = { figures: navCounts(data), at: Date.now() }
  return data
}

/** The newest figures any request read. Counts only, the same for everyone who can sign in. */
let last: { figures: Record<string, number | null>; at: number } | null = null
const FIGURES_FOR = 30 * 60_000

/**
 * The sidebar's figures for a page that does not read the fleet itself. The last
 * ones are good enough for a count and cost nothing, so saving a setting never
 * waits for Teleport; after half an hour they are read again.
 */
export async function sidebarFigures() {
  await io()
  if (!last || Date.now() - last.at > FIGURES_FOR) await getFleet()
  return last
}

/** The sidebar's figures. A section whose source is not connected gets null,
 *  which the sidebar shows as no figure at all, never as 0. */
export function navCounts(d: FleetData): Record<string, number | null> {
  const s = d.sources
  return {
    '/hosts': d.summary.hostsEnrolled || null, // none at all means Teleport did not answer
    '/alerts': s.grafana ? d.alerts.length : null,
    '/uptime': d.uptime.state === 'ok' ? d.uptime.monitors.length : null,
    '/urls': s.metrics ? d.summary.vhostCount : null,
    '/containers': s.metrics ? d.containers.length : null,
    '/clusters': null,
  }
}
