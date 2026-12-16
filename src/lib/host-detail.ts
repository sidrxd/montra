import 'server-only'
import { query, scalar } from './grafana'
import { getInventory, SourceError } from './teleport'
import { requireUser } from './auth/dal'
import type { Container, Host } from './types'
import { candidateNames } from './fleet'

export interface HostDetail {
  /** Null when metrics exist under this name but no Teleport node matches it. */
  host: Host | null
  /** The metrics instance this page is reading, when there is one. */
  instance: string | null
  /** True when a metrics instance was matched. Everything below is null if not. */
  resolved: boolean
  uname?: { sysname?: string; release?: string; machine?: string; nodename?: string }
  vitals: {
    uptimeDays: number | null
    load1: number | null
    cores: number | null
    cpuBusyPct: number | null
    memUsedPct: number | null
    memTotalGb: number | null
    rootDiskPct: number | null
  }
  failedUnits: string[]
  containers: Container[]
  vhosts: string[]
  errors: string[]
}

/**
 * Everything known about one host.
 *
 * Teleport is the source of identity; metrics are looked up by matching the
 * instance label. When no instance matches — true for roughly 28 of 77 nodes,
 * because the OS hostname and the Teleport name differ — the page shows what
 * Teleport knows and says plainly that the rest is unresolved. It does not
 * render zeroes.
 */
export async function getHostDetail(idOrName: string): Promise<HostDetail | null> {
  // Close to the data: nothing is read for a visitor who is not signed in.
  await requireUser()
  const errors: string[] = []
  let hosts: Host[] = []
  try {
    hosts = await getInventory()
  } catch (e) {
    errors.push(e instanceof SourceError ? `${e.source}: ${e.message}` : String(e))
  }

  let host = hosts.find(
    (h) => h.id === idOrName || h.hostname === idOrName || h.teleportName === idOrName ||
           candidateNames(h).includes(idOrName),
  )

  // The Containers and URLs pages group by the METRICS instance (db1, tracking,
  // bm.example.com), and those names frequently match nothing in Teleport —
  // db1's node is registered as reporting-1, and nothing links the
  // two. Following one of those groups into a host page must not dead-end, so a
  // known instance with no Teleport node is a real state, not a 404.
  let instanceOnly: string | null = null
  if (!host) {
    try {
      const uname = await query(`node_uname_info{instance="${idOrName}"}`)
      if (uname.length) {
        const nodename = uname[0].metric.nodename
        host = hosts.find((h) => h.hostname === nodename || h.teleportName === nodename)
        if (!host) instanceOnly = idOrName
      }
    } catch { /* fall through */ }
    if (!host && !instanceOnly) return null
  }

  const empty: HostDetail = {
    host: host ?? null,
    instance: null,
    resolved: false,
    vitals: {
      uptimeDays: null, load1: null, cores: null,
      cpuBusyPct: null, memUsedPct: null, memTotalGb: null, rootDiskPct: null,
    },
    failedUnits: [],
    containers: [],
    vhosts: [],
    errors,
  }

  // Which label, if any, this host's metrics actually use.
  let inst: string | null = instanceOnly
  try {
    const uname = await query('node_uname_info')
    const set = new Set(uname.map((r) => r.metric.instance))
    inst = inst ?? (candidateNames(host!).find((k) => set.has(k)) ?? null)
    if (inst) {
      const row = uname.find((r) => r.metric.instance === inst)
      empty.uname = {
        sysname: row?.metric.sysname, release: row?.metric.release,
        machine: row?.metric.machine, nodename: row?.metric.nodename,
      }
    }
  } catch (e) {
    errors.push(e instanceof SourceError ? `${e.source}: ${e.message}` : String(e))
    return empty
  }

  if (!inst) return empty

  const q = `{instance="${inst}"}`
  const safe = async (p: string) => {
    try { return await scalar(p) } catch { return null }
  }

  const [uptime, load1, cores, cpu, mem, memTotal, disk] = await Promise.all([
    safe(`round((node_time_seconds${q} - node_boot_time_seconds${q}) / 864) / 100`),
    safe(`node_load1${q}`),
    safe(`count(count by (cpu) (node_cpu_seconds_total${q}))`),
    safe(`round(100 - (avg(rate(node_cpu_seconds_total{instance="${inst}",mode="idle"}[5m])) * 100))`),
    safe(`round((1 - node_memory_MemAvailable_bytes${q} / node_memory_MemTotal_bytes${q}) * 100)`),
    safe(`round(node_memory_MemTotal_bytes${q} / 1024 / 1024 / 1024)`),
    safe(`round((1 - node_filesystem_avail_bytes{instance="${inst}",mountpoint="/"} / node_filesystem_size_bytes{instance="${inst}",mountpoint="/"}) * 100)`),
  ])

  let failedUnits: string[] = []
  let containers: Container[] = []
  let vhosts: string[] = []
  try {
    const f = await query(`systemd_unit_state{instance="${inst}",state="failed"} == 1`)
    failedUnits = f.map((r) => r.metric.name).filter(Boolean).sort()
  } catch { /* leave empty; the page says metrics are partial via errors */ }
  try {
    const c = await query(`container_last_seen{instance="${inst}",name!=""}`)
    containers = c.map((r) => ({
      name: r.metric.name, image: r.metric.image ?? '', host: inst!, hostUnidentified: false,
    })).sort((a, b) => a.name.localeCompare(b.name))
  } catch { /* same */ }
  try {
    const v = await query(`nginx_vhost{instance="${inst}"}`)
    vhosts = v.map((r) => r.metric.server_name).filter(Boolean).sort()
  } catch { /* same */ }

  return {
    ...empty,
    instance: inst,
    resolved: true,
    vitals: {
      uptimeDays: uptime, load1, cores, cpuBusyPct: cpu,
      memUsedPct: mem, memTotalGb: memTotal, rootDiskPct: disk,
    },
    failedUnits, containers, vhosts, errors,
  }
}
