'use client'

import Link from 'next/link'
import { useMemo, useRef, useState } from 'react'
import { FilterSelect, Pager, SearchField, SortTh, facet, nextSort, paginate, scrollToList } from '@/components/dashboard/controls'
import { useUrlState } from '@/lib/url-state'
import { STATE_WORD, StateLamp } from './bits'
import { BulkBar, Result } from './act-forms'
import type { ActState } from '@/app/(app)/alerts/actions'

export interface RuleRow {
  uid: string
  title: string
  folder: string
  group: string
  state: string
  severity: string
  receiver: string
  firing: number
  error: string | null
  trial: boolean
  builder: boolean
  evaluationMs: number | null
}

const ORDER = ['firing', 'pending', 'error', 'nodata', 'paused', 'unknown', 'inactive']
const DEFAULTS = { q: '', state: '', folder: '', severity: '', receiver: '', sort: 'state', dir: 'asc', page: '1', size: '25' }
const SORTS: Record<string, (a: RuleRow, b: RuleRow) => number> = {
  title: (a, b) => a.title.localeCompare(b.title),
  folder: (a, b) => a.folder.localeCompare(b.folder) || a.group.localeCompare(b.group),
  severity: (a, b) => a.severity.localeCompare(b.severity),
  receiver: (a, b) => a.receiver.localeCompare(b.receiver),
  firing: (a, b) => a.firing - b.firing,
  state: (a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state),
}

export function RulesList({ rows: all, receivers, canBulk, admin }: { rows: RuleRow[]; receivers: string[]; canBulk: boolean; admin: boolean }) {
  const [s, set] = useUrlState(DEFAULTS)
  const listRef = useRef<HTMLElement>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  // The bar goes away with the selection once a bulk change succeeds, so its outcome is kept here.
  const [said, setSaid] = useState<ActState | null>(null)

  const rows = useMemo(() => {
    const needle = s.q.trim().toLowerCase()
    const sign = s.dir === 'desc' ? -1 : 1
    return all
      .filter((r) => !s.state || r.state === s.state)
      .filter((r) => !s.folder || r.folder === s.folder)
      .filter((r) => !s.severity || r.severity === s.severity)
      .filter((r) => !s.receiver || r.receiver === s.receiver)
      .filter((r) => !needle || [r.title, r.folder, r.group, r.receiver].some((v) => v.toLowerCase().includes(needle)))
      .sort((a, b) => sign * (SORTS[s.sort] ?? SORTS.state)(a, b) || a.title.localeCompare(b.title))
  }, [all, s])
  const size = Number(s.size) || 25
  const pg = paginate(rows, Number(s.page), size)
  const th = { sort: s.sort, dir: s.dir, onSort: (k: string) => set({ ...nextSort(s, k, k === 'firing' ? 'desc' : 'asc'), page: '1' }) }
  const counts = useMemo(() => { const c: Record<string, number> = {}; for (const r of all) c[r.state] = (c[r.state] ?? 0) + 1; return c }, [all])
  const toggle = (uid: string) => { setSaid(null); setPicked((p) => { const n = new Set(p); if (n.has(uid)) n.delete(uid); else n.add(uid); return n }) }
  const pageUids = pg.rows.map((r) => r.uid)
  const allOnPage = pageUids.length > 0 && pageUids.every((u) => picked.has(u))

  return (
    <section ref={listRef} aria-label="Alert rules" className="scroll-mt-[calc(var(--head-h)+16px)] space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-full sm:w-72"><SearchField value={s.q} onChange={(q) => set({ q, page: '1' })} label="Find a rule" placeholder="Find a rule" /></div>
        <FilterSelect label="Folder" any="Folder" value={s.folder} onChange={(folder) => set({ folder, page: '1' })} options={facet(all, (r) => r.folder)} />
        <FilterSelect label="Severity" any="Severity" value={s.severity} onChange={(severity) => set({ severity, page: '1' })} options={facet(all, (r) => r.severity)} />
        <FilterSelect label="Contact point" any="Contact point" value={s.receiver} onChange={(receiver) => set({ receiver, page: '1' })} options={facet(all, (r) => r.receiver)} />
        <span className="ml-auto text-[13px] text-text-faint">{rows.length === all.length ? `${all.length} rules` : `${rows.length} of ${all.length}`}</span>
      </div>
      <div role="group" aria-label="State" className="flex flex-wrap gap-1">
        {ORDER.filter((k) => counts[k]).map((k) => (
          <button key={k} type="button" aria-pressed={s.state === k} className="switch" onClick={() => set({ state: s.state === k ? '' : k, page: '1' })}>
            <StateLamp state={k} />{STATE_WORD[k]}<span className="tnum text-text-faint">{counts[k]}</span>
          </button>
        ))}
      </div>

      {canBulk && picked.size > 0 && <BulkBar uids={[...picked]} receivers={receivers} admin={admin} onDone={(t) => { setPicked(new Set()); setSaid(t) }} />}
      {said && picked.size === 0 && <Result state={said} />}

      <div className="cabinet overflow-x-auto rounded-[4px]">
        <table className="w-full min-w-[760px] border-separate border-spacing-y-px bg-rail text-[14px]">
          <thead>
            <tr className="text-left text-[13px]">
              {canBulk && <th className="w-10 pl-4"><input type="checkbox" aria-label="Select all on this page" checked={allOnPage} onChange={() => { setSaid(null); setPicked((p) => { const n = new Set(p); for (const u of pageUids) { if (allOnPage) n.delete(u); else n.add(u) } return n }) }} /></th>}
              <SortTh label="Rule" k="title" {...th} className={canBulk ? '' : 'pl-4'} />
              <SortTh label="Folder / group" k="folder" {...th} />
              <SortTh label="Severity" k="severity" {...th} />
              <SortTh label="Sends to" k="receiver" {...th} />
              <SortTh label="Firing" k="firing" {...th} align="right" />
              <SortTh label="State" k="state" {...th} align="right" className="pr-4" />
            </tr>
          </thead>
          <tbody>
            {pg.rows.map((r) => (
              <tr key={r.uid} className="face row-hover">
                {canBulk && <td className="pl-4"><input type="checkbox" aria-label={`Select ${r.title}`} checked={picked.has(r.uid)} onChange={() => toggle(r.uid)} /></td>}
                <td className={`py-2 pr-3 ${canBulk ? '' : 'pl-4'}`}>
                  <div className="flex items-center gap-2.5">
                    <StateLamp state={r.state} />
                    <div className="min-w-0">
                      <Link href={`/alerts/rules/${encodeURIComponent(r.uid)}`} className="font-plate text-[15px] font-medium text-text hover:underline">{r.title}</Link>
                      {r.trial && <span className="tape ml-2">trial</span>}
                      {r.error && <div className="mt-0.5 truncate text-[13px] text-alarm" title={r.error}>{r.error}</div>}
                    </div>
                  </div>
                </td>
                <td className="px-3 py-2 text-text-dim">{r.folder}<span className="text-text-faint"> / {r.group}</span></td>
                <td className="px-3 py-2"><span className={['critical', 'major', 'minor', 'info'].includes(r.severity) ? 'text-text-dim' : 'text-warn'}>{r.severity || '—'}</span></td>
                <td className="px-3 py-2 text-text-dim">{r.receiver}</td>
                <td className="font-plate tnum px-3 py-2 text-right text-text">{r.firing || ''}</td>
                <td className="py-2 pl-3 pr-4 text-right text-[13px] text-text-dim">{STATE_WORD[r.state] ?? r.state}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager {...pg} size={size} sizes={[25, 50, 100]} noun="rules"
        onPage={(p) => { set({ page: String(p) }); scrollToList(listRef.current) }} onSize={(n) => set({ size: String(n), page: '1' })} />
    </section>
  )
}
