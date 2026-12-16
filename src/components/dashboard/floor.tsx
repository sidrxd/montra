'use client'

import Link from 'next/link'
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AlertRule, Host } from '@/lib/types'
import type { Uptime } from '@/lib/uptime-kuma'
import { KumaLamp, kumaRank } from './uptime-bits'
import { cn } from '@/lib/utils'
import { cloudName, failedOf, metricsLed, stateWords, UNLABELED } from '@/lib/host-state'
import { useUrlState } from '@/lib/url-state'
import { PageFrame } from './frame'
import { FilterSelect, SearchField, Toolbar, facet } from './controls'

/*
  The floor.

  One cabinet per cloud, one 1U faceplate per host. Units are racked by product
  and then by name, so a unit's position never changes with its state: a state
  change relights an LED or the diagnostic display and leaves everything else
  where it was, so the eye can return to the same spot after every reload.

  Problems are carried by light, not by position:
    metrics LED   green = reporting, red blinking = silent, empty ring = unresolved
    display       amber count of failed systemd units, hatched when not measured
    locate LED    blue, lit on the unit you are pointing at
*/

/** Units per bay before a cabinet gains a second bay alongside it. */
const BAY = 24
/** Clouds this small share one cabinet, a shelf each, instead of a cabinet each. */
const SMALL = 4

const DEFAULTS = { q: '', show: '', env: '', product: '' }

/** What the Show filter keeps lit. */
const SHOW: Record<string, (h: Host) => boolean> = {
  attention: (h) => h.reporting !== true || (failedOf(h) ?? 0) > 0,
  silent: (h) => h.reporting === false,
  unresolved: (h) => h.reporting === null,
  failed: (h) => (failedOf(h) ?? 0) > 0,
}

interface Group { key: string; name: string; hosts: Host[] }

/**
 * Filters never move a unit. A host that does not match stays in its slot and
 * goes dark, so the floor keeps its shape and the eye keeps its bearings; the
 * cabinets say how many of theirs are still lit.
 */
export function Floor({
  hosts, firing, paused, pending, alertsKnown, uptime, title, sub, right, children,
}: {
  hosts: Host[]
  firing: AlertRule[]
  paused: number
  pending: number
  alertsKnown: boolean
  uptime: Uptime
  title: string
  sub?: ReactNode
  right?: ReactNode
  children?: ReactNode
}) {
  const [s, set] = useUrlState(DEFAULTS)
  const [active, setActive] = useState<{ host: Host; x: number; y: number; flip: boolean } | null>(null)
  const floorRef = useRef<HTMLDivElement>(null)
  const product = s.product || null
  const needle = s.q.trim().toLowerCase()
  const filtering = Boolean(needle || s.show || s.env || product)

  const lit = useCallback((h: Host) => {
    if (product && h.product !== product) return false
    if (s.env && h.environment !== s.env) return false
    if (s.show && SHOW[s.show] && !SHOW[s.show](h)) return false
    if (needle && ![h.hostname, h.teleportName, h.product, h.role].some((v) => v?.toLowerCase().includes(needle))) return false
    return true
  }, [product, s.env, s.show, needle])

  const envs = useMemo(() => facet(hosts, (h) => h.environment), [hosts])
  const litCount = useMemo(() => hosts.filter(lit).length, [hosts, lit])

  const products = useMemo(() => {
    const m = new Map<string, number>()
    for (const h of hosts) if (h.product) m.set(h.product, (m.get(h.product) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  }, [hosts])

  const { big, small } = useMemo(() => {
    const m = new Map<string, Host[]>()
    for (const h of hosts) {
      const k = h.cloud || UNLABELED
      m.set(k, [...(m.get(k) ?? []), h])
    }
    const groups: Group[] = [...m.entries()].map(([key, hs]) => ({
      key,
      name: cloudName(key),
      hosts: hs.sort((a, b) =>
        (a.product ?? '~').localeCompare(b.product ?? '~') || a.hostname.localeCompare(b.hostname)),
    }))
    const order = (a: Group, b: Group) =>
      Number(a.key === UNLABELED) - Number(b.key === UNLABELED) ||
      b.hosts.length - a.hosts.length || a.name.localeCompare(b.name)
    return {
      big: groups.filter((g) => g.hosts.length > SMALL && g.key !== UNLABELED).sort(order),
      small: groups.filter((g) => g.hosts.length <= SMALL || g.key === UNLABELED).sort(order),
    }
  }, [hosts])

  const point = useCallback((h: Host, el: HTMLElement) => {
    const floor = floorRef.current
    if (!floor) return
    const f = floor.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    const width = 288
    const flip = r.right + 14 + width > f.right
    setActive({
      host: h,
      x: Math.max(0, flip ? r.left - f.left - 14 - width : r.right - f.left + 14),
      y: Math.max(0, r.top - f.top - 10),
      flip,
    })
  }, [])

  const unit = (h: Host) => {
    const f = failedOf(h)
    const here = active?.host.id === h.id
    const off = filtering && !lit(h)
    const behind = Boolean(active && !here && !off)
    return (
      <li key={h.id} className="relative">
        <Link
          href={`/hosts/${encodeURIComponent(h.hostname)}`}
          aria-label={`${h.hostname}, ${stateWords(h)}`}
          onMouseEnter={(e) => point(h, e.currentTarget)}
          onFocus={(e) => point(h, e.currentTarget)}
          onMouseLeave={() => setActive(null)}
          onBlur={() => setActive(null)}
          className={cn(
            'flex h-8 items-center gap-1.5 pl-2.5 pr-1.5 outline-offset-1 transition-[opacity,background-color] duration-150 sm:h-[19px] sm:gap-1 sm:pl-[6px] sm:pr-[2px]',
            // A unit filtered out goes dark rather than translucent: the plate
            // recedes to the rail and its lamps go out, but its silkscreen stays
            // legible, because it is still a link.
            off ? 'bg-rail' : 'face',
            here && 'bg-face-hi',
            behind && 'opacity-70',
          )}
        >
          <span className="led" data-on={off ? undefined : metricsLed(h)} data-blink={(!off && h.reporting === false) || undefined} aria-hidden />
          <span className="led" data-on={here ? 'locate' : undefined} aria-hidden />
          <span className={cn(
            'font-plate min-w-0 flex-1 truncate pl-0.5 text-[15px] font-medium leading-none tracking-[0.004em] sm:text-[13px]',
            off ? 'text-text-faint' : 'text-text',
          )}>
            {h.hostname}
          </span>
          {h.reporting === false && (
            <span
              aria-hidden
              className={cn(
                'font-plate shrink-0 rounded-[2px] px-1.5 text-[12px] font-semibold leading-[18px] sm:px-1 sm:text-[11px] sm:leading-[13px]',
                off ? 'bg-rail text-text-faint' : 'bg-alarm text-on-alarm',
              )}
            >
              silent
            </span>
          )}
          <span className="diag" data-unknown={f == null || undefined} data-off={off || undefined} aria-hidden>
            {f != null && f > 0 ? f : ''}
          </span>
        </Link>
      </li>
    )
  }

  const bays = (hs: Host[]) => {
    const n = Math.ceil(hs.length / BAY)
    const per = Math.ceil(hs.length / n)
    return Array.from({ length: n }, (_, i) => hs.slice(i * per, (i + 1) * per))
  }

  const matched = (hs: Host[]) => (filtering ? hs.filter(lit).length : null)
  const clear = () => set({ q: '', show: '', env: '', product: '' })

  const toolbar = (
    <Toolbar
      search={
        <SearchField value={s.q} onChange={(q) => set({ q })} label="Light up hosts by name" placeholder="Light up hosts by name" />
      }
      filters={
        <>
          <FilterSelect
            label="Show"
            any="Show every host"
            value={s.show}
            onChange={(show) => set({ show })}
            options={[
              { value: 'attention', label: 'Needs attention', n: hosts.filter(SHOW.attention).length },
              { value: 'failed', label: 'With failed units', n: hosts.filter(SHOW.failed).length },
              { value: 'silent', label: 'Silent', n: hosts.filter(SHOW.silent).length },
              { value: 'unresolved', label: 'Unresolved', n: hosts.filter(SHOW.unresolved).length },
            ]}
          />
          <FilterSelect label="Environment" any="Environment" value={s.env} onChange={(env) => set({ env })} options={envs} />
          {products.length > 1 && (
            <div
              role="group"
              aria-label="Light up one product"
              className="col-span-2 -mx-5 flex gap-1 overflow-x-auto px-5 pb-1 sm:order-last sm:mx-0 sm:basis-full sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0 [&>*]:shrink-0"
            >
              <ProductSwitch on={!product} onClick={() => set({ product: '' })} label="Every product" />
              {products.map(([p, n]) => (
                <ProductSwitch key={p} on={product === p} onClick={() => set({ product: product === p ? '' : p })} label={p} n={n} />
              ))}
            </div>
          )}
        </>
      }
      active={(s.show ? 1 : 0) + (s.env ? 1 : 0) + (product ? 1 : 0) + (s.q ? 1 : 0)}
      onClear={clear}
      status={filtering ? `${litCount} of ${hosts.length} lit` : `${hosts.length} hosts`}
    />
  )

  return (
    <PageFrame title={title} sub={sub} right={right} toolbar={toolbar}>
      {children}
      {filtering && litCount === 0 && (
        <p className="flex flex-wrap items-center gap-3 text-[14px] text-text-dim" role="status">
          No host on the floor matches, so every unit is dark.
          <button type="button" onClick={clear} className="switch border-cabinet-edge bg-cabinet">Clear filters</button>
        </p>
      )}

      {/* The floor is a grid of bay-wide columns sharing out whatever width the
          window has. 220px is the narrowest a column can be before the longest
          hostname (app-celery-01) loses its suffix; measured, not
          guessed. Below three columns (684px) the cabinets cannot sit side by
          side with a two-bay one, so the layout changes rather than squeezes.
          Where Firing cannot stand beside a two-bay cabinet (a laptop window
          split beside a terminal), it lies down as a strip across the top
          instead of standing alone in a row of its own. */}
      <div className="@container">
      <div ref={floorRef} className="relative grid grid-cols-1 items-start gap-x-3 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(220px,1fr))]">
        <FiringCabinet firing={firing} paused={paused} pending={pending} known={alertsKnown} uptime={uptime} />

        {big.map((g) => (
          <Cabinet key={g.key} title={g.name} count={g.hosts.length} matched={matched(g.hosts)} span={bays(g.hosts).length}>
            <div className="flex flex-col sm:grid sm:grid-cols-[repeat(auto-fit,minmax(212px,1fr))]">
              {bays(g.hosts).map((bay, i) => (
                <Bay key={i} first={i === 0}>
                  <ul className="flex flex-col gap-px">{bay.map(unit)}</ul>
                </Bay>
              ))}
            </div>
          </Cabinet>
        ))}

        {small.length > 0 && (
          <Cabinet
            title="Other clouds"
            count={small.reduce((n, g) => n + g.hosts.length, 0)}
            matched={matched(small.flatMap((g) => g.hosts))}
          >
            <Bay first>
              <div className="flex flex-col gap-px">
                {small.map((g) => (
                  <section key={g.key} aria-label={g.name}>
                    <h3 className="font-plate flex h-7 items-center justify-between bg-rail px-2.5 text-[13px] font-medium text-text-faint sm:h-[19px] sm:px-[6px] sm:text-[11.5px]">
                      <span>{g.name}</span>
                      <span className="tnum">{g.hosts.length}</span>
                    </h3>
                    <ul className="mt-px flex flex-col gap-px">{g.hosts.map(unit)}</ul>
                  </section>
                ))}
              </div>
            </Bay>
          </Cabinet>
        )}

        {active && (
          <Readout host={active.host} x={active.x} y={active.y} />
        )}
      </div>
      </div>
    </PageFrame>
  )
}

function ProductSwitch({ on, onClick, label, n }: { on: boolean; onClick: () => void; label: string; n?: number }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className="switch">
      <span className="led" data-on={on ? 'locate' : undefined} aria-hidden />
      {label}
      {n != null && <span className="tnum text-text-faint">{n}</span>}
    </button>
  )
}

// A cabinet takes one floor column per bay. Three bays only fit once the floor
// has three columns; until then a third bay wraps inside its cabinet.
const SPAN: Record<number, string> = {
  1: '',
  2: 'sm:col-span-2',
  3: 'sm:col-span-2 @min-[684px]:col-span-3',
}

function Cabinet({
  title, count, matched, children, tone, span = 1, className,
}: {
  title: string
  count: number | null
  matched?: number | null
  children: React.ReactNode
  tone?: 'alarm'
  span?: number
  className?: string
}) {
  return (
    <section aria-label={title} className={cn('cabinet w-full min-w-0 rounded-[4px] p-[5px]', SPAN[Math.min(span, 3)], className)}>
      <header className="flex h-8 items-center justify-between gap-6 px-2">
        <h2 className={cn('font-plate text-[15px] font-semibold tracking-[0.01em]', tone === 'alarm' ? 'text-alarm' : 'text-text')}>
          {title}
        </h2>
        <span className="font-plate tnum text-[13px] text-text-faint">
          {matched != null ? <><span className="text-text">{matched}</span> of {count}</> : count}
        </span>
      </header>
      {children}
    </section>
  )
}

function Bay({ children, first }: { children: React.ReactNode; first?: boolean }) {
  return (
    <div className={cn('flex min-w-0 bg-rail', !first && 'border-t border-cabinet sm:border-l sm:border-t-0')}>
      <span className="rail shrink-0" aria-hidden />
      <div className="w-full min-w-0 py-px">{children}</div>
      <span className="rail shrink-0" aria-hidden />
    </div>
  )
}

// In the strip a Firing shelf flows into columns; standing, it is one column.
const STRIP = 'flex flex-col gap-px @max-[683px]:block @max-[683px]:columns-[196px] @max-[683px]:gap-x-[3px] @max-[683px]:[&>li]:mb-px @max-[683px]:[&>li]:break-inside-avoid'

/**
 * Everything that is wrong right now, from both watchers: Uptime Kuma's
 * endpoints down from outside the pipeline, then Grafana's rules firing inside
 * it. Outside comes first: "customers cannot reach it" outranks "here is why",
 * and its shelf is short, so it stays in the first screen on a phone. Each
 * shelf answers for its own source, so one being unreadable never makes the
 * other look clean.
 */
function FiringCabinet({
  firing, paused, pending, known, uptime,
}: {
  firing: AlertRule[]
  paused: number
  pending: number
  known: boolean
  uptime: Uptime
}) {
  const kuma = uptime.state === 'ok' ? uptime.monitors : null
  const lit = (kuma ?? []).filter((m) => m.status === 'down' || m.status === 'pending').sort((a, b) => kumaRank(a.status) - kumaRank(b.status) || a.name.localeCompare(b.name))
  const down = (kuma ?? []).filter((m) => m.status === 'down').length
  const tally = (st: string) => (kuma ?? []).filter((m) => m.status === st).length
  const total = known || kuma ? (known ? firing.length : 0) + down : null

  return (
    <Cabinet
      title="Firing"
      count={total}
      tone={(known && firing.length > 0) || down > 0 ? 'alarm' : undefined}
      className="@max-[683px]:col-span-full"
    >
      <Bay first>
        <ShelfHead label="Uptime Kuma" n={kuma ? down : null} unit="down" />
        <ul className={cn('mt-px', STRIP)}>
          {uptime.state === 'unconfigured' && <Footnote href="/uptime" label="Not connected: needs an API key" />}
          {uptime.state === 'error' && <Footnote href="/uptime" label="Could not be read" led="unknown" />}
          {kuma && kuma.length === 0 && <Footnote href="/uptime" label="No monitors reported" led="unknown" />}
          {kuma && kuma.length > 0 && lit.length === 0 && <Quiet label="Every endpoint answering" />}
          {lit.map((m) => (
            <li key={m.id}>
              <Link
                href={`/uptime?status=${m.status}`}
                title={m.target || m.name}
                className="face row-hover flex h-8 items-center gap-[5px] px-2.5 sm:h-[19px] sm:px-[6px]"
              >
                <KumaLamp status={m.status} />
                <span className="font-plate min-w-0 flex-1 truncate pl-1 text-[15px] font-medium leading-none text-text sm:text-[12.5px]">{m.name}</span>
              </Link>
            </li>
          ))}
          {kuma && tally('up') > 0 && <Footnote href="/uptime" n={tally('up')} label="up" led="live" />}
          {kuma && tally('maintenance') > 0 && <Footnote href="/uptime?status=maintenance" n={tally('maintenance')} label="in maintenance" />}
        </ul>

        <ShelfHead label="Grafana rules" n={known ? firing.length : null} />
        {!known ? (
          <div className="mt-px flex flex-col bg-face">
            <span className="hatch block h-2 w-full" aria-hidden />
            <p className="px-3 py-3 text-[13.5px] leading-snug text-text-dim">
              Alert rules need a Grafana token. Set GRAFANA_TOKEN and reload.
            </p>
          </div>
        ) : (
          <ul className={cn('mt-px', STRIP)}>
            {firing.length === 0 && <Quiet label="Nothing firing" />}
            {firing.map((a) => (
              <li key={a.uid}>
                <Link
                  href="/alerts"
                  title={`${a.title} (${a.folder} / ${a.group})`}
                  className="face row-hover flex h-8 items-center gap-[5px] px-2.5 sm:h-[19px] sm:px-[6px]"
                >
                  <span className="led" data-on="alarm" aria-hidden />
                  <span className="font-plate min-w-0 flex-1 truncate pl-1 text-[15px] font-medium leading-none text-text sm:text-[12.5px]">{a.title}</span>
                </Link>
              </li>
            ))}
            {pending > 0 && <Footnote href="/alerts" n={pending} label="pending" led="warn" />}
            {paused > 0 && <Footnote href="/alerts" n={paused} label="paused, watching nothing" />}
          </ul>
        )}
      </Bay>
    </Cabinet>
  )
}

/** A shelf label inside a cabinet: the source, and how many it has lit. */
function ShelfHead({ label, n, unit }: { label: string; n: number | null; unit?: string }) {
  return (
    <h3 className="font-plate flex h-7 items-center justify-between bg-rail px-2.5 text-[13px] font-medium text-text-faint first:mt-0 mt-px sm:h-[19px] sm:px-[6px] sm:text-[11.5px]">
      <span>{label}</span>
      <span className="tnum">{n == null ? '' : unit ? `${n} ${unit}` : n}</span>
    </h3>
  )
}

function Quiet({ label }: { label: string }) {
  return (
    <li className="face flex h-8 items-center gap-[5px] px-2.5 sm:h-[19px] sm:px-[6px]">
      <span className="led" aria-hidden />
      <span className="font-plate pl-1 text-[14px] text-text-dim sm:text-[12.5px]">{label}</span>
    </li>
  )
}

function Footnote({ href, n, label, led }: { href: string; n?: number; label: string; led?: string }) {
  return (
    <li>
      <Link href={href} className="flex h-8 items-center gap-[5px] bg-rail px-2.5 text-text-faint hover:text-text sm:h-[19px] sm:px-[6px]">
        <span className={cn('led', !led && 'hatch')} data-on={led} aria-hidden />
        <span className="font-plate pl-1 text-[14px] sm:text-[12px]">
          {n != null && <span className="tnum text-text-dim">{n} </span>}
          {label}
        </span>
      </Link>
    </li>
  )
}

/** What you see when you put a torch on one unit. Informational only: the
 *  unit itself is the link, so nothing here needs to be reached by pointer. */
function Readout({ host: h, x, y }: { host: Host; x: number; y: number }) {
  const f = failedOf(h)
  const facts: [string, string | undefined][] = [
    ...(h.teleportName !== h.hostname ? [['Server label', h.teleportName] as [string, string]] : []),
    ['Environment', h.environment],
    ['Product', h.product],
    ['Role', h.role],
    ['Cloud', h.cloud ? cloudName(h.cloud) : undefined],
  ]
  return (
    <div
      role="tooltip"
      className="cabinet pointer-events-none absolute z-20 hidden w-[288px] rounded-[4px] p-3.5 md:block"
      style={{ left: x, top: y }}
    >
      <div className="flex items-center gap-2">
        <span className="led" data-on="locate" aria-hidden />
        <span className="font-plate truncate text-[16px] font-semibold text-text">{h.hostname}</span>
      </div>

      <dl className="mt-3 grid grid-cols-[88px_1fr] gap-x-3 gap-y-1 text-[13px]">
        {facts.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-text-faint">{k}</dt>
            <dd className="truncate text-text-dim">{v ?? '—'}</dd>
          </div>
        ))}
        <dt className="text-text-faint">Metrics</dt>
        <dd className={cn(
          h.reporting === true ? 'text-live' : h.reporting === false ? 'font-medium text-alarm' : 'text-text-dim',
        )}>
          {h.reporting === true ? 'Reporting' : h.reporting === false ? 'Silent' : 'Unresolved'}
        </dd>
        <dt className="text-text-faint">Failed units</dt>
        <dd className={cn('tnum', f ? 'text-warn' : 'text-text-dim')}>{f == null ? 'Not measured' : f}</dd>
        {h.metrics?.containers != null && (
          <>
            <dt className="text-text-faint">Containers</dt>
            <dd className="tnum text-text-dim">{h.metrics.containers}</dd>
          </>
        )}
        {h.metrics?.vhosts?.length ? (
          <>
            <dt className="text-text-faint">Serves</dt>
            <dd className="tnum text-text-dim">{h.metrics.vhosts.length} names</dd>
          </>
        ) : null}
      </dl>

      {h.reporting === null && (
        <p className="mt-3 border-t border-line-soft pt-2.5 text-[12.5px] leading-snug text-text-faint">
          Its OS hostname probably differs from the Teleport name, so nothing is known either way. Not an outage.
        </p>
      )}
      <p className="mt-3 border-t border-line-soft pt-2.5 text-[12.5px] text-text-faint">
        <code className="text-text-dim">tsh ssh {h.hostname}</code>
      </p>
    </div>
  )
}
