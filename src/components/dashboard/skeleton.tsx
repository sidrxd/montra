import type { ReactNode } from 'react'
import { PageFrame, type Crumb } from './frame'
import { StatRow } from './stat'

/*
  What a page shows until its sources answer: everything already known is real
  (title, description, section menu, the names of the figures) and only what is
  still being read is a blanking plate, at the size it will have. So nothing
  moves when the answer arrives, and every menu works meanwhile.

  Plates fade in turn, top to bottom (globals.css, .blank and .ghost), so a page
  that is reading never looks like one that has stopped. The sidebar is not
  here: it belongs to the layout and stays as it is.
*/

const delay = (i: number) => ({ '--i': i }) as React.CSSProperties

/** Which source is being asked. Sits where the read time and Refresh will be. */
export function Reading({ what }: { what: string }) {
  return (
    <span role="status" className="flex h-8 items-center gap-2 text-[13px] text-text-dim">
      <span className="led" data-on="locate" data-blink aria-hidden />
      <span className="max-sm:sr-only">Reading {what}</span>
    </span>
  )
}

/** A line of text still to come. */
export function Ghost({ className = 'h-3 w-40', i = 0 }: { className?: string; i?: number }) {
  return <span className={`ghost ${className}`} style={delay(i)} aria-hidden />
}

/** A description that states figures, so it cannot be written yet. */
export const GhostSub = () => <span className="flex h-[23px] items-center"><Ghost className="h-3 w-full max-w-[420px]" /></span>

/** The search and the filters by name, not usable yet: their choices come with the list. */
function GhostToolbar({ filters }: { filters: string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-2 opacity-50" aria-hidden>
      <span className="field block w-full sm:w-64" />
      {filters.map((f) => <span key={f} className="field hidden min-w-[148px] items-center px-3 text-text-dim sm:flex">{f}</span>)}
    </div>
  )
}

/** The figures' names, with the figures still to come. */
export function GhostStats({ labels, cols }: { labels: string[]; cols?: 4 | 6 }) {
  return (
    <StatRow cols={cols}>
      {labels.map((l, i) => (
        <div key={l} className="flex min-w-0 flex-col gap-2 px-4 py-3.5">
          <span className="text-[13px] text-text-dim">{l}</span>
          <Ghost className="h-[26px] w-14" i={i} />
          <Ghost className="my-[2px] h-[11px] w-24 max-w-full" i={i} />
        </div>
      ))}
    </StatRow>
  )
}

export function GhostRows({ n = 12 }: { n?: number }) {
  return (
    <div className="cabinet overflow-clip rounded-[4px] p-[5px]" aria-hidden>
      <div className="flex flex-col gap-px bg-rail">
        {Array.from({ length: n }, (_, i) => <span key={i} className="blank block h-14 lg:h-11" style={delay(i)} />)}
      </div>
    </div>
  )
}

/** Titled cabinets: name the titles that are certain to be there, or say how many. */
export function GhostCabs({ titles, n = 2, lines = 3 }: { titles?: string[]; n?: number; lines?: number }) {
  const list: (string | null)[] = titles ?? Array.from({ length: n }, () => null)
  return list.map((t, k) => (
    <section key={k} className="cabinet rounded-[4px] p-[5px]">
      <div className="face rounded-[2px] px-5 pb-5 pt-4">
        <div className="flex h-[27px] items-center">
          {t ? <p className="font-plate text-[18px] font-semibold text-text">{t}</p> : <Ghost className="h-4 w-44" i={k * 2} />}
        </div>
        <div className="mt-3 space-y-3 py-1">
          {Array.from({ length: lines }, (_, i) => <Ghost key={i} className={`h-3 ${['w-full', 'w-5/6', 'w-2/3'][i % 3]}`} i={k * 2 + i + 1} />)}
        </div>
      </div>
    </section>
  ))
}

/** A page still being read: its real header, and `children` for the plates. */
export function PageSkeleton({ title, crumbs, sub, what = 'Teleport and Grafana', filters, toolbar, children }: {
  title: ReactNode
  crumbs?: Crumb[]
  sub?: ReactNode
  /** The sources being asked, in words. */
  what?: string
  /** The page's header carries a search and these filters. */
  filters?: string[]
  /** What the header carries under those. */
  toolbar?: ReactNode
  children: ReactNode
}) {
  return (
    <PageFrame title={title} crumbs={crumbs} sub={sub} right={<Reading what={what} />} toolbar={filters && <><GhostToolbar filters={filters} />{toolbar}</>}>
      {children}
    </PageFrame>
  )
}

/** A page that is one searchable list. */
export function ListSkeleton({ stats, cols, nav, rows, ...page }: Omit<Parameters<typeof PageSkeleton>[0], 'children' | 'toolbar'> & {
  filters: string[]
  /** The section menu, already usable. */
  nav?: ReactNode
  stats?: string[]
  cols?: 4 | 6
  rows?: number
}) {
  return (
    <PageSkeleton {...page}>
      {nav}
      {stats && <GhostStats labels={stats} cols={cols} />}
      <GhostRows n={rows} />
    </PageSkeleton>
  )
}

/** The floor: empty cabinets where the clouds will stand. */
export function FloorSkeleton() {
  const cab = (k: number, bays: number[], span = '') => (
    <div className={`cabinet w-full min-w-0 rounded-[4px] p-[5px] ${span}`}>
      <div className="flex h-8 items-center px-2"><Ghost className="h-3 w-20" i={k} /></div>
      <div className="flex flex-col sm:grid sm:grid-cols-[repeat(auto-fit,minmax(212px,1fr))]">
        {bays.map((n, i) => (
          <div key={i} className="flex bg-rail">
            <span className="rail" />
            <div className="flex w-full flex-col gap-px py-px">
              {Array.from({ length: n }, (_, j) => <span key={j} className="blank block h-8 sm:h-[19px]" style={delay(k + j / 2)} />)}
            </div>
            <span className="rail" />
          </div>
        ))}
      </div>
    </div>
  )
  return (
    <PageSkeleton title="Reading the floor" sub={<GhostSub />} filters={['Show every host', 'Environment']} toolbar={<div className="mt-2 h-8 max-sm:hidden" />}>
      <div className="@container">
        <div className="grid grid-cols-1 items-start gap-x-3 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(220px,1fr))]">
          {cab(0, [10], '@max-[683px]:col-span-full')}
          {cab(1, [23, 22], 'sm:col-span-2')}
          {cab(3, [19])}
          {cab(4, [14])}
        </div>
      </div>
    </PageSkeleton>
  )
}
