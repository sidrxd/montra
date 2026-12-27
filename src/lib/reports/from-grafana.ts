import 'server-only'
import { aRead } from '../alerting/http'
import { listInstances } from '../alerting/am'
import { logsQuery } from '../analysis/logs'
import { query, queryRange } from '../grafana'
import { alertsByName, type AlertOn, type Annotation } from './alerts'
import { pace } from './disk'
import type { MetricsPart } from './rules'
import type { Disk, Figure } from './types'

/**
 * Everything Grafana knows about every server, asked once for all of them: about 20 questions in all, not 20 per server.
 * Keyed by the name each server reports under; collect.ts finds the server.
 */

type Rows = Awaited<ReturnType<typeof query>>
const DAY = 86_400_000
/** Filesystems that hold data: the same list the host page uses. */
const FS = 'fstype=~"ext2|ext3|ext4|xfs|btrfs|zfs|vfat|f2fs|ntfs|exfat"'
const BUSY = '100 * (1 - avg by (instance) (rate(node_cpu_seconds_total{mode="idle"}[5m])))'
const MEM = '100 * (1 - max by (instance) (node_memory_MemAvailable_bytes) / max by (instance) (node_memory_MemTotal_bytes))'
const LOAD = 'max by (instance) (node_load1)'

const num = (rows: Rows) => new Map(rows.filter((r) => Number.isFinite(r.value)).map((r) => [r.metric.instance, r.value]))

/** Now, the last day's average and highest, and the week's average. */
async function figure(expr: string): Promise<(instance: string) => Figure> {
  const [now, day, peak, week] = await Promise.all([query(expr), query(`avg_over_time((${expr})[24h:5m])`), query(`max_over_time((${expr})[24h:5m])`), query(`avg_over_time((${expr})[7d:30m])`)].map(async (p) => num(await p)))
  return (i) => ({ now: now.get(i) ?? null, day: day.get(i) ?? null, peak: peak.get(i) ?? null, week: week.get(i) ?? null })
}

const diskKey = (m: Record<string, string>) => `${m.instance}\0${m.device}\0${m.mountpoint}`

async function disks(): Promise<Map<string, Disk[]>> {
  const end = Math.floor(Date.now() / 1000)
  const [size, avail, week] = await Promise.all([
    query(`node_filesystem_size_bytes{${FS}}`), query(`node_filesystem_avail_bytes{${FS}}`),
    queryRange(`node_filesystem_avail_bytes{${FS}}`, end - 7 * 86_400, end, 3600),
  ])
  const a = new Map(avail.map((x) => [diskKey(x.metric), x.value])), w = new Map(week.map((x) => [diskKey(x.metric), x.values]))
  const out = new Map<string, Map<string, Disk>>()
  for (const r of size) {
    const k = diskKey(r.metric), free = a.get(k)
    if (!(r.value > 0) || free === undefined) continue
    const p = pace(w.get(k) ?? [], r.value)
    const d: Disk = { mount: r.metric.mountpoint, size: r.value, usedPct: 100 * (1 - free / r.value), perDay: p?.perDay ?? null, daysLeft: p ? free / p.perDay : null, ...(p?.since ? { cleanedAt: p.since } : {}) }
    const own = out.get(r.metric.instance) ?? new Map<string, Disk>()
    out.set(r.metric.instance, own)
    // Mounted twice is still one disk: the shortest path names it.
    const same = own.get(r.metric.device)
    if (!same || d.mount.length < same.mount.length) own.set(r.metric.device, d)
  }
  return new Map([...out].map(([i, m]) => [i, [...m.values()].sort((x, y) => y.usedPct - x.usedPct)]))
}

const lists = (rows: Rows) => {
  const m = new Map<string, string[]>()
  for (const r of rows) if (r.metric.name) m.set(r.metric.instance, [...new Set([...(m.get(r.metric.instance) ?? []), r.metric.name])].sort())
  return m
}

export interface FleetMetrics {
  /** Sends metrics now. */
  now: Set<string>
  /** Sent some in the last week. */
  week: Set<string>
  of: (instance: string) => MetricsPart
  /** Website name -> the servers whose nginx serves it. */
  sites: Map<string, string[]>
}

export async function fleetMetrics(): Promise<FleetMetrics> {
  const [now, week, cpu, mem, load, high, failed, gone, boot, cores, vhosts, disk] = await Promise.all([
    query('count by (instance) (node_uname_info)'), query('count by (instance) (count_over_time(node_uname_info[7d]))'),
    figure(BUSY), figure(MEM), figure(LOAD),
    query(`count_over_time((${MEM} > 90)[24h:5m])`),
    query('systemd_unit_state{state="failed"} == 1'),
    query('max by (instance, name) (container_last_seen{name!=""} offset 1d) unless max by (instance, name) (container_last_seen{name!=""})'),
    query('max by (instance) (node_boot_time_seconds)'), query('count by (instance) (count by (instance, cpu) (node_cpu_seconds_total))'),
    query('nginx_vhost'), disks(),
  ])
  // An empty store would read as "every server went silent".
  if (!now.length) throw new Error('The metrics store has no servers in it.')
  const highBy = num(high), failedBy = lists(failed), goneBy = lists(gone), bootBy = num(boot), coresBy = num(cores)
  const sites = new Map<string, string[]>()
  for (const v of vhosts) if (v.metric.server_name) sites.set(v.metric.server_name.toLowerCase(), [...(sites.get(v.metric.server_name.toLowerCase()) ?? []), v.metric.instance])
  return {
    now: new Set(now.map((r) => r.metric.instance)), week: new Set(week.map((r) => r.metric.instance)), sites,
    of: (i) => ({
      figures: { cpu: cpu(i), mem: mem(i), load: load(i), cores: coresBy.get(i) ?? null, disks: disk.get(i) ?? [], bootAt: bootBy.has(i) ? bootBy.get(i)! * 1000 : null, errors: null },
      memoryHighMinutes: (highBy.get(i) ?? 0) * 5, failedUnits: failedBy.get(i) ?? [], goneContainers: goneBy.get(i) ?? [],
    }),
  }
}

const MOST_NOTES = 20_000
export async function fleetAlerts(now: number): Promise<{ by: Map<string, AlertOn[]>; more: boolean }> {
  const [firing, day] = await Promise.all([listInstances(), aRead<Annotation[]>(`/api/annotations?type=alert&limit=${MOST_NOTES}&from=${now - DAY}&to=${now}`)])
  return { by: alertsByName(firing, day), more: day.length >= MOST_NOTES }
}

/* ---------------------------------------------------------------------- logs */

const FILES = '{filename=~"/var/log/(syslog|messages)"}'
/** Whole words, which the store finds without reading every line: 0.3 s for ten minutes, where a pattern took 19 s for an hour. */
const ERRORS = '(error or Error or ERROR or fatal or FATAL or panic or Traceback or critical or CRITICAL)'
/** The name in the head of each line: nothing else says which server it came from (see analysis/logs.ts). */
const HOST = 'extract_regexp "^(?:[A-Z][a-z][a-z] +[0-9]+ [0-9:]+|[0-9-]+T[^ ]+) (?P<h>[^ ]+) "'
const HOUR = 3_600_000
const span = (from: number, to: number) => `_time:[${new Date(from).toISOString()}, ${new Date(to).toISOString()})`

/** Lines that mention an error, by server, over the last day. An hour at a time, one after another, to stay light on the store. */
export async function fleetErrors(now: number): Promise<{ sends: Set<string>; errors: Map<string, number> }> {
  const count = (q: string) => logsQuery(`${q} | stats by (h) count() n`, 1000)
  const errors = new Map<string, number>()
  for (let h = 24; h > 0; h--) {
    const q = `${span(now - h * HOUR, now - (h - 1) * HOUR)} ${FILES} ${ERRORS} | ${HOST}`
    for (const r of await count(q).catch(() => count(q))) if (r.fields.h) errors.set(r.fields.h, (errors.get(r.fields.h) ?? 0) + Number(r.fields.n))
  }
  const sends = new Set((await count(`${span(now - HOUR / 3, now)} ${FILES} | ${HOST}`)).map((r) => r.fields.h).filter(Boolean))
  return { sends: new Set([...sends, ...errors.keys()]), errors }
}

/** A few of the newest such lines of one server. */
export async function errorLines(name: string, now: number): Promise<string[]> {
  if (!/^[A-Za-z0-9._-]+$/.test(name)) return []
  const rows = await logsQuery(`${span(now - 6 * HOUR, now)} ${FILES} "${name}" ${ERRORS} | ${HOST} | filter h:="${name}" | sort by (_time desc) limit 5`, 5)
  return rows.map((r) => r.message.slice(0, 300))
}
