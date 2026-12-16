import 'server-only'
import { query } from './grafana'
import { SourceError } from './teleport'
import { requireUser } from './auth/dal'

export interface FailingUnit {
  name: string
  hosts: string[]
  /** Units systemd leaves failed on cloud VMs that mean nothing operationally. */
  benign: boolean
}

export interface FullFilesystem {
  host: string
  mountpoint: string
  pct: number
}

export interface Problems {
  units: FailingUnit[]
  filesystems: FullFilesystem[]
  hostsWithFailures: number | null
  errors: string[]
}

/**
 * Units that are failed on cloud VMs by design, not by fault.
 *
 * Taken from the exclusions this estate already agreed in CHECKLIST.md rather
 * than invented here: firmware refresh and IPMI have no hardware to talk to on a
 * droplet, and snapd's apparmor unit fails harmlessly on several images. Marking
 * them keeps them visible — hiding a known-benign failure is how a real one
 * later gets mistaken for it — but sorts them below everything else.
 */
const BENIGN = new Set([
  'fwupd-refresh.service',
  'openipmi.service',
  'snapd.apparmor.service',
  'systemd-networkd-wait-online.service',
])

/** Percentage at which a filesystem is worth showing. */
export const DISK_WARN = 80

export async function getProblems(): Promise<Problems> {
  // Close to the data: nothing is read for a visitor who is not signed in.
  await requireUser()
  const errors: string[] = []
  const out: Problems = { units: [], filesystems: [], hostsWithFailures: null, errors }

  try {
    const failed = await query('systemd_unit_state{state="failed"} == 1')
    const byName = new Map<string, Set<string>>()
    for (const r of failed) {
      const n = r.metric.name
      if (!n) continue
      const s = byName.get(n) ?? new Set<string>()
      s.add(r.metric.instance ?? 'unknown')
      byName.set(n, s)
    }
    out.units = [...byName.entries()]
      .map(([name, hosts]) => ({ name, hosts: [...hosts].sort(), benign: BENIGN.has(name) }))
      .sort((a, b) =>
        Number(a.benign) - Number(b.benign) ||
        b.hosts.length - a.hosts.length ||
        a.name.localeCompare(b.name))
    out.hostsWithFailures = new Set(failed.map((r) => r.metric.instance).filter(Boolean)).size
  } catch (e) {
    errors.push(e instanceof SourceError ? `${e.source}: ${e.message}` : String(e))
  }

  try {
    const fs = await query(
      `100 - (node_filesystem_avail_bytes{fstype!~"tmpfs|overlay|squashfs"} / node_filesystem_size_bytes * 100) >= ${DISK_WARN}`,
    )
    out.filesystems = fs
      .map((r) => ({
        host: r.metric.instance ?? '?',
        mountpoint: r.metric.mountpoint ?? '?',
        pct: r.value,
      }))
      .sort((a, b) => b.pct - a.pct)
  } catch (e) {
    errors.push(e instanceof SourceError ? `${e.source}: ${e.message}` : String(e))
  }

  return out
}
