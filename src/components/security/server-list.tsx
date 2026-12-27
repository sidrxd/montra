'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { facet } from '@/components/dashboard/controls'
import { LAYERS, LAYER_NAME, type Level } from '@/lib/security/assess'
import type { ServerRow } from '@/lib/security/view'
import { LayerLamp, LEVEL_WORD, LevelLamp } from './bits'
import { RackList, type Column } from './rack-list'

const DEFAULTS = { q: '', level: '', gap: '', product: '', sort: 'level', dir: 'asc', page: '1', size: '25' }
const RANK: Record<Level, number> = { act: 0, soon: 1, unknown: 2, ok: 3 }
const urgent = (r: ServerRow) => r.issues.filter((i) => i.level === 'act').length
const intruder = (r: ServerRow) => Number(r.layers.traces.state === 'bad')
const byLevel = (a: ServerRow, b: ServerRow) => intruder(b) - intruder(a) || RANK[a.level] - RANK[b.level] || urgent(b) - urgent(a) || b.issues.length - a.issues.length

const href = (r: ServerRow) => `/security/servers/${encodeURIComponent(r.name)}`

function First({ r }: { r: ServerRow }) {
  if (!r.issues.length) return <span className="text-text-dim">{LEVEL_WORD[r.level]}</span>
  return (
    <span className="text-text-dim">
      <span className={r.issues[0].level === 'act' ? 'text-text' : undefined}>{r.issues[0].what}</span>
      {r.issues.length > 1 && <span className="text-text-faint"> and {r.issues.length - 1} more</span>}
    </span>
  )
}

const COLUMNS: Column<ServerRow>[] = [
  { key: 'name', label: 'Server', className: 'pl-4 whitespace-nowrap', sort: (a, b) => a.name.localeCompare(b.name), cell: (r) => (
    <span className="flex items-center gap-2.5">
      <LevelLamp level={r.level} />
      <Link href={href(r)} className="font-plate text-[15px] font-medium text-text hover:text-locate hover:underline">{r.name}</Link>
    </span>
  ) },
  { key: 'level', label: 'What to do first', sort: byLevel, cell: (r) => <><span className="sr-only">{LEVEL_WORD[r.level]}: </span><First r={r} /></> },
  ...LAYERS.map((k): Column<ServerRow> => ({ key: k, label: LAYER_NAME[k], className: 'w-[88px] text-center', cell: (r) => <LayerLamp v={r.layers[k]} name={LAYER_NAME[k]} /> })),
]

export function ServerList({ rows, ...frame }: { rows: ServerRow[]; title: string; sub: ReactNode; right: ReactNode; above: ReactNode }) {
  const count = (l: Level) => rows.filter((r) => r.level === l).length
  return (
    <RackList
      {...frame} rows={rows} columns={COLUMNS} defaults={DEFAULTS} noun="servers" find="Find a server"
      id={idOf} text={textOf}
      filters={[
        { key: 'level', label: 'State', options: (['act', 'soon', 'unknown', 'ok'] as const).map((l) => ({ value: l, label: LEVEL_WORD[l], n: count(l) })), test: (r, v) => r.level === v },
        { key: 'gap', label: 'Not covered by', options: LAYERS.map((k) => ({ value: k, label: LAYER_NAME[k], n: rows.filter((r) => r.layers[k].state === null).length })), test: (r, v) => r.layers[v as (typeof LAYERS)[number]]?.state === null },
        { key: 'product', label: 'Product', options: facet(rows, (r) => r.product), test: (r, v) => r.product === v },
      ]}
      emptyBody={{ title: 'No servers yet', body: 'Teleport could not be read and no scan results have been loaded.' }}
      card={(r) => (
        <div className="space-y-2">
          <span className="flex items-center gap-2.5">
            <LevelLamp level={r.level} />
            <Link href={href(r)} className="font-plate min-w-0 flex-1 truncate py-1 text-[16px] font-medium text-text">{r.name}</Link>
          </span>
          <p className="text-[14px] leading-snug"><First r={r} /></p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[12.5px] text-text-faint">
            {LAYERS.map((k) => <li key={k} className="flex items-center gap-1.5"><LayerLamp v={r.layers[k]} name={LAYER_NAME[k]} /><span aria-hidden>{LAYER_NAME[k]}</span></li>)}
          </ul>
        </div>
      )}
    />
  )
}
const idOf = (r: ServerRow) => r.name
const textOf = (r: ServerRow) => `${r.name} ${r.product ?? ''} ${r.issues.map((i) => i.what).join(' ')}`
