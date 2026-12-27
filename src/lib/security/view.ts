import 'server-only'
import { io } from 'next/cache'
import type { Host } from '../types'
import { assess, type ServerScan, type Snapshot, type Verdict } from './assess'
import { getCloud, type Cloud } from './digitalocean'
import { strangers, type DropletView, type GuestRow } from './firewall'
import { securityAccess } from './gate'
import { openPorts, type OpenPort, type OutsideFile } from './outside'
import { programRows, type ProgramRow, type ProgramState } from './programs'
import { openRows } from './open-files'
import { ourAddresses } from './prober'
import { readGuests, readOpenState, readOutside, readPrograms, readSnapshot, readWebState, readWebTest } from './store'
import type { Wazuh } from './warnings'
import { getWazuh } from './wazuh'
import { webRows, type WebRow } from './websites'

export interface ServerRow extends Verdict {
  name: string
  /** In Teleport now. Null when Teleport could not be read. */
  enrolled: boolean | null
  scanned: boolean
  product?: string
}
export interface SecurityView { rows: ServerRow[]; snapshot: Snapshot | null; outside: OutsideFile; ports: OpenPort[]; web: WebRow[]; programs: ProgramRow[]; heard: ProgramState['heard']; cloud: Cloud;
  /** Outside addresses our cloud firewalls let in further than the public. Null when that could not be read. */
  guests: GuestRow[] | null
  wazuh: Wazuh; now: number
}

const dropletFor = (name: string, scan: ServerScan | undefined, droplets: DropletView[]) =>
  droplets.find((d) => d.ips.some((ip) => scan?.ips?.includes(ip))) ?? droplets.find((d) => d.name === name)

/** Every server either in Teleport or in the scans, judged from what is known. */
export async function securityView(hosts: Host[]): Promise<SecurityView> {
  await io()
  if ((await securityAccess()).refused) throw new Error('Not allowed.')
  const snapshot = readSnapshot()
  const outside = readOutside()
  const ports = openPorts(outside)
  const web = [...openRows(readOpenState()), ...webRows(readWebTest(), readWebState())]
  const [cloud, wazuh] = await Promise.all([getCloud(), getWazuh()])
  const ours = cloud.state === 'ok' ? await ourAddresses() : null
  const now = Date.now()
  const watch = readPrograms(), programs = programRows(watch, now)
  const byHost = new Map(hosts.map((h) => [h.hostname, h]))
  const names = [...new Set([...byHost.keys(), ...Object.keys(snapshot?.servers ?? {}), ...(wazuh.agents ?? []).map((a) => a.name)])].sort()
  const rows = names.map((name): ServerRow => {
    const scan = snapshot?.servers[name]
    const h = byHost.get(name)
    const tested = Object.values(outside.results).some((r) => r.name === name)
    const d = cloud.state === 'ok' ? dropletFor(name, scan, cloud.droplets) : undefined
    return {
      name, enrolled: hosts.length ? Boolean(h) : null, scanned: Boolean(scan?.flaws), product: h?.product,
      ...assess({ scan, web: web.filter((w) => w.server === name), programs: programs.filter((p) => p.server === name), open: tested ? ports.filter((p) => p.name === name) : null, cloudFirewalls: d ? d.firewalls : null, reporting: h?.reporting ?? null,
        agent: wazuh.agents?.find((a) => a.name === name) ?? null, wazuhRead: !wazuh.configured || wazuh.agents !== null, serious: wazuh.serious?.filter((e) => e.server === name && now - e.at < 86_400_000).length }),
    }
  })
  return { rows, snapshot, outside, ports, web, programs, heard: watch.heard, cloud, guests: cloud.state === 'ok' && ours ? strangers(cloud.guests, ours, readGuests()) : null, wazuh, now }
}
