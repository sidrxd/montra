'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, Search, SlidersHorizontal, X } from 'lucide-react'
import { cn } from '@/lib/utils'

/*
  The controls every list page shares, so search, filters, sorting and paging
  look and behave the same wherever they appear.
*/

/** Search box for the page's own list. "/" focuses it from anywhere on the page. */
export function SearchField({
  value, onChange, label, placeholder,
}: {
  value: string
  onChange: (v: string) => void
  label: string
  placeholder: string
}) {
  const ref = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t?.closest('input, textarea, select, [contenteditable="true"], dialog[open]')) return
      e.preventDefault()
      ref.current?.focus()
      ref.current?.select()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <label className="relative block w-full sm:w-64">
      <span className="sr-only">{label}</span>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-faint" aria-hidden />
      <input
        ref={ref}
        type="search"
        data-page-search
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value) { e.preventDefault(); onChange('') }
        }}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="search"
        className="field w-full pl-9 pr-10"
      />
      {value ? (
        <button
          type="button"
          onClick={() => { onChange(''); ref.current?.focus() }}
          aria-label="Clear search"
          className="absolute right-1 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-[2px] text-text-faint hover:text-text"
        >
          <X className="size-4" aria-hidden />
        </button>
      ) : (
        <kbd className="kbd pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 sm:block" aria-hidden>/</kbd>
      )}
    </label>
  )
}

export interface Option { value: string; label: string; n?: number }

/** A facet as a select. The empty option names the facet, so no extra label is needed on screen. */
export function FilterSelect({
  label, any, value, onChange, options,
}: {
  label: string
  any: string
  value: string
  onChange: (v: string) => void
  options: Option[]
}) {
  return (
    <label className="block w-full sm:w-auto">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        data-set={value !== '' || undefined}
        onChange={(e) => onChange(e.target.value)}
        className={cn('field w-full sm:w-auto', value ? 'text-text' : 'text-text-dim')}
      >
        <option value="">{any}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}{o.n != null ? ` (${o.n})` : ''}
          </option>
        ))}
      </select>
    </label>
  )
}

/** Count facet values across rows, most common first. */
export function facet<T>(rows: T[], get: (r: T) => string | undefined | null, label: (v: string) => string = (v) => v): Option[] {
  const m = new Map<string, number>()
  for (const r of rows) {
    const v = get(r)
    if (v) m.set(v, (m.get(v) ?? 0) + 1)
  }
  return [...m.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([value, n]) => ({ value, label: label(value), n }))
}

/**
 * Search, then filters, then the result count. On a phone the filters fold
 * behind one button so the pinned header stays two rows tall.
 */
export function Toolbar({
  search, filters, active, onClear, status,
}: {
  search: ReactNode
  filters?: ReactNode
  active: number
  onClear: () => void
  status: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const id = useId()

  // The open panel lives in the pinned header, so it would ride over the list.
  // Scrolling the list means the user is done choosing: fold it away.
  useEffect(() => {
    if (!open) return
    const y0 = window.scrollY
    const onScroll = () => { if (Math.abs(window.scrollY - y0) > 48) setOpen(false) }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [open])

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="min-w-0 flex-1 sm:flex-none">{search}</div>

      {filters && (
        <button
          type="button"
          className="switch sm:hidden"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
        >
          <SlidersHorizontal className="size-4" aria-hidden />
          Filters
          {active > 0 && <span className="tnum rounded-[2px] bg-locate px-1.5 text-[12px] leading-[18px] text-on-locate">{active}</span>}
        </button>
      )}

      {filters && (
        <div
          id={id}
          className={cn(
            'w-full grid-cols-2 gap-2 pb-1 sm:contents',
            open ? 'grid' : 'hidden',
          )}
        >
          {filters}
          {active > 0 && (
            <button type="button" onClick={onClear} className="switch col-span-2 justify-center sm:justify-start">
              <X className="size-4" aria-hidden /> Clear filters
            </button>
          )}
        </div>
      )}

      <p className="font-plate tnum ml-auto hidden text-[14px] text-text-faint sm:block" aria-live="polite">
        {status}
      </p>
    </div>
  )
}

export type Dir = 'asc' | 'desc'

/** A sortable column header, pinned under the page header while the table scrolls. */
export function SortTh({
  label, k, sort, dir, onSort, align = 'left', className,
}: {
  label: string
  k: string
  sort: string
  dir: string
  onSort: (k: string) => void
  align?: 'left' | 'right'
  className?: string
}) {
  const on = sort === k
  const Icon = !on ? ChevronsUpDown : dir === 'asc' ? ArrowUp : ArrowDown
  return (
    <th
      scope="col"
      aria-sort={on ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={cn('sticky top-[var(--head-h)] z-10 bg-cabinet px-3 py-1 font-medium', align === 'right' && 'text-right', className)}
    >
      <button
        type="button"
        onClick={() => onSort(k)}
        className={cn(
          '-mx-1.5 inline-flex h-8 items-center gap-1.5 rounded-[2px] px-1.5 transition-colors hover:text-text',
          on ? 'text-text' : 'text-text-faint',
          align === 'right' && 'flex-row-reverse',
        )}
      >
        {label}
        <Icon className={cn('size-3.5', !on && 'opacity-60')} aria-hidden />
      </button>
    </th>
  )
}

/** Toggle a sort: the same column flips direction, a new one starts at its natural direction. */
export function nextSort(cur: { sort: string; dir: string }, k: string, firstDir: Dir = 'asc') {
  if (cur.sort === k) return { sort: k, dir: cur.dir === 'asc' ? 'desc' : 'asc' }
  return { sort: k, dir: firstDir }
}

export function paginate<T>(rows: T[], page: number, size: number) {
  const pages = Math.max(1, Math.ceil(rows.length / size))
  const p = Math.min(Math.max(1, Number.isFinite(page) ? page : 1), pages)
  const start = (p - 1) * size
  return {
    rows: rows.slice(start, start + size),
    page: p,
    pages,
    from: rows.length ? start + 1 : 0,
    to: Math.min(rows.length, start + size),
    total: rows.length,
  }
}

/** Page numbers with gaps: 1 … 4 5 6 … 12. Never more than seven slots. */
function slots(page: number, pages: number): (number | 'gap')[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1)
  const out: (number | 'gap')[] = [1]
  const lo = Math.max(2, Math.min(page - 1, pages - 4))
  const hi = Math.min(pages - 1, Math.max(page + 1, 5))
  if (lo > 2) out.push('gap')
  for (let i = lo; i <= hi; i++) out.push(i)
  if (hi < pages - 1) out.push('gap')
  out.push(pages)
  return out
}

/**
 * Paging. Hidden entirely when everything fits on one page at the smallest
 * size, because a control that can only say "1 of 1" is noise.
 */
export function Pager({
  page, pages, from, to, total, size, sizes, noun, onPage, onSize,
}: {
  page: number
  pages: number
  from: number
  to: number
  total: number
  size: number
  sizes: number[]
  noun: string
  onPage: (p: number) => void
  onSize: (s: number) => void
}) {
  if (total <= sizes[0]) return null

  return (
    <nav aria-label={`${noun} pages`} className="flex flex-wrap items-center gap-x-4 gap-y-3 pt-1">
      <p className="tnum text-[14px] text-text-dim">
        Showing <span className="text-text">{from}–{to}</span> of {total} {noun}
      </p>

      <label className="flex items-center gap-2 text-[14px] text-text-faint">
        Per page
        <select
          value={size}
          onChange={(e) => onSize(Number(e.target.value))}
          className="field tnum w-[76px]"
        >
          {sizes.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </label>

      <div className="ml-auto flex items-center gap-1">
        <button
          type="button"
          className="switch"
          onClick={() => onPage(page - 1)}
          disabled={page <= 1}
          aria-label="Previous page"
        >
          <ChevronLeft className="size-4" aria-hidden />
          <span className="hidden sm:inline">Previous</span>
        </button>

        <span className="tnum px-2 text-[14px] text-text-dim sm:hidden">{page} of {pages}</span>

        <span className="hidden items-center gap-1 sm:flex">
          {slots(page, pages).map((s, i) =>
            s === 'gap' ? (
              <span key={`g${i}`} className="w-6 text-center text-text-faint" aria-hidden>…</span>
            ) : (
              <button
                key={s}
                type="button"
                className="switch tnum min-w-8 justify-center px-2"
                aria-current={s === page ? 'page' : undefined}
                aria-label={`Page ${s}`}
                onClick={() => onPage(s)}
              >
                {s}
              </button>
            ),
          )}
        </span>

        <button
          type="button"
          className="switch"
          onClick={() => onPage(page + 1)}
          disabled={page >= pages}
          aria-label="Next page"
        >
          <span className="hidden sm:inline">Next</span>
          <ChevronRight className="size-4" aria-hidden />
        </button>
      </div>
    </nav>
  )
}

/** After a page change from the bottom pager, bring the top of the list back into view. */
export function scrollToList(el: HTMLElement | null) {
  if (!el) return
  if (el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' })
}
