'use client'

import { useMemo, useRef, type ReactNode } from 'react'
import Link from 'next/link'
import type { ServiceUrl } from '@/lib/types'
import type { MonitorStatus } from '@/lib/uptime-kuma'
import type { ProbeResult } from '@/lib/probes'
import { KUMA_LABEL, KumaLamp, ProbeLamp, probeWord } from './uptime-bits'
import { domainOf } from '@/lib/domain'
import { PageFrame } from './frame'
import { Empty } from './empty'
import { FilterSelect, Pager, SearchField, Toolbar, facet, paginate, scrollToList } from './controls'
import { checkableName, missingNames } from '@/lib/kuma/plan'
import { useUrlState } from '@/lib/url-state'
import { cn } from '@/lib/utils'

const DEFAULTS = { q: '', host: '', tld: '', cover: '', page: '1', size: '12' }
const SIZES = [12, 24, 48]

type Cover = 'failing' | 'neither' | 'kuma' | 'probe' | 'no-kuma' | 'no-probe'

const COVER_LABEL: Record<Cover, string> = {
  failing: 'Failing a check',
  neither: 'Watched by neither',
  kuma: 'Watched by Uptime Kuma',
  probe: 'Probed by Grafana',
  'no-kuma': 'Not in Uptime Kuma',
  'no-probe': 'Not probed by Grafana',
}

/** Only the exceptions get words, so a healthy column stays quiet and a failing name says why. */
function Exceptions({ kuma, probe }: { kuma: MonitorStatus | null | undefined; probe: ProbeResult | undefined }) {
  const out: Array<{ text: string; tone: 'alarm' | 'warn' }> = []
  if (kuma === 'down') out.push({ text: 'Kuma down', tone: 'alarm' })
  if (probe && !probe.ok) out.push({ text: probe.status ? `Probe ${probe.status}` : 'No answer', tone: 'alarm' })
  const d = probe?.certDays
  if (d != null && d < 0) out.push({ text: 'Cert expired', tone: 'alarm' })
  else if (d != null && d <= 21) out.push({ text: `Cert ${d} d`, tone: d <= 7 ? 'alarm' : 'warn' })
  if (!out.length) return null
  return (
    <span className="ml-auto flex shrink-0 gap-2 pl-2" aria-hidden>
      {out.map((e) => (
        <span key={e.text} className={cn('tnum text-[13px]', e.tone === 'alarm' ? 'font-semibold text-alarm' : 'text-warn')}>{e.text}</span>
      ))}
    </span>
  )
}

/**
 * Every server_name nginx serves, grouped by the host serving it.
 *
 * Grouped rather than flat because the operational question is almost always
 * "what does this host answer for", and a bare list of names has no
 * structure to scan. Hosts are ordered by how much they serve, so the busiest
 * front doors are read first. Paging is by host, so a host's names are never
 * split across two pages.
 */
export function UrlList({
  urls, watch, probe, canAdd = false, title, sub, right, banner,
}: {
  urls: ServiceUrl[]
  /** Server name -> what Uptime Kuma last saw there. Null when Uptime Kuma is
   *  not connected, in which case nothing is marked either way: an unmarked
   *  name would otherwise read as "nobody watches this", which is not known. */
  watch?: Record<string, MonitorStatus | null> | null
  /** Server name -> Grafana's blackbox probe result. Null when the probes could
   *  not be read, under the same rule: no lamp slot at all, never a dark one. */
  probe?: Record<string, ProbeResult> | null
  /** Offer to add what Uptime Kuma does not watch. */
  canAdd?: boolean
  title: string
  sub?: ReactNode
  right?: ReactNode
  banner?: ReactNode
}) {
  const [s, set] = useUrlState(DEFAULTS)
  const listRef = useRef<HTMLElement>(null)

  const hostOptions = useMemo(() => facet(urls, (u) => u.host), [urls])
  const domainOptions = useMemo(() => facet(urls, (u) => domainOf(u.serverName)).slice(0, 40), [urls])

  // Every coverage question reduces to these two lookups. undefined = that check
  // does not watch the name; only asked when the check is connected.
  const coverTest = useMemo(() => {
    const k = (n: string) => watch?.[n.toLowerCase()]
    const p = (n: string) => probe?.[n.toLowerCase()]
    const tests: Partial<Record<Cover, (n: string) => boolean>> = {}
    if (watch || probe) tests.failing = (n) => k(n) === 'down' || p(n)?.ok === false
    if (watch && probe) tests.neither = (n) => k(n) === undefined && p(n) === undefined
    if (watch) tests.kuma = (n) => k(n) !== undefined
    if (probe) tests.probe = (n) => p(n) !== undefined
    if (watch) tests['no-kuma'] = (n) => k(n) === undefined
    if (probe) tests['no-probe'] = (n) => p(n) === undefined
    return tests
  }, [watch, probe])

  const coverOptions = useMemo(() =>
    (Object.keys(coverTest) as Cover[])
      .map((c) => ({ value: c, label: COVER_LABEL[c], n: urls.filter((u) => coverTest[c]!(u.serverName)).length }))
      .filter((o) => o.n > 0),
  [urls, coverTest])

  const groups = useMemo(() => {
    const needle = s.q.trim().toLowerCase()
    // A link saved while a check was connected must not filter on it once it is not.
    const cover = coverTest[s.cover as Cover]
    const m = new Map<string, string[]>()
    for (const u of urls) {
      if (s.host && u.host !== s.host) continue
      if (s.tld && domainOf(u.serverName) !== s.tld) continue
      if (cover && !cover(u.serverName)) continue
      if (needle && !u.serverName.toLowerCase().includes(needle) && !u.host.toLowerCase().includes(needle)) continue
      m.set(u.host, [...(m.get(u.host) ?? []), u.serverName])
    }
    return [...m.entries()]
      .map(([host, names]) => ({ host, names: names.sort() }))
      .sort((a, b) => b.names.length - a.names.length || a.host.localeCompare(b.host))
  }, [urls, coverTest, s.q, s.host, s.tld, s.cover])

  const shown = groups.reduce((n, g) => n + g.names.length, 0)
  const size = Number(s.size) || 12
  const pg = paginate(groups, Number(s.page), size)
  const clear = () => set({ q: '', host: '', tld: '', cover: '', page: '1' })
  const coverActive = Boolean(coverTest[s.cover as Cover])

  // Fewer than the Coverage filter counts: a name once however many hosts serve it, and public names only.
  const missing = useMemo(() => (canAdd && watch ? missingNames(urls, new Set(Object.keys(watch))).missing.length : 0), [canAdd, urls, watch])
  const addHref = `/uptime/add${s.host || s.tld ? `?${new URLSearchParams({ ...(s.host && { host: s.host }), ...(s.tld && { tld: s.tld }) })}` : ''}`
  // On a list of gaps each name gets its own way to be added; anywhere else that would only be noise.
  const showAdd = missing > 0 && coverActive && (s.cover === 'no-kuma' || s.cover === 'neither')

  const toolbar = (
    <Toolbar
      search={<SearchField value={s.q} onChange={(q) => set({ q, page: '1' })} label="Find a server name" placeholder="Find a server name" />}
      filters={
        <>
          <FilterSelect label="Host" any="Host" value={s.host} onChange={(host) => set({ host, page: '1' })} options={hostOptions} />
          <FilterSelect label="Domain" any="Domain" value={s.tld} onChange={(tld) => set({ tld, page: '1' })} options={domainOptions} />
          {coverOptions.length > 0 && (
            <FilterSelect label="Coverage" any="Coverage" value={coverActive ? s.cover : ''} onChange={(cover) => set({ cover, page: '1' })} options={coverOptions} />
          )}
        </>
      }
      active={(s.host ? 1 : 0) + (s.tld ? 1 : 0) + (coverActive ? 1 : 0) + (s.q ? 1 : 0)}
      onClear={clear}
      status={shown === urls.length ? `${urls.length} names on ${groups.length} hosts` : `${shown} of ${urls.length} names`}
    />
  )

  return (
    <PageFrame title={title} sub={sub} right={right} toolbar={toolbar}>
      {banner}
      {missing > 0 && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[14px] text-text-dim">
          <span><span className="tnum text-text">{missing}</span> public {missing === 1 ? 'name is' : 'names are'} not in Uptime Kuma.</span>
          <Link href={addHref} className="switch border-cabinet-edge bg-cabinet text-text">Add missing</Link>
        </p>
      )}
      {groups.length === 0 ? (
        <Empty
          title="No server name matches"
          body="No server_name or host contains that text. Clear the filters to see them all."
          action={<button type="button" onClick={clear} className="switch mt-2 border-cabinet-edge bg-cabinet">Clear filters</button>}
        />
      ) : (
        <section ref={listRef} aria-label="Server names by host" className="scroll-mt-[calc(var(--head-h)+16px)] space-y-4">
          <div className="grid items-start gap-4 xl:grid-cols-2">
            {pg.rows.map((g) => (
              <section key={g.host} aria-label={g.host} className="cabinet overflow-clip rounded-[4px] p-[5px]">
                <header className="flex min-h-9 items-center justify-between gap-3 px-2">
                  <h2 className="font-plate text-[16px] font-semibold text-text">
                    <Link href={`/hosts/${encodeURIComponent(g.host)}`} className="hover:text-locate hover:underline">{g.host}</Link>
                  </h2>
                  <span className="font-plate tnum text-[14px] text-text-faint">{g.names.length}</span>
                </header>
                <ul className="face columns-1 gap-x-8 rounded-[2px] px-3 py-2.5 text-[14px] sm:columns-2">
                  {g.names.map((n) => {
                    const st = watch ? watch[n.toLowerCase()] : undefined
                    const pr = probe ? probe[n.toLowerCase()] : undefined
                    const kumaSays = st === undefined ? 'does not watch this name' : st ? KUMA_LABEL[st] : 'no data'
                    const probeSays = pr ? probeWord(pr) : 'does not check this name'
                    return (
                      <li key={n} className="flex break-inside-avoid items-center gap-2 py-[3px] text-text-dim">
                        {(watch || probe) && (
                          <span className="flex shrink-0 items-center gap-[5px]">
                            {watch && (
                              <span className="grid w-[7px] place-items-center" title={`Uptime Kuma: ${kumaSays}`}>
                                {st === undefined ? <span className="led" aria-hidden /> : <KumaLamp status={st} />}
                              </span>
                            )}
                            {probe && (
                              <span className="grid w-[7px] place-items-center" title={`Grafana probe: ${probeSays}`}>
                                <ProbeLamp result={pr} />
                              </span>
                            )}
                          </span>
                        )}
                        <span className="min-w-0 flex-1 break-all">{n}</span>
                        <Exceptions kuma={st} probe={pr} />
                        {showAdd && checkableName(n) && (
                          <Link href={`/uptime/add?${new URLSearchParams({ q: n.toLowerCase(), pick: n.toLowerCase() })}`} aria-label={`Add ${n} to Uptime Kuma`} className="shrink-0 pl-1 text-[13px] text-locate hover:underline">Add</Link>
                        )}
                        <span className="sr-only">
                          {watch && `, Uptime Kuma: ${kumaSays}`}
                          {probe && `, Grafana probe: ${probeSays}`}
                          {pr?.certDays != null && pr.certDays <= 21 && (pr.certDays < 0 ? ', certificate expired' : `, certificate expires in ${pr.certDays} days`)}
                        </span>
                      </li>
                    )
                  })}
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
