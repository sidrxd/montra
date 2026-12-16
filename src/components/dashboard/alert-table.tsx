'use client'

import { useMemo, useRef, type ReactNode } from 'react'
import type { AlertRule } from '@/lib/types'
import { cn } from '@/lib/utils'
import { PageFrame } from './frame'
import { Empty } from './empty'
import { FilterSelect, Pager, SearchField, SortTh, Toolbar, facet, nextSort, paginate, scrollToList } from './controls'
import { useUrlState } from '@/lib/url-state'

const STATES = ['firing', 'pending', 'error', 'nodata', 'paused', 'inactive'] as const
type StateKey = (typeof STATES)[number]

const LABEL: Record<StateKey, string> = {
  firing: 'Firing',
  pending: 'Pending',
  paused: 'Paused',
  error: 'Error',
  nodata: 'No data',
  inactive: 'Normal',
}

const DEFAULTS = { q: '', state: '', folder: '', sort: 'state', dir: 'asc', page: '1', size: '25' }
const SIZES = [25, 50, 100]

const rank = (s: string) => {
  const i = STATES.indexOf(s as StateKey)
  return i < 0 ? STATES.length : i
}

const SORTS: Record<string, (a: AlertRule, b: AlertRule) => number> = {
  title: (a, b) => a.title.localeCompare(b.title),
  folder: (a, b) => (a.folder || '~').localeCompare(b.folder || '~'),
  group: (a, b) => a.group.localeCompare(b.group),
  eval: (a, b) => (a.evaluationMs ?? -1) - (b.evaluationMs ?? -1),
  state: (a, b) => rank(a.state) - rank(b.state),
}

/** Which lamp a rule state lights. Paused and broken rules light nothing: they
 *  are switched off or blind, and a dark lamp must not pass for a calm one, so
 *  they get the hatched lens of "not watching". */
function Lamp({ state }: { state: string }) {
  const on = state === 'firing' ? 'alarm' : state === 'pending' ? 'warn' : state === 'inactive' ? 'live' : undefined
  return <span className={cn('led', !on && 'hatch')} data-on={on} aria-hidden />
}

function evaluation(ms?: number) {
  if (ms == null) return '—'
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${ms} ms`
}

/**
 * Rules, ordered by how much they want attention: firing, then pending, then
 * the ones that are not evaluating at all, then everything quiet.
 *
 * Paused gets its own prominence on purpose. A paused rule looks like silence
 * and reads like health, but it is a rule that has been switched off.
 */
export function AlertTable({
  alerts, title, sub, right, banner, notice,
}: {
  alerts: AlertRule[]
  title: string
  sub?: ReactNode
  right?: ReactNode
  banner?: ReactNode
  notice?: ReactNode
}) {
  const [s, set] = useUrlState(DEFAULTS)
  const listRef = useRef<HTMLElement>(null)

  const counts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const a of alerts) c[a.state] = (c[a.state] ?? 0) + 1
    return c
  }, [alerts])
  const folders = useMemo(() => facet(alerts, (a) => a.folder), [alerts])

  const rows = useMemo(() => {
    const needle = s.q.trim().toLowerCase()
    const out = alerts
      .filter((a) => !s.state || a.state === s.state)
      .filter((a) => !s.folder || a.folder === s.folder)
      .filter((a) => !needle || [a.title, a.folder, a.group].some((v) => v?.toLowerCase().includes(needle)))
    const cmp = SORTS[s.sort] ?? SORTS.state
    const sign = s.dir === 'desc' ? -1 : 1
    return out.sort((a, b) => sign * cmp(a, b) || a.title.localeCompare(b.title))
  }, [alerts, s])

  const size = Number(s.size) || 25
  const pg = paginate(rows, Number(s.page), size)
  const clear = () => set({ q: '', state: '', folder: '', page: '1' })
  const th = { sort: s.sort, dir: s.dir, onSort: (k: string) => set({ ...nextSort(s, k, k === 'eval' ? 'desc' : 'asc'), page: '1' }) }

  const toolbar = (
    <Toolbar
      search={<SearchField value={s.q} onChange={(q) => set({ q, page: '1' })} label="Find a rule" placeholder="Find a rule" />}
      filters={
        <>
          <div role="group" aria-label="State" className="col-span-2 flex flex-wrap gap-1">
            {STATES.filter((k) => counts[k]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => set({ state: s.state === k ? '' : k, page: '1' })}
                aria-pressed={s.state === k}
                className="switch"
              >
                <Lamp state={k} />
                {LABEL[k]}
                <span className="tnum text-text-faint">{counts[k]}</span>
              </button>
            ))}
          </div>
          <FilterSelect label="Folder" any="Folder" value={s.folder} onChange={(folder) => set({ folder, page: '1' })} options={folders} />
        </>
      }
      active={(s.state ? 1 : 0) + (s.folder ? 1 : 0) + (s.q ? 1 : 0)}
      onClear={clear}
      status={rows.length === alerts.length ? `${alerts.length} rules` : `${rows.length} of ${alerts.length}`}
    />
  )

  return (
    <PageFrame title={title} sub={sub} right={right} toolbar={toolbar}>
      {banner}
      {notice}
      {rows.length === 0 ? (
        <Empty
          title="No rule matches"
          body="Clear the filters to see every rule in this Grafana instance."
          action={<button type="button" onClick={clear} className="switch mt-2 border-cabinet-edge bg-cabinet">Clear filters</button>}
        />
      ) : (
        <section ref={listRef} aria-label="Alert rules" className="scroll-mt-[calc(var(--head-h)+16px)] space-y-4">
          <ul className="flex flex-col gap-px overflow-clip rounded-[4px] border border-cabinet-edge bg-rail lg:hidden">
            {pg.rows.map((a) => (
              <li key={a.uid} className="face flex min-h-14 items-start gap-2.5 px-3.5 py-2.5">
                <span className="mt-[7px]"><Lamp state={a.state} /></span>
                <div className="min-w-0 flex-1">
                  <div className="font-plate text-[16px] font-medium text-text">{a.title}</div>
                  <div className="text-[13px] text-text-faint">{[a.folder, a.group].filter(Boolean).join(' / ')}</div>
                  {a.error && <div className="mt-0.5 text-[13px] text-alarm">{a.error}</div>}
                </div>
                <StateWord state={a.state} />
              </li>
            ))}
          </ul>

          <div className="cabinet hidden overflow-clip rounded-[4px] lg:block">
            <table className="w-full border-separate border-spacing-y-px bg-rail text-[14px]">
              <thead>
                <tr className="text-left text-[13px]">
                  <SortTh label="Rule" k="title" {...th} className="pl-4" />
                  <SortTh label="Folder" k="folder" {...th} />
                  <SortTh label="Group" k="group" {...th} />
                  <SortTh label="Evaluation" k="eval" {...th} align="right" />
                  <SortTh label="State" k="state" {...th} align="right" className="pr-4" />
                </tr>
              </thead>
              <tbody>
                {pg.rows.map((a) => (
                  <tr key={a.uid} className="face row-hover">
                    <td className="py-2 pl-4 pr-3">
                      <div className="flex items-center gap-2.5">
                        <Lamp state={a.state} />
                        <div className="min-w-0">
                          <div className="font-plate text-[15px] font-medium text-text">{a.title}</div>
                          {a.error && <div className="mt-0.5 text-[13px] text-alarm">{a.error}</div>}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2 text-text-dim">{a.folder || '—'}</td>
                    <td className="px-3 py-2 text-text-dim">{a.group}</td>
                    <td className="font-plate tnum px-3 py-2 text-right text-text-faint">{evaluation(a.evaluationMs)}</td>
                    <td className="py-2 pl-3 pr-4 text-right"><StateWord state={a.state} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <Pager
            {...pg}
            size={size}
            sizes={SIZES}
            noun="rules"
            onPage={(p) => { set({ page: String(p) }); scrollToList(listRef.current) }}
            onSize={(n) => set({ size: String(n), page: '1' })}
          />
        </section>
      )}
    </PageFrame>
  )
}

function StateWord({ state }: { state: string }) {
  return (
    <span className={cn(
      'shrink-0 text-[13px]',
      state === 'firing' ? 'font-semibold text-alarm'
      : state === 'paused' || state === 'pending' ? 'text-warn'
      : 'text-text-dim',
    )}>
      {LABEL[state as StateKey] ?? state}
    </span>
  )
}
