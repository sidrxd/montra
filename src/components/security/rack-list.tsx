'use client'

import { useMemo, useRef, type ReactNode } from 'react'
import { FilterSelect, Pager, SearchField, SortTh, Toolbar, nextSort, paginate, scrollToList, type Option } from '@/components/dashboard/controls'
import { Empty } from '@/components/dashboard/empty'
import { PageFrame } from '@/components/dashboard/frame'
import { useUrlState } from '@/lib/url-state'

export interface Column<T> { key: string; label: string; cell: (r: T) => ReactNode; sort?: (a: T, b: T) => number; firstDir?: 'asc' | 'desc'; className?: string }
export interface Filter<T> { key: string; label: string; options: Option[]; test: (r: T, v: string) => boolean }
type State = { q: string; sort: string; dir: string; page: string; size: string } & Record<string, string>

const SIZES = [25, 50, 100]

/** A searchable, sortable, paged list in the rack look: a table on a wide screen, one plate per row on a narrow one. */
export function RackList<T>({
  rows, columns, filters, text, id, card, defaults, noun, find, title, sub, right, above, emptyBody,
}: {
  rows: T[]
  columns: Column<T>[]
  filters: Filter<T>[]
  /** What the search looks through. */
  text: (r: T) => string
  id: (r: T) => string
  card: (r: T) => ReactNode
  /** A module-level constant: its identity keys the URL state. */
  defaults: State
  noun: string
  find: string
  title: string
  sub?: ReactNode
  right?: ReactNode
  above?: ReactNode
  /** Said when there is nothing at all, before any filter. */
  emptyBody: { title: string; body: string }
}) {
  const [s, set] = useUrlState(defaults)
  const ref = useRef<HTMLElement>(null)
  const shown = useMemo(() => {
    const q = s.q.trim().toLowerCase()
    const out = rows.filter((r) => filters.every((f) => !s[f.key] || f.test(r, s[f.key])) && (!q || text(r).toLowerCase().includes(q)))
    const cmp = columns.find((c) => c.key === s.sort)?.sort
    const sign = s.dir === 'desc' ? -1 : 1
    return cmp ? out.sort((a, b) => sign * cmp(a, b) || id(a).localeCompare(id(b))) : out
  }, [rows, columns, filters, text, id, s])
  const size = Number(s.size) || 25
  const pg = paginate(shown, Number(s.page), size)
  const patch = (p: Record<string, string>) => set({ ...p, page: '1' } as Partial<State>)
  const clear = () => patch({ q: '', ...Object.fromEntries(filters.map((f) => [f.key, ''])) })
  const th = { sort: s.sort, dir: s.dir, onSort: (k: string) => patch(nextSort(s, k, columns.find((c) => c.key === k)?.firstDir)) }

  return (
    <PageFrame
      title={title} sub={sub} right={right}
      toolbar={rows.length > 0 && (
        <Toolbar
          search={<SearchField value={s.q} onChange={(q) => patch({ q })} label={find} placeholder={find} />}
          filters={filters.map((f) => <FilterSelect key={f.key} label={f.label} any={f.label} value={s[f.key]} onChange={(v) => patch({ [f.key]: v })} options={f.options} />)}
          active={filters.filter((f) => s[f.key]).length + (s.q ? 1 : 0)}
          onClear={clear}
          status={shown.length === rows.length ? `${rows.length} ${noun}` : `${shown.length} of ${rows.length}`}
        />
      )}
    >
      {above}
      {rows.length === 0 ? <Empty {...emptyBody} /> : shown.length === 0 ? (
        <Empty title={`No ${noun} match`} body="Nothing fits these filters together. Clear them to see everything again." action={<button type="button" onClick={clear} className="switch mt-2 border-cabinet-edge bg-cabinet">Clear filters</button>} />
      ) : (
        <section ref={ref} aria-label={title} className="scroll-mt-[calc(var(--head-h)+16px)] space-y-4">
          <ul className="flex flex-col gap-px overflow-clip rounded-[4px] border border-cabinet-edge bg-rail lg:hidden">
            {pg.rows.map((r) => <li key={id(r)} className="face px-3.5 py-3">{card(r)}</li>)}
          </ul>
          <div className="cabinet hidden overflow-clip rounded-[4px] lg:block">
            <table className="w-full border-separate border-spacing-y-px bg-rail text-[14px]">
              <thead>
                <tr className="text-left text-[13px]">
                  {columns.map((c) => c.sort
                    ? <SortTh key={c.key} label={c.label} k={c.key} {...th} className={c.className} />
                    : <th key={c.key} scope="col" className={`sticky top-[var(--head-h)] z-10 bg-cabinet px-3 py-1 font-medium text-text-dim ${c.className ?? ''}`}>{c.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {pg.rows.map((r) => (
                  <tr key={id(r)} className="face row-hover align-top">
                    {columns.map((c) => <td key={c.key} className={`px-3 py-2.5 ${c.className ?? ''}`}>{c.cell(r)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager {...pg} size={size} sizes={SIZES} noun={noun} onPage={(p) => { set({ page: String(p) } as Partial<State>); scrollToList(ref.current) }} onSize={(n) => patch({ size: String(n) })} />
        </section>
      )}
    </PageFrame>
  )
}
