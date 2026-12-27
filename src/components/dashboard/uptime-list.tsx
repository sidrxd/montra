'use client'

import { useMemo, useRef, type ReactNode } from 'react'
import type { MonitorStatus, UptimeMonitor } from '@/lib/uptime-kuma'
import { PageFrame } from './frame'
import { Empty } from './empty'
import { FilterSelect, Pager, SearchField, SortTh, Toolbar, facet, nextSort, paginate, scrollToList } from './controls'
import { useUrlState } from '@/lib/url-state'
import { CertText, KUMA_LABEL, KUMA_ORDER, KumaLamp, KumaWord, kumaRank, responseText, targetIfDifferent } from './uptime-bits'

const DEFAULTS = { q: '', status: '', type: '', cert: '', sort: 'status', dir: 'asc', page: '1', size: '25' }
const SIZES = [25, 50, 100]

const CERT = [
  { value: 'soon', label: 'Expires within 21 days' },
  { value: 'invalid', label: 'Invalid' },
  { value: 'none', label: 'No certificate checked' },
]

const certMatch = (m: UptimeMonitor, f: string) =>
  !f
  || (f === 'soon' && m.certDays != null && m.certDays <= 21)
  || (f === 'invalid' && m.certValid === false)
  || (f === 'none' && m.certDays == null)

// Unknown sorts after every real value, in either direction.
const nullLast = (a: number | null, b: number | null, sign: number) =>
  a == null ? (b == null ? 0 : 1) : b == null ? -1 : sign * (a - b)

const SORTS: Record<string, (a: UptimeMonitor, b: UptimeMonitor, sign: number) => number> = {
  name: (a, b, s) => s * a.name.localeCompare(b.name),
  type: (a, b, s) => s * a.type.localeCompare(b.type),
  response: (a, b, s) => nullLast(a.responseMs, b.responseMs, s),
  cert: (a, b, s) => nullLast(a.certDays, b.certDays, s),
  status: (a, b, s) => s * (kumaRank(a.status) - kumaRank(b.status)),
}

/**
 * What Uptime Kuma sees from outside the monitoring pipeline. Down first, then
 * the ones still deciding, then the ones switched off for maintenance, then
 * everything up.
 */
export function UptimeList({
  monitors, title, sub, right, banner, nav,
}: {
  monitors: UptimeMonitor[]
  title: string
  sub?: ReactNode
  right?: ReactNode
  banner?: ReactNode
  nav?: ReactNode
}) {
  const [s, set] = useUrlState(DEFAULTS)
  const listRef = useRef<HTMLElement>(null)

  const counts = useMemo(() => {
    const c = new Map<MonitorStatus | null, number>()
    for (const m of monitors) c.set(m.status, (c.get(m.status) ?? 0) + 1)
    return c
  }, [monitors])
  const types = useMemo(() => facet(monitors, (m) => m.type), [monitors])

  const rows = useMemo(() => {
    const needle = s.q.trim().toLowerCase()
    const out = monitors
      .filter((m) => !s.status || (m.status ?? 'none') === s.status)
      .filter((m) => !s.type || m.type === s.type)
      .filter((m) => certMatch(m, s.cert))
      .filter((m) => !needle || [m.name, m.target].some((v) => v.toLowerCase().includes(needle)))
    const cmp = SORTS[s.sort] ?? SORTS.status
    const sign = s.dir === 'desc' ? -1 : 1
    return out.sort((a, b) => cmp(a, b, sign) || a.name.localeCompare(b.name))
  }, [monitors, s])

  const size = Number(s.size) || 25
  const pg = paginate(rows, Number(s.page), size)
  const clear = () => set({ q: '', status: '', type: '', cert: '', page: '1' })
  const th = {
    sort: s.sort,
    dir: s.dir,
    onSort: (k: string) => set({ ...nextSort(s, k, k === 'response' ? 'desc' : 'asc'), page: '1' }),
  }

  const toolbar = (
    <Toolbar
      search={<SearchField value={s.q} onChange={(q) => set({ q, page: '1' })} label="Find a monitor" placeholder="Find a monitor" />}
      filters={
        <>
          <div role="group" aria-label="Status" className="col-span-2 flex flex-wrap gap-1">
            {KUMA_ORDER.filter((k) => counts.get(k)).map((k) => (
              <button
                key={k ?? 'none'}
                type="button"
                onClick={() => set({ status: s.status === (k ?? 'none') ? '' : (k ?? 'none'), page: '1' })}
                aria-pressed={s.status === (k ?? 'none')}
                className="switch"
              >
                <KumaLamp status={k} />
                {k ? KUMA_LABEL[k] : 'No data'}
                <span className="tnum text-text-faint">{counts.get(k)}</span>
              </button>
            ))}
          </div>
          <FilterSelect label="Type" any="Type" value={s.type} onChange={(type) => set({ type, page: '1' })} options={types} />
          <FilterSelect label="Certificate" any="Certificate" value={s.cert} onChange={(cert) => set({ cert, page: '1' })} options={CERT} />
        </>
      }
      active={(s.status ? 1 : 0) + (s.type ? 1 : 0) + (s.cert ? 1 : 0) + (s.q ? 1 : 0)}
      onClear={clear}
      status={rows.length === monitors.length ? `${monitors.length} monitors` : `${rows.length} of ${monitors.length}`}
    />
  )

  return (
    <PageFrame title={title} sub={sub} right={right} toolbar={toolbar}>
      {nav}
      {banner}
      {rows.length === 0 ? (
        <Empty
          title="No monitor matches"
          body="Clear the filters to see every monitor Uptime Kuma runs."
          action={<button type="button" onClick={clear} className="switch mt-2 border-cabinet-edge bg-cabinet">Clear filters</button>}
        />
      ) : (
        <section ref={listRef} aria-label="Uptime Kuma monitors" className="scroll-mt-[calc(var(--head-h)+16px)] space-y-4">
          <ul className="flex flex-col gap-px overflow-clip rounded-[4px] border border-cabinet-edge bg-rail lg:hidden">
            {pg.rows.map((m) => {
              const target = targetIfDifferent(m)
              return (
                <li key={m.id} className="face flex min-h-14 items-start gap-2.5 px-3.5 py-2.5">
                  <span className="mt-[7px]"><KumaLamp status={m.status} /></span>
                  <div className="min-w-0 flex-1">
                    <div className="font-plate break-all text-[16px] font-medium text-text">{m.name}</div>
                    {target && <div className="break-all text-[13px] text-text-faint">{target}</div>}
                    <div className="mt-0.5 flex flex-wrap gap-x-3 text-[13px] text-text-dim">
                      <span>{m.type}</span>
                      <span className="tnum">{responseText(m.responseMs)}</span>
                      {(m.certDays != null || m.certValid === false) && <span>Certificate <CertText m={m} /></span>}
                    </div>
                  </div>
                  <KumaWord status={m.status} />
                </li>
              )
            })}
          </ul>

          <div className="cabinet hidden overflow-clip rounded-[4px] lg:block">
            <table className="w-full border-separate border-spacing-y-px bg-rail text-[14px]">
              <thead>
                <tr className="text-left text-[13px]">
                  <SortTh label="Monitor" k="name" {...th} className="pl-4" />
                  <SortTh label="Type" k="type" {...th} />
                  <SortTh label="Response" k="response" {...th} align="right" />
                  <SortTh label="Certificate" k="cert" {...th} align="right" />
                  <SortTh label="Status" k="status" {...th} align="right" className="pr-4" />
                </tr>
              </thead>
              <tbody>
                {pg.rows.map((m) => {
                  const target = targetIfDifferent(m)
                  return (
                    <tr key={m.id} className="face row-hover">
                      <td className="py-2 pl-4 pr-3">
                        <div className="flex items-center gap-2.5">
                          <KumaLamp status={m.status} />
                          <div className="min-w-0">
                            <div className="font-plate text-[15px] font-medium text-text">{m.name}</div>
                            {target && <div className="text-[13px] text-text-faint">{target}</div>}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-text-dim">{m.type}</td>
                      <td className="font-plate tnum px-3 py-2 text-right text-text-dim">{responseText(m.responseMs)}</td>
                      <td className="font-plate tnum px-3 py-2 text-right"><CertText m={m} /></td>
                      <td className="py-2 pl-3 pr-4 text-right"><KumaWord status={m.status} /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <Pager
            {...pg}
            size={size}
            sizes={SIZES}
            noun="monitors"
            onPage={(p) => { set({ page: String(p) }); scrollToList(listRef.current) }}
            onSize={(n) => set({ size: String(n), page: '1' })}
          />
        </section>
      )}
    </PageFrame>
  )
}
