'use client'

import type { ReactNode } from 'react'
import { RackList, type Column } from './rack-list'

export interface DropletRow { id: number; name: string; ip: string; region: string; on: boolean; firewalls: string[]; open: string; risky: string[]; teleport: 'yes' | 'no' | 'cluster' | null }
const DEFAULTS = { q: '', state: '', teleport: '', sort: 'state', dir: 'asc', page: '1', size: '25' }
const stateOf = (d: DropletRow) => (!d.firewalls.length ? 'none' : d.risky.length ? 'risky' : 'good')
const WORD: Record<string, string> = { none: 'No firewall', risky: 'Lets risky ports through', good: 'Risky ports closed' }
const LED: Record<string, string> = { none: 'alarm', risky: 'alarm', good: 'live' }
const RANK: Record<string, number> = { none: 0, risky: 1, good: 2 }
const idOf = (d: DropletRow) => `${d.name} ${d.id}`
const textOf = (d: DropletRow) => `${d.name} ${d.ip} ${d.firewalls.join(' ')} ${d.risky.join(' ')}`

const Name = ({ d }: { d: DropletRow }) => <><a href={`https://cloud.digitalocean.com/droplets/${d.id}/networking`} target="_blank" rel="noreferrer" className="font-plate text-[15px] font-medium text-text hover:text-locate hover:underline">{d.name}<span className="sr-only"> (opens DigitalOcean in a new tab)</span></a><div className="tnum text-[13px] text-text-faint">{d.ip || 'no public address'}{d.on ? '' : ' (switched off)'}</div></>
const State = ({ d }: { d: DropletRow }) => <span className="flex items-center gap-2"><span className="led" data-on={LED[stateOf(d)]} aria-hidden />{WORD[stateOf(d)]}</span>
/** The cluster's own machines are run by DigitalOcean and never join Teleport. */
const IN = { yes: ['Yes', 'text-text-dim'], no: ['Not found', 'text-warn'], cluster: ['Kubernetes machine', 'text-text-faint'] } as const
const Teleport = ({ d }: { d: DropletRow }) => { const [text, look] = d.teleport ? IN[d.teleport] : ['Not known', 'text-text-faint']; return <span className={look}>{text}</span> }

const COLUMNS: Column<DropletRow>[] = [
  { key: 'name', label: 'Droplet', className: 'pl-4', sort: (a, b) => a.name.localeCompare(b.name), cell: (d) => <Name d={d} /> },
  { key: 'state', label: 'Firewall', sort: (a, b) => RANK[stateOf(a)] - RANK[stateOf(b)] || b.risky.length - a.risky.length, cell: (d) => <><State d={d} /><div className="text-[13px] text-text-faint">{d.firewalls.join(', ')}</div></> },
  { key: 'risky', label: 'Close these', cell: (d) => <span className="block max-w-[40ch] text-text-dim">{d.risky.join(', ') || '—'}</span> },
  { key: 'open', label: 'Open to everyone', cell: (d) => <span className="tnum block max-w-[36ch] text-[13px] text-text-faint">{d.open || 'nothing'}</span> },
  { key: 'teleport', label: 'In Teleport', className: 'pr-4', sort: (a, b) => (b.teleport ?? '').localeCompare(a.teleport ?? ''), cell: (d) => <Teleport d={d} /> },
]

export function DropletList({ rows, ...frame }: { rows: DropletRow[]; title: string; sub: ReactNode; right: ReactNode; above: ReactNode }) {
  return (
    <RackList
      {...frame} rows={rows} columns={COLUMNS} defaults={DEFAULTS} noun="droplets" find="Find a droplet or firewall" id={idOf} text={textOf}
      filters={[
        { key: 'state', label: 'Firewall', options: Object.entries(WORD).map(([value, label]) => ({ value, label, n: rows.filter((r) => stateOf(r) === value).length })), test: (r, v) => stateOf(r) === v },
        { key: 'teleport', label: 'Teleport', options: [{ value: 'no', label: 'Not in Teleport', n: rows.filter((r) => r.teleport === 'no').length }, { value: 'cluster', label: 'Kubernetes machine', n: rows.filter((r) => r.teleport === 'cluster').length }], test: (r, v) => r.teleport === v },
      ]}
      emptyBody={{ title: 'DigitalOcean lists no droplets', body: 'The token works, but this DigitalOcean team has no droplets. Check the token was made in the right team.' }}
      card={(d) => <div className="space-y-1.5 text-[14px]"><Name d={d} /><State d={d} />{d.risky.length > 0 && <p className="text-text-dim">Close: {d.risky.join(', ')}</p>}<p className="tnum text-[13px] text-text-faint">Open to everyone: {d.open || 'nothing'}. In Teleport: <Teleport d={d} /></p></div>}
    />
  )
}
