import 'server-only'
import { query, queryRange } from './grafana'
import { SourceError } from './teleport'
import { requireUser } from './auth/dal'
import {
  DEFAULT_RANGE, isRangeKey, lookback, pointCount, toGrid, trim, windowFor, windowForZoom,
  type ByDevice, type ContainerUse, type FsNow, type HostHistory, type RangeKey, type Vals, type Window,
} from './history/model'

/**
 * Network interfaces that carry the host's own traffic. Container bridges and veth pairs repeat
 * the same bytes a second time, and lo never leaves the machine, so they are left out, and so are
 * VLAN sub-interfaces (eth0.100), whose bytes the parent already counts. A bond is counted instead
 * of the cards under it (see `ownTraffic`).
 */
const NIC = '(eth|ens|enp|eno|enx|em|bond|wlan|wlp|p[0-9]).*'
const NOT_VLAN = '.*[.].*'
/** Whole disks only: a partition, an LVM volume or a RAID device would count the same bytes twice. */
const DISK = '(sd[a-z]+|vd[a-z]+|xvd[a-z]+|hd[a-z]+|nvme[0-9]+n[0-9]+|mmcblk[0-9]+)'
/** Filesystems that hold data. tmpfs, overlay and network mounts (an S3 bucket reports no real size) are not disk space. */
const REAL_FS = 'ext2|ext3|ext4|xfs|btrfs|zfs|vfat|f2fs|ntfs|exfat'

/** Instance labels are hostnames, addresses and host:port. Anything else never reaches a query. */
const INSTANCE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,252}$/

/** At most this many queries at once, so one page cannot crowd the shared Grafana. */
const PARALLEL = 6

/**
 * Whether an instance label is safe to put in a query and actually reports host metrics.
 * The history API takes the label from the browser, so it is checked against the store itself.
 * "down" means the store could not be asked, which is not the same as "no such host".
 */
export async function knownInstance(instance: string): Promise<'yes' | 'no' | 'down'> {
  if (!INSTANCE.test(instance)) return 'no'
  try {
    return (await query(`count(node_uname_info{instance="${instance}"})`)).length > 0 ? 'yes' : 'no'
  } catch {
    return 'down'
  }
}

/**
 * When a host has a bond, its member cards carry the same bytes again: keep the bond alone.
 * (A separate card beside the bond is then left out; bonded hosts here put everything on the bond.)
 */
function ownTraffic(by: ByDevice): ByDevice {
  const bonds = Object.keys(by).filter((d) => d.startsWith('bond'))
  return bonds.length ? Object.fromEntries(bonds.map((d) => [d, by[d]])) : by
}

/**
 * The window an address bar asks for: a preset (?range=7d), or a zoomed stretch (?from=&to=,
 * unix seconds) that falls back to the preset when it makes no sense.
 */
export async function windowFromSearch(search: { range?: string | null; from?: string | null; to?: string | null }):
  Promise<{ w: Window; range: RangeKey; zoom: { from: number; to: number } | null } | null> {
  // The session first: reading the clock is request-time work.
  await requireUser()
  const now = Math.floor(Date.now() / 1000)
  const range = isRangeKey(search.range) ? search.range : DEFAULT_RANGE
  if (search.from && search.to) {
    const from = Number(search.from), to = Number(search.to)
    const w = windowForZoom(from, to, now)
    return w ? { w, range, zoom: { from, to } } : null
  }
  return { w: windowFor(range, now), range, zoom: null }
}

async function pool<T>(tasks: Array<() => Promise<T>>): Promise<T[]> {
  const out: T[] = new Array(tasks.length)
  let next = 0
  const run = async () => {
    while (next < tasks.length) {
      const k = next++
      out[k] = await tasks[k]()
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALLEL, tasks.length) }, run))
  return out
}

/**
 * One host's history over a window, read through Grafana in one go.
 *
 * Each figure is the average over its step, which at 60 s is a single reading. Over longer steps
 * an average hides a spike, so CPU, memory and load also carry the highest reading inside each
 * step, and the charts draw it as a haze above the line. A query that fails leaves its series
 * empty and says so in `errors`; it never turns into zeroes.
 */
export async function getHostHistory(instance: string, w: Window): Promise<HostHistory> {
  await requireUser()
  if (!INSTANCE.test(instance)) throw new SourceError('metrics', 'That is not a metrics instance name.')

  const I = `instance="${instance}"`
  const W = `${lookback(w.step)}s`
  const R = `${w.end - w.start}s`
  const n = pointCount(w)
  const errors = new Set<string>()
  const coarse = w.step > 120
  // One short line per kind of failure. Grafana's own message carries the datasource path and the
  // whole query, which help nobody reading the page; the server log keeps them.
  const note = (e: unknown) => {
    console.warn('[history]', instance, e instanceof Error ? e.message : e)
    if (!(e instanceof SourceError)) { errors.add('A query to the metrics store failed.'); return }
    const status = /returned (\d{3})/.exec(e.message)?.[1]
    errors.add(status ? `Grafana answered ${status} to a query.` : `${e.message}`)
  }

  const range = (promql: string) => async () => {
    try { return await queryRange(promql, w.start, w.end, w.step) } catch (e) { note(e); return [] }
  }
  // Over the window (container averages): evaluated at its end. Now (memory, disks, cores): at
  // this moment, so a zoom into last week never passes last week's figures off as current.
  const instant = (promql: string) => async () => {
    try { return await query(promql, w.end) } catch (e) { note(e); return [] }
  }
  const current = (promql: string) => async () => {
    try { return await query(promql) } catch (e) { note(e); return [] }
  }
  type Rows = Array<{ metric: Record<string, string>; values?: Array<[number, number]>; value?: number }>
  const one = (rows: Rows): Vals => (rows[0]?.values ? toGrid(rows[0].values, w) : new Array(n).fill(null))
  const by = (rows: Rows, label: string): ByDevice => {
    const out: ByDevice = {}
    for (const r of rows) if (r.values && r.metric[label]) out[r.metric[label]] = toGrid(r.values, w)
    return out
  }
  const scalarOf = (rows: Rows): number | null => (rows[0]?.value != null && Number.isFinite(rows[0].value) ? rows[0].value : null)

  const tasks = [
    range(`100 * avg by (mode) (rate(node_cpu_seconds_total{${I}}[${W}]))`),
    coarse
      ? range(`max_over_time((100 * (1 - avg(rate(node_cpu_seconds_total{${I},mode="idle"}[2m]))))[${W}:1m])`)
      : async () => [],
    range(`100 * (1 - avg_over_time(node_memory_MemAvailable_bytes{${I}}[${W}]) / avg_over_time(node_memory_MemTotal_bytes{${I}}[${W}]))`),
    coarse
      ? range(`100 * (1 - min_over_time(node_memory_MemAvailable_bytes{${I}}[${W}]) / max_over_time(node_memory_MemTotal_bytes{${I}}[${W}]))`)
      : async () => [],
    range(`avg_over_time(node_memory_SwapTotal_bytes{${I}}[${W}]) - avg_over_time(node_memory_SwapFree_bytes{${I}}[${W}])`),
    range(`avg_over_time(node_load1{${I}}[${W}])`),
    coarse ? range(`max_over_time(node_load1{${I}}[${W}])`) : async () => [],
    range(`avg_over_time(node_load15{${I}}[${W}])`),
    range(`sum by (device) (rate(node_network_receive_bytes_total{${I},device=~"${NIC}",device!~"${NOT_VLAN}"}[${W}]))`),
    range(`sum by (device) (rate(node_network_transmit_bytes_total{${I},device=~"${NIC}",device!~"${NOT_VLAN}"}[${W}]))`),
    range(`sum by (device) (rate(node_disk_read_bytes_total{${I},device=~"${DISK}"}[${W}]))`),
    range(`sum by (device) (rate(node_disk_written_bytes_total{${I},device=~"${DISK}"}[${W}]))`),
    range(`100 * sum by (device) (rate(node_disk_io_time_seconds_total{${I},device=~"${DISK}"}[${W}]))`),
    range(`max(avg_over_time(node_filesystem_size_bytes{${I},mountpoint="/"}[${W}]) - avg_over_time(node_filesystem_avail_bytes{${I},mountpoint="/"}[${W}]))`),
    range(`100 * rate(node_pressure_cpu_waiting_seconds_total{${I}}[${W}])`),
    range(`100 * rate(node_pressure_memory_waiting_seconds_total{${I}}[${W}])`),
    range(`100 * rate(node_pressure_io_waiting_seconds_total{${I}}[${W}])`),
    range(`avg_over_time(node_netstat_Tcp_CurrEstab{${I}}[${W}])`),
    range(`avg_over_time(node_procs_running{${I}}[${W}])`),
    current(`count(count by (cpu) (node_cpu_seconds_total{${I}}))`),
    current(`{${I},__name__=~"node_memory_(MemTotal|MemAvailable|MemFree|SwapTotal|SwapFree)_bytes"}`),
    current(`{${I},__name__=~"node_filesystem_(size|avail)_bytes",fstype=~"${REAL_FS}"}`),
    instant(`sum by (name) (rate(container_cpu_usage_seconds_total{${I},name!=""}[${R}]))`),
    instant(`sum by (name) (avg_over_time(container_memory_working_set_bytes{${I},name!=""}[${R}]))`),
    current(`max by (name, image) (container_memory_working_set_bytes{${I},name!=""})`),
    // The image of a container that has stopped since: its last series inside the window.
    instant(`max by (name, image) (last_over_time(container_memory_working_set_bytes{${I},name!=""}[${R}]))`),
  ] as Array<() => Promise<Rows>>

  const [
    cpuModes, cpuBusyMax, memUsed, memUsedMax, swapUsed, load1, load1Max, load15,
    netRx, netTx, diskRead, diskWrite, diskBusy, rootUsed, psiCpu, psiMemory, psiIo, tcp, procs,
    cores, mem, fs, ctrCpu, ctrMem, ctrNow, ctrSeen,
  ] = await pool(tasks)

  const memBy = Object.fromEntries(mem.map((r) => [r.metric.__name__, r.value ?? NaN]))
  const memNum = (k: string) => (Number.isFinite(memBy[`node_memory_${k}_bytes`]) ? memBy[`node_memory_${k}_bytes`] : null)
  const total = memNum('MemTotal'), available = memNum('MemAvailable'), free = memNum('MemFree')

  const fsKey = (m: Record<string, string>) => `${m.mountpoint}\u0000${m.device}`
  const fsMap = new Map<string, FsNow>()
  for (const r of fs) {
    const k = fsKey(r.metric)
    const f = fsMap.get(k) ?? { mount: r.metric.mountpoint, fstype: r.metric.fstype, device: r.metric.device, size: NaN, avail: NaN }
    if (r.metric.__name__ === 'node_filesystem_size_bytes') f.size = r.value ?? NaN
    else f.avail = r.value ?? NaN
    fsMap.set(k, f)
  }
  // A filesystem mounted twice (a bind mount) is one disk: keep the shortest mount point.
  const byDevice = new Map<string, FsNow>()
  for (const f of fsMap.values()) {
    if (!(f.size > 0) || !Number.isFinite(f.avail)) continue
    const seen = byDevice.get(f.device)
    if (!seen || f.mount.length < seen.mount.length) byDevice.set(f.device, f)
  }
  const filesystems = [...byDevice.values()].sort((a, b) => (a.mount === '/' ? -1 : b.mount === '/' ? 1 : a.mount.localeCompare(b.mount)))
  const root = filesystems.find((f) => f.mount === '/')

  const names = new Set([...ctrCpu, ...ctrMem, ...ctrNow].map((r) => r.metric.name).filter(Boolean))
  const pick = (rows: Rows, name: string) => {
    const v = rows.find((r) => r.metric.name === name)?.value
    return v != null && Number.isFinite(v) ? trim(v) : null
  }
  const containers: ContainerUse[] = [...names].map((name) => ({
    name,
    image: (ctrNow.find((r) => r.metric.name === name) ?? ctrSeen.find((r) => r.metric.name === name))?.metric.image ?? '',
    cpu: pick(ctrCpu, name),
    mem: pick(ctrMem, name),
    memNow: pick(ctrNow, name),
  })).sort((a, b) => (b.mem ?? -1) - (a.mem ?? -1))

  const modes: Record<string, Vals> = {}
  for (const r of cpuModes) if (r.values && r.metric.mode) modes[r.metric.mode] = toGrid(r.values, w)

  return {
    instance,
    window: w,
    readAt: Date.now(),
    cores: scalarOf(cores),
    memTotal: total,
    cpuModes: modes,
    cpuBusyMax: coarse ? one(cpuBusyMax) : null,
    memUsed: one(memUsed),
    memUsedMax: coarse ? one(memUsedMax) : null,
    swapUsed: one(swapUsed),
    load1: one(load1),
    load1Max: coarse ? one(load1Max) : null,
    load15: one(load15),
    netRx: ownTraffic(by(netRx, 'device')),
    netTx: ownTraffic(by(netTx, 'device')),
    diskRead: by(diskRead, 'device'),
    diskWrite: by(diskWrite, 'device'),
    diskBusy: by(diskBusy, 'device'),
    rootUsed: one(rootUsed),
    rootSize: root?.size ?? null,
    psiCpu: one(psiCpu),
    psiMemory: one(psiMemory),
    psiIo: one(psiIo),
    tcp: one(tcp),
    procs: one(procs),
    memNow: total != null && available != null && free != null
      ? { total, available, free, swapTotal: memNum('SwapTotal'), swapFree: memNum('SwapFree') }
      : null,
    filesystems,
    containers,
    errors: [...errors],
  }
}
