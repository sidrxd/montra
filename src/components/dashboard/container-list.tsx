'use client'

import { useMemo, useRef, type ReactNode } from 'react'
import Link from 'next/link'
import { TriangleAlert } from 'lucide-react'
import type { Container } from '@/lib/types'
import { PageFrame } from './frame'
import { Empty } from './empty'
import { FilterSelect, Pager, SearchField, Toolbar, facet, paginate, scrollToList } from './controls'
import { useUrlState } from '@/lib/url-state'

const DEFAULTS = { q: '', host: '', image: '', who: '', page: '1', size: '12' }
const SIZES = [12, 24, 48]

/** The image without its tag or digest, so every version of one image filters together. */
const imageName = (i: string) => i.split('@')[0].replace(/:[^/:]+$/, '') || i

/**
 * Containers, grouped by the host running them.
 *
 * Grouped for the same reason as URLs: the question is almost always "what is
 * running on this box", and 116 rows have no structure to scan.
 *
 * Hosts whose metrics instance is a bare address get their own flagged group.
 * That is not cosmetic: those scrape jobs never set `instance`, so several
 * machines share one label and their containers are genuinely indistinguishable.
 * Folding them in silently would imply a host identity the data does not have.
 */
export function ContainerList({
  containers, title, sub, right, banner,
}: {
  containers: Container[]
  title: string
  sub?: ReactNode
  right?: ReactNode
  banner?: ReactNode
}) {
  const [s, set] = useUrlState(DEFAULTS)
  const listRef = useRef<HTMLElement>(null)

  const hostOptions = useMemo(() => facet(containers, (c) => c.host), [containers])
  const imageOptions = useMemo(() => facet(containers, (c) => (c.image ? imageName(c.image) : null)), [containers])
  const unidentified = containers.filter((c) => c.hostUnidentified).length

  const groups = useMemo(() => {
    const needle = s.q.trim().toLowerCase()
    const m = new Map<string, Container[]>()
    for (const c of containers) {
      if (s.host && c.host !== s.host) continue
      if (s.image && imageName(c.image) !== s.image) continue
      if (s.who === 'known' && c.hostUnidentified) continue
      if (s.who === 'unknown' && !c.hostUnidentified) continue
      if (needle && ![c.name, c.image, c.host].some((v) => v.toLowerCase().includes(needle))) continue
      m.set(c.host, [...(m.get(c.host) ?? []), c])
    }
    return [...m.entries()]
      .map(([host, items]) => ({ host, items, unidentified: items[0].hostUnidentified }))
      .sort((a, b) =>
        Number(a.unidentified) - Number(b.unidentified) ||
        b.items.length - a.items.length ||
        a.host.localeCompare(b.host))
  }, [containers, s.q, s.host, s.image, s.who])

  const shown = groups.reduce((n, g) => n + g.items.length, 0)
  const size = Number(s.size) || 12
  const pg = paginate(groups, Number(s.page), size)
  const clear = () => set({ q: '', host: '', image: '', who: '', page: '1' })

  const toolbar = (
    <Toolbar
      search={<SearchField value={s.q} onChange={(q) => set({ q, page: '1' })} label="Find a container or image" placeholder="Find a container or image" />}
      filters={
        <>
          <FilterSelect label="Host" any="Host" value={s.host} onChange={(host) => set({ host, page: '1' })} options={hostOptions} />
          <FilterSelect label="Image" any="Image" value={s.image} onChange={(image) => set({ image, page: '1' })} options={imageOptions} />
          {unidentified > 0 && (
            <FilterSelect
              label="Host identity"
              any="Host identity"
              value={s.who}
              onChange={(who) => set({ who, page: '1' })}
              options={[
                { value: 'known', label: 'Identified hosts', n: containers.length - unidentified },
                { value: 'unknown', label: 'Host not identified', n: unidentified },
              ]}
            />
          )}
        </>
      }
      active={(s.host ? 1 : 0) + (s.image ? 1 : 0) + (s.who ? 1 : 0) + (s.q ? 1 : 0)}
      onClear={clear}
      status={shown === containers.length ? `${containers.length} on ${groups.length} hosts` : `${shown} of ${containers.length}`}
    />
  )

  return (
    <PageFrame title={title} sub={sub} right={right} toolbar={toolbar}>
      {banner}
      {groups.length === 0 ? (
        <Empty
          title="No container matches"
          body="No container name, image or host contains that text. Clear the filters to see them all."
          action={<button type="button" onClick={clear} className="switch mt-2 border-cabinet-edge bg-cabinet">Clear filters</button>}
        />
      ) : (
        <section ref={listRef} aria-label="Containers by host" className="scroll-mt-[calc(var(--head-h)+16px)] space-y-4">
          <div className="grid items-start gap-4 xl:grid-cols-2 2xl:grid-cols-3">
            {pg.rows.map((g) => (
              <section key={g.host} aria-label={g.host} className="cabinet overflow-clip rounded-[4px] p-[5px]">
                <header className="flex min-h-9 items-center justify-between gap-3 px-2">
                  <h2 className={['font-plate flex min-w-0 items-center gap-2 text-[16px] font-semibold', g.unidentified ? 'text-warn' : 'text-text'].join(' ')}>
                    {g.unidentified
                      ? <><TriangleAlert className="size-4 shrink-0" aria-hidden /><span className="truncate">{g.host}</span></>
                      : <Link href={`/hosts/${encodeURIComponent(g.host)}`} className="truncate hover:text-locate hover:underline">{g.host}</Link>}
                  </h2>
                  <span className="font-plate tnum shrink-0 text-[14px] text-text-faint">
                    {g.unidentified && <span className="mr-2 text-warn">Host not identified</span>}
                    {g.items.length}
                  </span>
                </header>

                {g.unidentified && (
                  <p className="mb-px bg-rail px-3 py-2.5 text-[13px] leading-relaxed text-text-dim">
                    This scrape job never set an <code className="text-text">instance</code> label, so every host using
                    the same config writes here. These containers cannot be attributed to a machine.
                  </p>
                )}

                <ul className="flex flex-col gap-px bg-rail">
                  {g.items.map((c, i) => (
                    <li key={`${g.host}/${c.name}/${i}`} className="face flex min-h-9 items-center justify-between gap-4 px-3 py-1.5">
                      <span className="font-plate min-w-0 truncate text-[15px] font-medium text-text">{c.name}</span>
                      <span className="min-w-0 truncate text-[13px] text-text-faint" title={c.image}>{c.image || '—'}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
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
