'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import type { Weakness } from '@/lib/security/assess'
import { RackList, type Column } from './rack-list'

const DEFAULTS = { q: '', area: '', ransom: '', sort: 'servers', dir: 'desc', page: '1', size: '25' }
const AREA: Record<string, string> = { system: 'Installed software', app: 'Our applications', container: 'Containers', kernel: 'Kernel' }
const idOf = (w: Weakness) => w.id
const textOf = (w: Weakness) => `${w.id} ${w.title} ${w.packages.join(' ')} ${w.servers.join(' ')}`

function Servers({ w }: { w: Weakness }) {
  const links = w.servers.map((n) => <Link key={n} href={`/security/servers/${encodeURIComponent(n)}`} className="mr-3 inline-block whitespace-nowrap py-0.5 text-text-dim underline hover:text-text">{n}</Link>)
  if (w.servers.length <= 2) return <div className="text-[13.5px]">{links}</div>
  return <details className="text-[13.5px]"><summary className="cursor-pointer text-text hover:text-locate">{w.servers.length} servers</summary><div className="mt-1 max-w-[60ch]">{links}</div></details>
}
function Name({ w }: { w: Weakness }) {
  return (
    <>
      <a href={`https://nvd.nist.gov/vuln/detail/${w.id}`} target="_blank" rel="noreferrer" className="font-plate text-[15px] font-medium text-text hover:text-locate hover:underline">{w.id}<span className="sr-only"> (new tab)</span></a>
      {w.ransom && <span className="tape ml-2 text-alarm">Used by ransomware</span>}
      <div className="max-w-[56ch] text-[13px] leading-snug text-text-dim">{w.title}</div>
    </>
  )
}
const areas = (w: Weakness) => w.areas.map((a) => AREA[a] ?? a).join(', ')

const COLUMNS: Column<Weakness>[] = [
  { key: 'id', label: 'Flaw', className: 'pl-4', sort: (a, b) => a.id.localeCompare(b.id), firstDir: 'desc', cell: (w) => <Name w={w} /> },
  { key: 'area', label: 'Where', sort: (a, b) => areas(a).localeCompare(areas(b)), cell: (w) => <>{areas(w)}<div className="text-[13px] text-text-faint">{w.packages.join(', ')}</div></> },
  { key: 'servers', label: 'Servers', className: 'pr-4', sort: (a, b) => a.servers.length - b.servers.length, firstDir: 'desc', cell: (w) => <Servers w={w} /> },
]

export function WeaknessList({ rows, ...frame }: { rows: Weakness[]; title: string; sub: ReactNode; right: ReactNode; above: ReactNode; emptyBody: { title: string; body: string } }) {
  return (
    <RackList
      {...frame} rows={rows} columns={COLUMNS} defaults={DEFAULTS} noun="flaws" find="Find a flaw, package or server" id={idOf} text={textOf}
      filters={[
        { key: 'area', label: 'Where', options: Object.entries(AREA).map(([value, label]) => ({ value, label, n: rows.filter((r) => r.areas.includes(value)).length })), test: (r, v) => r.areas.includes(v) },
        { key: 'ransom', label: 'Ransomware', options: [{ value: 'yes', label: 'Used by ransomware', n: rows.filter((r) => r.ransom).length }], test: (r) => r.ransom },
      ]}
      card={(w) => <div className="space-y-1.5"><Name w={w} /><p className="text-[13px] text-text-faint">{areas(w)}{w.packages.length ? `: ${w.packages.join(', ')}` : ''}</p><Servers w={w} /></div>}
    />
  )
}
