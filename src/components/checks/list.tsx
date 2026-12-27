'use client'

import Link from 'next/link'
import { useMemo, useRef } from 'react'
import { FilterSelect, Pager, SearchField, SortTh, facet, nextSort, paginate, scrollToList } from '@/components/dashboard/controls'
import { useUrlState } from '@/lib/url-state'
import { CheckLamp, STATUS_WORD } from './bits'
import { RunNow } from './act'

export interface CheckRow {
  id: string
  name: string
  provider: string
  category: string
  products: string[]
  status: 'pass' | 'warn' | 'fail' | 'never' | 'paused'
  reason: string
  ms: number | null
  lastRunAt: number | null
  nextRunAt: number | null
  schedule: string
  tier: string
}

const ORDER = ['fail', 'warn', 'never', 'paused', 'pass']
const DEFAULTS = { q: '', status: '', category: '', product: '', sort: 'status', dir: 'asc', page: '1', size: '25' }
const SORTS: Record<string, (a: CheckRow, b: CheckRow) => number> = {
  name: (a, b) => a.name.localeCompare(b.name),
  provider: (a, b) => a.provider.localeCompare(b.provider),
  status: (a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status),
  last: (a, b) => (a.lastRunAt ?? 0) - (b.lastRunAt ?? 0),
  next: (a, b) => (a.nextRunAt ?? Infinity) - (b.nextRunAt ?? Infinity),
  ms: (a, b) => (a.ms ?? -1) - (b.ms ?? -1),
}

function rel(t: number | null, now: number): string {
  if (!t) return '—'
  const s = Math.round((t - now) / 1000)
  const a = Math.abs(s)
  const v = a < 90 ? `${a} s` : a < 5400 ? `${Math.round(a / 60)} min` : a < 172800 ? `${Math.round(a / 3600)} h` : `${Math.round(a / 86400)} d`
  return s < 0 ? `${v} ago` : `in ${v}`
}

export function ChecksList({ rows: all, now, canRun, categories }: { rows: CheckRow[]; now: number; canRun: boolean; categories: Record<string, string> }) {
  const [s, set] = useUrlState(DEFAULTS)
  const listRef = useRef<HTMLElement>(null)
  const rows = useMemo(() => {
    const needle = s.q.trim().toLowerCase()
    const sign = s.dir === 'desc' ? -1 : 1
    return all
      .filter((r) => !s.status || r.status === s.status)
      .filter((r) => !s.category || r.category === s.category)
      .filter((r) => !s.product || r.products.includes(s.product))
      .filter((r) => !needle || [r.name, r.provider, r.reason, ...r.products].some((v) => v.toLowerCase().includes(needle)))
      .sort((a, b) => sign * (SORTS[s.sort] ?? SORTS.status)(a, b) || a.name.localeCompare(b.name))
  }, [all, s])
  const size = Number(s.size) || 25
  const pg = paginate(rows, Number(s.page), size)
  const th = { sort: s.sort, dir: s.dir, onSort: (k: string) => set({ ...nextSort(s, k), page: '1' }) }
  const counts = useMemo(() => { const c: Record<string, number> = {}; for (const r of all) c[r.status] = (c[r.status] ?? 0) + 1; return c }, [all])
  const products = useMemo(() => [...new Set(all.flatMap((r) => r.products))].sort().map((v) => ({ value: v, label: v, n: all.filter((r) => r.products.includes(v)).length })), [all])

  return (
    <section ref={listRef} aria-label="Third-party checks" className="scroll-mt-[calc(var(--head-h)+16px)] space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-full sm:w-72"><SearchField value={s.q} onChange={(q) => set({ q, page: '1' })} label="Find a check" placeholder="Find a check" /></div>
        <FilterSelect label="Category" any="Category" value={s.category} onChange={(category) => set({ category, page: '1' })} options={facet(all, (r) => r.category, (v) => categories[v] ?? v)} />
        <FilterSelect label="Product" any="Product" value={s.product} onChange={(product) => set({ product, page: '1' })} options={products} />
        <span className="ml-auto text-[13px] text-text-faint">{rows.length === all.length ? `${all.length} checks` : `${rows.length} of ${all.length}`}</span>
      </div>
      <div role="group" aria-label="Status" className="flex flex-wrap gap-1">
        {ORDER.filter((k) => counts[k]).map((k) => (
          <button key={k} type="button" aria-pressed={s.status === k} className="switch" onClick={() => set({ status: s.status === k ? '' : k, page: '1' })}>
            <CheckLamp status={k as CheckRow['status']} />{STATUS_WORD[k as CheckRow['status']]}<span className="tnum text-text-faint">{counts[k]}</span>
          </button>
        ))}
      </div>

      <div className="cabinet overflow-x-auto rounded-[4px]">
        <table className="w-full min-w-[820px] border-separate border-spacing-y-px bg-rail text-[14px]">
          <thead>
            <tr className="text-left text-[13px] text-text-faint">
              <SortTh label="Check" k="name" {...th} />
              <SortTh label="Status" k="status" {...th} />
              <SortTh label="Took" k="ms" {...th} align="right" />
              <SortTh label="Last run" k="last" {...th} />
              <SortTh label="Next run" k="next" {...th} />
              {canRun && <th scope="col" className="sticky top-[var(--head-h)] z-10 bg-cabinet px-3 py-1"><span className="sr-only">Run</span></th>}
            </tr>
          </thead>
          <tbody>
            {pg.rows.map((r) => (
              <tr key={r.id} className="bg-face align-top">
                <td className="px-3 py-2.5">
                  <Link href={`/third-parties/${r.id}`} className="font-plate text-[15px] font-medium text-text hover:underline">{r.name}</Link>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12.5px] text-text-faint">
                    <span>{r.provider}</span>
                    {r.products.map((p) => <span key={p} className="tape">{p}</span>)}
                    {r.tier !== 'free' && <span className="tape">{r.tier}</span>}
                  </div>
                </td>
                <td className="max-w-[380px] px-3 py-2.5">
                  <div className="flex items-start gap-2"><span className="mt-[6px]"><CheckLamp status={r.status} /></span><span className="text-text-dim">{r.status === 'never' ? 'Not run yet.' : r.status === 'paused' ? `Paused. ${r.reason}` : r.reason}</span></div>
                </td>
                <td className="tnum px-3 py-2.5 text-right text-text-dim">{r.ms == null ? '—' : `${r.ms} ms`}</td>
                <td className="px-3 py-2.5 text-text-dim">{rel(r.lastRunAt, now)}</td>
                <td className="px-3 py-2.5 text-text-dim">{r.status === 'paused' ? '—' : rel(r.nextRunAt, now)}<div className="text-[12px] text-text-faint">{r.schedule}</div></td>
                {canRun && <td className="px-3 py-2.5 text-right"><RunNow id={r.id} compact /></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager {...pg} size={size} sizes={[25, 50, 100]} noun="checks"
        onPage={(p) => { set({ page: String(p) }); scrollToList(listRef.current) }} onSize={(n) => set({ size: String(n), page: '1' })} />
    </section>
  )
}
