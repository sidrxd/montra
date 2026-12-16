'use client'

import { useMemo, useRef, type ReactNode } from 'react'
import Link from 'next/link'
import type { Host } from '@/lib/types'
import { PageFrame } from './frame'
import { Empty } from './empty'
import { FilterSelect, Pager, SearchField, SortTh, Toolbar, facet, nextSort, paginate, scrollToList } from './controls'
import { useUrlState } from '@/lib/url-state'
import { cloudName, failedOf, metricsLed } from '@/lib/host-state'

const DEFAULTS = {
  q: '', env: '', cloud: '', product: '', role: '', metrics: '', failed: '',
  sort: 'status', dir: 'asc', page: '1', size: '25',
}
const SIZES = [25, 50, 100]
const FILTERS = ['env', 'cloud', 'product', 'role', 'metrics', 'failed'] as const

/** Silent first, then unresolved, then reporting: the order of "what needs me". */
const statusRank = (h: Host) => (h.reporting === false ? 0 : h.reporting === null ? 1 : 2)

const SORTS: Record<string, (a: Host, b: Host) => number> = {
  host: (a, b) => a.hostname.localeCompare(b.hostname),
  env: (a, b) => (a.environment ?? '~').localeCompare(b.environment ?? '~'),
  product: (a, b) => (a.product ?? '~').localeCompare(b.product ?? '~'),
  role: (a, b) => (a.role ?? '~').localeCompare(b.role ?? '~'),
  cloud: (a, b) => cloudName(a.cloud ?? '~').localeCompare(cloudName(b.cloud ?? '~')),
  // Not measured sorts after every measured count, whichever way round.
  failed: (a, b) => (failedOf(a) ?? -1) - (failedOf(b) ?? -1),
  status: (a, b) => statusRank(a) - statusRank(b) || (failedOf(b) ?? -1) - (failedOf(a) ?? -1),
}

/**
 * The fleet as a list, for when you know what you are looking for.
 *
 * Faceted rather than nested: a host is in a cloud and an environment and a
 * product and a role at the same time, so any tree would promote one axis and
 * bury the other three. The facet values are Teleport's own labels.
 *
 * By default silent hosts sort first, then unresolved, then the rest by failed
 * units: the question asked of this list is "what is wrong". Every column sorts.
 * Each row is a faceplate with the same LED and display the floor uses.
 */
export function HostTable({
  hosts, title, sub, right, banner,
}: {
  hosts: Host[]
  title: string
  sub?: ReactNode
  right?: ReactNode
  banner?: ReactNode
}) {
  const [s, set] = useUrlState(DEFAULTS)
  const listRef = useRef<HTMLElement>(null)

  const options = useMemo(() => ({
    env: facet(hosts, (h) => h.environment),
    cloud: facet(hosts, (h) => h.cloud, cloudName),
    product: facet(hosts, (h) => h.product),
    role: facet(hosts, (h) => h.role),
    metrics: [
      { value: 'reporting', label: 'Reporting', n: hosts.filter((h) => h.reporting === true).length },
      { value: 'silent', label: 'Silent', n: hosts.filter((h) => h.reporting === false).length },
      { value: 'unresolved', label: 'Unresolved', n: hosts.filter((h) => h.reporting === null).length },
    ],
    failed: [
      { value: 'some', label: 'Has failed units', n: hosts.filter((h) => (failedOf(h) ?? 0) > 0).length },
      { value: 'none', label: 'No failed units', n: hosts.filter((h) => failedOf(h) === 0).length },
      { value: 'unknown', label: 'Not measured', n: hosts.filter((h) => failedOf(h) == null).length },
    ],
  }), [hosts])

  const rows = useMemo(() => {
    const needle = s.q.trim().toLowerCase()
    const out = hosts.filter((h) => {
      if (s.env && h.environment !== s.env) return false
      if (s.cloud && h.cloud !== s.cloud) return false
      if (s.product && h.product !== s.product) return false
      if (s.role && h.role !== s.role) return false
      if (s.metrics === 'reporting' && h.reporting !== true) return false
      if (s.metrics === 'silent' && h.reporting !== false) return false
      if (s.metrics === 'unresolved' && h.reporting !== null) return false
      const f = failedOf(h)
      if (s.failed === 'some' && !(f && f > 0)) return false
      if (s.failed === 'none' && f !== 0) return false
      if (s.failed === 'unknown' && f != null) return false
      if (!needle) return true
      return [h.hostname, h.teleportName, h.product, h.role, h.cloud && cloudName(h.cloud), h.environment]
        .some((v) => v?.toLowerCase().includes(needle))
    })
    const cmp = SORTS[s.sort] ?? SORTS.status
    const sign = s.dir === 'desc' ? -1 : 1
    return out.sort((a, b) => sign * cmp(a, b) || a.hostname.localeCompare(b.hostname))
  }, [hosts, s])

  const size = Number(s.size) || 25
  const pg = paginate(rows, Number(s.page), size)
  const active = FILTERS.filter((k) => s[k]).length
  const clear = () => set({ q: '', env: '', cloud: '', product: '', role: '', metrics: '', failed: '', page: '1' })
  const filter = (k: (typeof FILTERS)[number]) => (v: string) => set({ [k]: v, page: '1' })
  const sortBy = (k: string) => set({ ...nextSort(s, k, k === 'failed' ? 'desc' : 'asc'), page: '1' })
  const th = { sort: s.sort, dir: s.dir, onSort: sortBy }

  const toolbar = (
    <Toolbar
      search={
        <SearchField value={s.q} onChange={(q) => set({ q, page: '1' })} label="Find a host" placeholder="Find a host" />
      }
      filters={
        <>
          <FilterSelect label="Environment" any="Environment" value={s.env} onChange={filter('env')} options={options.env} />
          <FilterSelect label="Cloud" any="Cloud" value={s.cloud} onChange={filter('cloud')} options={options.cloud} />
          <FilterSelect label="Product" any="Product" value={s.product} onChange={filter('product')} options={options.product} />
          <FilterSelect label="Role" any="Role" value={s.role} onChange={filter('role')} options={options.role} />
          <FilterSelect label="Metrics" any="Metrics" value={s.metrics} onChange={filter('metrics')} options={options.metrics} />
          <FilterSelect label="Failed units" any="Failed units" value={s.failed} onChange={filter('failed')} options={options.failed} />
        </>
      }
      active={active + (s.q ? 1 : 0)}
      onClear={clear}
      status={rows.length === hosts.length ? `${hosts.length} hosts` : `${rows.length} of ${hosts.length}`}
    />
  )

  return (
    <PageFrame title={title} sub={sub} right={right} toolbar={toolbar}>
      {banner}
      {rows.length === 0 ? (
        <Empty
          title="No host matches"
          body="This estate spans eight clouds and five environments, so a narrow combination can legitimately be empty. Clear the filters to see every host."
          action={<button type="button" onClick={clear} className="switch mt-2 border-cabinet-edge bg-cabinet">Clear filters</button>}
        />
      ) : (
        <section ref={listRef} aria-label="Hosts" className="scroll-mt-[calc(var(--head-h)+16px)] space-y-4">
          {/* Phones and narrow windows: one faceplate per host, the whole plate a link. */}
          <ul className="flex flex-col gap-px overflow-clip rounded-[4px] border border-cabinet-edge bg-rail lg:hidden">
            {pg.rows.map((h) => <HostCard key={h.id} h={h} />)}
          </ul>

          <div className="cabinet hidden overflow-clip rounded-[4px] lg:block">
            <table className="w-full border-separate border-spacing-y-px bg-rail text-[14px]">
              <thead>
                <tr className="text-left text-[13px]">
                  <SortTh label="Host" k="host" {...th} className="pl-4" />
                  <SortTh label="Environment" k="env" {...th} />
                  <SortTh label="Product" k="product" {...th} />
                  <SortTh label="Role" k="role" {...th} className="hidden xl:table-cell" />
                  <SortTh label="Cloud" k="cloud" {...th} />
                  <SortTh label="Failed units" k="failed" {...th} align="right" />
                  <SortTh label="Metrics" k="status" {...th} align="right" className="pr-4" />
                </tr>
              </thead>
              <tbody>
                {pg.rows.map((h) => (
                  <tr key={h.id} className="face row-hover">
                    <td className="py-2 pl-4 pr-3">
                      <div className="flex items-center gap-2.5">
                        <span className="led" data-on={metricsLed(h)} data-blink={h.reporting === false || undefined} aria-hidden />
                        <div className="min-w-0">
                          <Link
                            href={`/hosts/${encodeURIComponent(h.hostname)}`}
                            className="font-plate text-[15px] font-medium text-text hover:text-locate hover:underline"
                          >
                            {h.hostname}
                          </Link>
                          {h.teleportName !== h.hostname && (
                            <div className="text-[13px] text-text-faint">{h.teleportName}</div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2"><Tag v={h.environment} /></td>
                    <td className="px-3 py-2"><Tag v={h.product} /></td>
                    <td className="hidden px-3 py-2 xl:table-cell"><Tag v={h.role} /></td>
                    <td className="px-3 py-2 text-text-dim">{h.cloud ? cloudName(h.cloud) : <Dash />}</td>
                    <td className="px-3 py-2 text-right"><Diag f={failedOf(h)} /></td>
                    <td className="py-2 pl-3 pr-4 text-right"><Reporting h={h} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <Pager
            {...pg}
            size={size}
            sizes={SIZES}
            noun="hosts"
            onPage={(p) => { set({ page: String(p) }); scrollToList(listRef.current) }}
            onSize={(n) => set({ size: String(n), page: '1' })}
          />
        </section>
      )}
    </PageFrame>
  )
}

function HostCard({ h }: { h: Host }) {
  return (
    <li>
      <Link
        href={`/hosts/${encodeURIComponent(h.hostname)}`}
        className="face row-hover flex min-h-14 flex-col justify-center gap-1.5 px-3.5 py-2.5"
      >
        <span className="flex items-center gap-2.5">
          <span className="led" data-on={metricsLed(h)} data-blink={h.reporting === false || undefined} aria-hidden />
          <span className="font-plate min-w-0 flex-1 truncate text-[16px] font-medium text-text">{h.hostname}</span>
          <Reporting h={h} short />
          <Diag f={failedOf(h)} />
        </span>
        <span className="flex flex-wrap items-center gap-1.5 pl-[17px]">
          {[h.environment, h.product, h.role].filter(Boolean).map((v) => <span key={v} className="tape">{v}</span>)}
          {h.cloud && <span className="text-[13px] text-text-faint">{cloudName(h.cloud)}</span>}
        </span>
      </Link>
    </li>
  )
}

function Diag({ f }: { f: number | null }) {
  return (
    <>
      <span className="diag" data-unknown={f == null || undefined} title={f == null ? 'Not measured' : undefined} aria-hidden>
        {f != null && f > 0 ? f : ''}
      </span>
      <span className="sr-only">{f == null ? 'failed units not measured' : `${f} failed units`}</span>
    </>
  )
}

function Dash() {
  return <span className="text-text-faint">—</span>
}

function Tag({ v }: { v?: string }) {
  if (!v) return <Dash />
  return <span className="tape">{v}</span>
}

/** Enrolled and reporting are different facts; the gap is what hides outages. */
function Reporting({ h, short }: { h: Host; short?: boolean }) {
  if (h.reporting === null) {
    return short ? null : (
      <span className="text-[13px] text-text-dim" title={h.reportingNote ?? 'No metrics instance matched this name'}>
        Unresolved
      </span>
    )
  }
  if (h.reporting) return short ? null : <span className="text-[13px] text-text-dim">Reporting</span>
  return <span className="text-[13px] font-semibold text-alarm" title={h.reportingNote}>Silent</span>
}
