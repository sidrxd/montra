'use client'

import { useMemo, useRef, type ReactNode } from 'react'
import Link from 'next/link'
import type { FailingUnit, FullFilesystem } from '@/lib/problems'
import { cn } from '@/lib/utils'
import { PageFrame } from './frame'
import { Empty } from './empty'
import { FilterSelect, Pager, SearchField, Toolbar, paginate, scrollToList } from './controls'
import { useUrlState } from '@/lib/url-state'

const DEFAULTS = { q: '', show: '', level: '', dpage: '1', upage: '1' }
const SIZE = 25
const SEGMENTS = 20

/**
 * What is wrong across the whole estate, rolled up.
 *
 * Every other page answers "what is this host doing". This one answers "is
 * this one machine or thirty", which is the difference between a ticket and an
 * incident: a unit failing on many hosts is invisible one host at a time.
 */
export function ProblemsView({
  units, filesystems, diskWarn, title, sub, right, banner,
}: {
  units: FailingUnit[]
  filesystems: FullFilesystem[]
  diskWarn: number
  title: string
  sub?: ReactNode
  right?: ReactNode
  banner?: ReactNode
}) {
  const [s, set] = useUrlState(DEFAULTS)
  const diskRef = useRef<HTMLElement>(null)
  const unitRef = useRef<HTMLElement>(null)
  const needle = s.q.trim().toLowerCase()

  const disks = useMemo(() => filesystems.filter((f) => {
    if (s.level === 'crit' && f.pct < 90) return false
    if (s.level === 'warn' && f.pct >= 90) return false
    return !needle || f.host.toLowerCase().includes(needle) || f.mountpoint.toLowerCase().includes(needle)
  }), [filesystems, s.level, needle])

  const unitMatch = useMemo(() => units.filter((u) =>
    !needle || u.name.toLowerCase().includes(needle) || u.hosts.some((h) => h.toLowerCase().includes(needle)),
  ), [units, needle])
  const real = unitMatch.filter((u) => !u.benign)
  const benign = unitMatch.filter((u) => u.benign)

  const showDisks = !s.show || s.show === 'disk'
  const showUnits = !s.show || s.show === 'units'
  const showBenign = !s.show || s.show === 'benign'

  const dpg = paginate(disks, Number(s.dpage), SIZE)
  const upg = paginate(real, Number(s.upage), SIZE)
  const clear = () => set({ q: '', show: '', level: '', dpage: '1', upage: '1' })
  const nothing = (!showDisks || disks.length === 0) && (!showUnits || real.length === 0) && (!showBenign || benign.length === 0)

  const toolbar = (
    <Toolbar
      search={
        <SearchField
          value={s.q}
          onChange={(q) => set({ q, dpage: '1', upage: '1' })}
          label="Find a host, unit or mount"
          placeholder="Search problems"
        />
      }
      filters={
        <>
          <FilterSelect
            label="Show"
            any="Every kind of problem"
            value={s.show}
            onChange={(show) => set({ show, dpage: '1', upage: '1' })}
            options={[
              { value: 'disk', label: 'Full filesystems', n: filesystems.length },
              { value: 'units', label: 'Failed units', n: units.filter((u) => !u.benign).length },
              { value: 'benign', label: 'Failed by design', n: units.filter((u) => u.benign).length },
            ]}
          />
          <FilterSelect
            label="Disk level"
            any={`Any disk level over ${diskWarn}%`}
            value={s.level}
            onChange={(level) => set({ level, dpage: '1' })}
            options={[
              { value: 'crit', label: '90% and above', n: filesystems.filter((f) => f.pct >= 90).length },
              { value: 'warn', label: `${diskWarn} to 89%`, n: filesystems.filter((f) => f.pct < 90).length },
            ]}
          />
        </>
      }
      active={(s.show ? 1 : 0) + (s.level ? 1 : 0) + (s.q ? 1 : 0)}
      onClear={clear}
      status={`${disks.length} filesystems, ${real.length} failing units`}
    />
  )

  return (
    <PageFrame title={title} sub={sub} right={right} toolbar={toolbar}>
      {banner}

      {nothing && (needle || s.show || s.level) && (
        <Empty
          title="Nothing matches"
          body="No full filesystem or failed unit fits these filters. Clear them to see every problem."
          action={<button type="button" onClick={clear} className="switch mt-2 border-cabinet-edge bg-cabinet">Clear filters</button>}
        />
      )}

      {showDisks && (disks.length > 0 || (!needle && !s.level)) && (
        <section ref={diskRef} aria-labelledby="disk-h" className="scroll-mt-[calc(var(--head-h)+16px)] space-y-3">
          <h2 id="disk-h" className="font-plate text-[18px] font-semibold text-text">
            Filesystems at {diskWarn}% or more
            <span className="tnum ml-2 text-[15px] font-medium text-text-faint">{disks.length}</span>
          </h2>
          {disks.length === 0 ? (
            <Empty title="Nothing above the line" body={`No filesystem is at ${diskWarn}% or more. This fills in when one is.`} />
          ) : (
            <>
              <ul className="cabinet flex flex-col gap-px overflow-clip rounded-[4px] bg-rail p-[5px]">
                {dpg.rows.map((f) => <DiskRow key={`${f.host}${f.mountpoint}`} f={f} />)}
              </ul>
              <Pager
                {...dpg}
                size={SIZE}
                sizes={[SIZE]}
                noun="filesystems"
                onPage={(p) => { set({ dpage: String(p) }); scrollToList(diskRef.current) }}
                onSize={() => {}}
              />
            </>
          )}
        </section>
      )}

      {showUnits && (real.length > 0 || !needle) && (
        <section ref={unitRef} aria-labelledby="unit-h" className="scroll-mt-[calc(var(--head-h)+16px)] space-y-3">
          <h2 id="unit-h" className="font-plate text-[18px] font-semibold text-text">
            Failed units
            <span className="tnum ml-2 text-[15px] font-medium text-text-faint">{real.length}</span>
          </h2>
          {real.length === 0 ? (
            <Empty title="No failed units" body="Nothing in the fleet is reporting a failed systemd unit." />
          ) : (
            <>
              <p className="max-w-[80ch] text-[14px] text-text-dim">Open a unit to see every host it is failing on.</p>
              <ul className="cabinet flex flex-col gap-px overflow-clip rounded-[4px] bg-rail p-[5px]">
                {upg.rows.map((u) => <UnitRow key={u.name} u={u} needle={needle} />)}
              </ul>
              <Pager
                {...upg}
                size={SIZE}
                sizes={[SIZE]}
                noun="units"
                onPage={(p) => { set({ upage: String(p) }); scrollToList(unitRef.current) }}
                onSize={() => {}}
              />
            </>
          )}
        </section>
      )}

      {showBenign && benign.length > 0 && (
        <section aria-labelledby="benign-h" className="space-y-3">
          <h2 id="benign-h" className="font-plate text-[18px] font-semibold text-text-dim">
            Failed by design
            <span className="tnum ml-2 text-[15px] font-medium text-text-faint">{benign.length}</span>
          </h2>
          <p className="max-w-[72ch] text-[14px] leading-relaxed text-text-faint">
            These fail on cloud VMs because the hardware they talk to is not there: firmware refresh, IPMI.
            Shown rather than hidden, because a failure filtered away is one a real fault can later hide behind.
          </p>
          <ul className="cabinet flex flex-col gap-px overflow-clip rounded-[4px] bg-rail p-[5px]">
            {benign.map((u) => (
              <li key={u.name} className="face flex min-h-9 items-center gap-2.5 px-3 py-1.5">
                <span className="led hatch" aria-hidden />
                <span className="font-plate min-w-0 flex-1 truncate text-[15px] text-text-dim">{u.name}</span>
                <span className="tnum text-[13px] text-text-faint">{u.hosts.length} {u.hosts.length === 1 ? 'host' : 'hosts'}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </PageFrame>
  )
}

function DiskRow({ f }: { f: FullFilesystem }) {
  const crit = f.pct >= 90
  const lit = Math.round((Math.min(100, f.pct) / 100) * SEGMENTS)
  return (
    <li className="face grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 px-3 py-2 sm:grid-cols-[minmax(0,15rem)_minmax(0,13rem)_1fr_auto]">
      <Link
        href={`/hosts/${encodeURIComponent(f.host)}`}
        className="font-plate truncate text-[15px] font-medium text-text hover:text-locate hover:underline"
      >
        {f.host}
      </Link>
      <span className={cn('tnum font-plate text-right text-[16px] font-semibold sm:order-last', crit ? 'text-alarm' : 'text-warn')}>
        {Math.round(f.pct)}%
      </span>
      <span className="truncate text-[13px] text-text-faint" title={f.mountpoint}>{f.mountpoint}</span>
      <span
        className="col-span-2 grid h-[7px] gap-[2px] sm:col-span-1"
        style={{ gridTemplateColumns: `repeat(${SEGMENTS}, 1fr)` }}
        role="img"
        aria-label={`${Math.round(f.pct)}% used`}
      >
        {Array.from({ length: SEGMENTS }, (_, i) => {
          const at = ((i + 1) / SEGMENTS) * 100
          const on = i < lit
          return (
            <span
              key={i}
              className="rounded-[1px]"
              style={{
                background: on ? (at > 90 ? 'var(--seg-alarm)' : at > 75 ? 'var(--seg-warn)' : 'var(--seg-live)') : 'var(--segment-off)',
                opacity: on ? 1 : 0.9,
              }}
            />
          )
        })}
      </span>
    </li>
  )
}

function UnitRow({ u, needle }: { u: FailingUnit; needle: string }) {
  const n = u.hosts.length
  // A search that matched a host, rather than the unit name, opens the row so the match is visible.
  const hostHit = Boolean(needle) && !u.name.toLowerCase().includes(needle)
  return (
    <li>
      <details className="group face" open={hostHit || undefined}>
        <summary className="row-hover flex min-h-10 cursor-pointer list-none items-center gap-2.5 px-3 py-1.5 [&::-webkit-details-marker]:hidden">
          <span className="led" data-on={n >= 10 ? 'alarm' : 'warn'} aria-hidden />
          <span className="font-plate min-w-0 flex-1 truncate text-[15px] font-medium text-text">{u.name}</span>
          <span className={cn('tnum text-[13px]', n >= 10 ? 'font-semibold text-alarm' : n > 1 ? 'text-warn' : 'text-text-faint')}>
            {n} {n === 1 ? 'host' : 'hosts'}
          </span>
          <span aria-hidden className="text-text-faint transition-transform group-open:rotate-90">›</span>
        </summary>
        <ul className="columns-1 gap-x-8 border-t border-line-soft bg-rail/60 px-3 py-2.5 text-[14px] sm:columns-2 lg:columns-3">
          {u.hosts.map((h) => (
            <li key={h} className="break-inside-avoid">
              <Link
                href={`/hosts/${encodeURIComponent(h)}`}
                className={cn(
                  'block py-[3px] hover:text-locate hover:underline',
                  needle && h.toLowerCase().includes(needle) ? 'text-text' : 'text-text-dim',
                )}
              >
                {h}
              </Link>
            </li>
          ))}
        </ul>
      </details>
    </li>
  )
}
