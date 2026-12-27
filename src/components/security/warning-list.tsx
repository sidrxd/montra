'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { facet } from '@/components/dashboard/controls'
import { LEVEL_NAME, levelRank, type WarningGroup } from '@/lib/security/warnings'
import { ist } from './bits'
import { RackList, type Column } from './rack-list'

const DEFAULTS = { q: '', level: '', server: '', about: '', sort: 'level', dir: 'asc', page: '1', size: '25' }
const LED: Record<string, string> = { critical: 'alarm', high: 'alarm', medium: 'warn' }
const ABOUT: Record<string, string> = { 'access-management': 'Accounts and access', applications: 'Applications', 'cloud-services': 'Cloud', 'network-activity': 'Network', security: 'Security tools', 'system-activity': 'The system itself', unclassified: 'Other', other: 'Other' }
const about = (w: WarningGroup) => ABOUT[w.category] ?? 'Other'
const idOf = (w: WarningGroup) => `${w.server} ${w.rule}`
const textOf = (w: WarningGroup) => `${w.server} ${w.title} ${about(w)}`

/** Wazuh's own level. No lamp for the low ones: most are ordinary traffic. */
export function LevelTag({ level }: { level: string }) {
  return <span className="flex items-center gap-2 whitespace-nowrap">{LED[level] ? <span className="led" data-on={LED[level]} aria-hidden /> : <span className="w-[9px]" aria-hidden />}{LEVEL_NAME[level] ?? level}</span>
}
const server = (w: WarningGroup) => <Link href={`/security/servers/${encodeURIComponent(w.server)}`} className="font-plate text-[15px] font-medium text-text hover:text-locate hover:underline">{w.server}</Link>
const times = (w: WarningGroup) => `${w.count.toLocaleString('en-IN')} ${w.count === 1 ? 'time' : 'times'}`

const COLUMNS: Column<WarningGroup>[] = [
  { key: 'level', label: 'Level', className: 'pl-4', sort: (a, b) => levelRank(a.level) - levelRank(b.level) || b.last - a.last, cell: (w) => <LevelTag level={w.level} /> },
  { key: 'server', label: 'Server', sort: (a, b) => a.server.localeCompare(b.server), cell: server },
  { key: 'title', label: 'What happened (latest)', sort: (a, b) => a.title.localeCompare(b.title), cell: (w) => <><span className="break-words text-text">{w.title}</span><div className="text-[13px] text-text-faint">{about(w)}</div></> },
  { key: 'count', label: 'How often', sort: (a, b) => a.count - b.count, firstDir: 'desc', cell: (w) => <span className="tnum whitespace-nowrap">{times(w)}</span> },
  { key: 'last', label: 'Last', className: 'pr-4', sort: (a, b) => a.last - b.last, firstDir: 'desc', cell: (w) => <span className="tnum whitespace-nowrap text-text-dim">{ist(w.last)}</span> },
]

export function WarningList({ rows, ...frame }: { rows: WarningGroup[]; title: string; sub: ReactNode; right: ReactNode; above: ReactNode; emptyBody: { title: string; body: string } }) {
  return (
    <RackList
      {...frame} rows={rows} columns={COLUMNS} defaults={DEFAULTS} noun="warnings" find="Find a server or warning" id={idOf} text={textOf}
      filters={[
        { key: 'level', label: 'Level', options: Object.entries(LEVEL_NAME).map(([value, label]) => ({ value, label, n: rows.filter((r) => r.level === value).length })), test: (r, v) => r.level === v },
        { key: 'server', label: 'Server', options: facet(rows, (r) => r.server), test: (r, v) => r.server === v },
        { key: 'about', label: 'About', options: facet(rows, about), test: (r, v) => about(r) === v },
      ]}
      card={(w) => (
        <div className="space-y-1.5 text-[14px]">
          <div className="flex items-center justify-between gap-3">{server(w)}<LevelTag level={w.level} /></div>
          <p className="break-words text-text-dim">{w.title}</p>
          <p className="tnum text-[13px] text-text-faint">{times(w)}, last {ist(w.last)}</p>
        </div>
      )}
    />
  )
}
