'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { facet } from '@/components/dashboard/controls'
import { RackList, type Column } from '@/components/security/rack-list'
import { SOURCE_NAME, SOURCES, STATUS_WORD, STATUSES, type CellState } from '@/lib/reports/types'
import type { ReportRow } from '@/lib/reports/view'
import { CellLamp, StatusLamp } from './bits'

const DEFAULTS = { q: '', status: '', change: '', gap: '', product: '', sort: 'status', dir: 'asc', page: '1', size: '25' }
type Row = ReportRow & { href: string }
const rank = (r: Row) => STATUSES.indexOf(r.status)
const CELL: CellState[] = ['critical', 'attention', 'failed', 'good', 'none']
const idOf = (r: Row) => r.server
const textOf = (r: Row) => `${r.server} ${r.product ?? ''} ${r.first}`

const Name = ({ r, className }: { r: Row; className: string }) => <Link href={r.href} className={`font-plate font-medium text-text hover:text-locate hover:underline ${className}`}>{r.server}</Link>
const First = ({ r }: { r: Row }) => (r.first
  ? <span className="break-words text-text-dim"><span className={r.urgent ? 'text-text' : undefined}>{r.first}</span>{r.more > 0 && <span className="text-text-faint"> And {r.more} more.</span>}</span>
  : <span className="text-text-faint">Nothing to report</span>)
function Change({ r }: { r: Row }) {
  if (!r.compared) return <span className="text-text-faint">First report</span>
  const said = [r.fresh && `${r.fresh} new`, r.solved && `${r.solved} solved`].filter(Boolean).join(', ')
  return <span className="tnum whitespace-nowrap text-text-dim">{said || 'No change'}{r.before && r.before !== r.status && <span className="block text-[13px] text-text-faint">was {STATUS_WORD[r.before].toLowerCase()}</span>}</span>
}

const COLUMNS: Column<Row>[] = [
  { key: 'name', label: 'Server', className: 'pl-4 whitespace-nowrap', sort: (a, b) => a.server.localeCompare(b.server), cell: (r) => <><Name r={r} className="text-[15px]" />{r.product && <div className="text-[13px] text-text-faint">{r.product}</div>}</> },
  { key: 'status', label: 'Status', className: 'whitespace-nowrap', sort: (a, b) => rank(a) - rank(b) || b.fresh - a.fresh || b.more - a.more, cell: (r) => <span className="flex items-center gap-2"><StatusLamp status={r.status} />{STATUS_WORD[r.status]}</span> },
  { key: 'first', label: 'Main finding', cell: (r) => <First r={r} /> },
  ...SOURCES.map((k): Column<Row> => ({ key: k, label: SOURCE_NAME[k], className: 'w-[84px] text-center', sort: (a, b) => CELL.indexOf(a.cells[k].state) - CELL.indexOf(b.cells[k].state), cell: (r) => <CellLamp c={r.cells[k]} source={k} /> })),
  { key: 'change', label: 'Since the last report', className: 'pr-4', sort: (a, b) => a.fresh - b.fresh || a.solved - b.solved, firstDir: 'desc', cell: (r) => <Change r={r} /> },
]

export function ReportList({ rows, day, ...frame }: { rows: ReportRow[]; day: string; title: string; sub: ReactNode; right: ReactNode; above: ReactNode }) {
  const all = rows.map((r): Row => ({ ...r, href: `/analysis/day/${day}/${encodeURIComponent(r.server)}` }))
  const count = (t: (r: Row) => boolean) => all.filter(t).length
  const CHANGES: [string, string, (r: Row) => boolean][] = [['new', 'Something new', (r) => r.fresh > 0], ['solved', 'Something solved', (r) => r.solved > 0], ['worse', 'Worse than before', (r) => Boolean(r.before && STATUSES.indexOf(r.before) > rank(r))]]
  return (
    <RackList
      {...frame} rows={all} columns={COLUMNS} defaults={DEFAULTS} noun="servers" find="Find a server or problem" id={idOf} text={textOf}
      filters={[
        { key: 'status', label: 'Status', options: STATUSES.map((s) => ({ value: s, label: STATUS_WORD[s], n: count((r) => r.status === s) })), test: (r, v) => r.status === v },
        { key: 'change', label: 'Change', options: CHANGES.map(([value, label, t]) => ({ value, label, n: count(t) })), test: (r, v) => CHANGES.find(([k]) => k === v)?.[2](r) ?? true },
        { key: 'gap', label: 'Not covered by', options: SOURCES.map((k) => ({ value: k, label: SOURCE_NAME[k], n: count((r) => r.cells[k].state === 'none') })), test: (r, v) => r.cells[v as (typeof SOURCES)[number]]?.state === 'none' },
        { key: 'product', label: 'Product', options: facet(all, (r) => r.product), test: (r, v) => r.product === v },
      ]}
      emptyBody={{ title: 'No servers in this report', body: 'Every server is on the list of servers to skip. Change it under Settings.' }}
      card={(r) => (
        <div className="space-y-2 text-[14px]">
          <div className="flex items-center justify-between gap-3"><Name r={r} className="min-w-0 truncate py-1 text-[16px]" /><span className="flex shrink-0 items-center gap-2"><StatusLamp status={r.status} />{STATUS_WORD[r.status]}</span></div>
          <p className="leading-snug"><First r={r} /></p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[12.5px] text-text-faint">
            {SOURCES.map((k) => <li key={k} className="flex items-center gap-1.5"><CellLamp c={r.cells[k]} source={k} /><span aria-hidden>{SOURCE_NAME[k]}</span></li>)}
          </ul>
          <div className="text-[13px]"><Change r={r} /></div>
        </div>
      )}
    />
  )
}
