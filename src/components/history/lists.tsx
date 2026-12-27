'use client'

import { useState } from 'react'
import type { ContainerUse, FsNow } from '@/lib/history/model'
import { cn } from '@/lib/utils'
import { fmt } from './format'

const SEGMENTS = 20

/** The bench meter in a row: segments coloured by their place on the scale, as everywhere. */
function Segments({ pct, warnAt = 75, critAt = 90, label }: { pct: number; warnAt?: number; critAt?: number; label: string }) {
  const lit = Math.max(pct > 0 ? 1 : 0, Math.round((Math.min(100, pct) / 100) * SEGMENTS))
  return (
    <span className="grid h-[7px] w-full gap-[2px]" style={{ gridTemplateColumns: `repeat(${SEGMENTS}, 1fr)` }} role="img" aria-label={label}>
      {Array.from({ length: SEGMENTS }, (_, i) => {
        const at = ((i + 1) / SEGMENTS) * 100
        const c = at > critAt ? 'var(--seg-alarm)' : at > warnAt ? 'var(--seg-warn)' : 'var(--seg-live)'
        return (
          <span key={i} className="rounded-[1px]" style={i < lit
            ? { background: c, boxShadow: `0 0 3px color-mix(in srgb, ${c} 55%, transparent)` }
            : { background: 'var(--segment-off)', boxShadow: 'inset 0 0 0 1px var(--segment-edge)' }} />
        )
      })}
    </span>
  )
}

/** Every disk that holds data, fullest first after /, each against its own size. */
export function FsList({ list, empty }: { list: FsNow[]; empty: string }) {
  return (
    <section className="cabinet min-w-0 rounded-[4px] p-[5px]" aria-label="Disk space">
      <header className="flex min-h-9 items-center gap-3 px-2">
        <h3 className="font-plate text-[15px] font-semibold tracking-[0.01em] text-text">Disk space</h3>
        <span className="text-[12.5px] text-text-faint">now, per filesystem</span>
        <span className="ml-auto font-plate tnum text-[14px] text-text-faint">{list.length}</span>
      </header>
      {list.length === 0 ? (
        <div className="overflow-hidden rounded-[2px] bg-rail">
          <span className="hatch block h-2 w-full" aria-hidden />
          <p className="px-4 py-3 text-[13px] text-text-faint">{empty}</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-px bg-rail">
          {list.map((f) => {
            const used = f.size - f.avail
            const pct = (used / f.size) * 100
            const tone = pct >= 90 ? 'text-alarm' : pct >= 75 ? 'text-warn' : 'text-text'
            return (
              <li key={`${f.mount}-${f.device}`} className="face grid grid-cols-1 items-center gap-x-4 gap-y-1.5 px-3 py-2.5 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_auto]">
                <div className="min-w-0">
                  <span className="block truncate font-plate text-[14.5px] font-medium text-text" title={f.mount}>{f.mount}</span>
                  <span className="block truncate text-[12px] text-text-faint" title={f.device}>{f.fstype} · {f.device}</span>
                </div>
                <Segments pct={pct} label={`${f.mount} ${Math.round(pct)} percent full`} />
                <span className="flex items-baseline justify-end gap-2 whitespace-nowrap">
                  <span className="font-plate tnum text-[13px] text-text-dim">{fmt('bytes', used)} of {fmt('bytes', f.size)}</span>
                  <span className={cn('w-11 text-right font-plate tnum text-[16px] font-semibold', tone)}>{Math.round(pct)}%</span>
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

const SHOW = 8

/**
 * Containers by what they used over the window: a ranked list, one hue, so the long bars are
 * the story and nothing needs a colour key. Each bar is that container's share of the host.
 */
export function ContainerList({ list, cores, memTotal }: { list: ContainerUse[]; cores: number | null; memTotal: number | null }) {
  const [by, setBy] = useState<'mem' | 'cpu'>('mem')
  const [all, setAll] = useState(false)
  const sorted = [...list].sort((a, b) => ((by === 'mem' ? b.mem : b.cpu) ?? -1) - ((by === 'mem' ? a.mem : a.cpu) ?? -1))
  const rows = all ? sorted : sorted.slice(0, SHOW)
  const maxCpu = Math.max(...list.map((c) => c.cpu ?? 0), 0.0001)
  const maxMem = Math.max(...list.map((c) => c.mem ?? 0), 1)
  const bar = (v: number | null, max: number) => (
    <span className="block h-[6px] w-full overflow-hidden rounded-[1px]" style={{ background: 'var(--segment-off)', boxShadow: 'inset 0 0 0 1px var(--segment-edge)' }} aria-hidden>
      {v != null && v > 0 && <span className="block h-full rounded-[1px]" style={{ width: `${Math.max(1.5, (v / max) * 100)}%`, background: 'var(--ink-2)' }} />}
    </span>
  )
  const ofHost = (v: number | null, whole: number | null) => {
    if (v == null || !whole) return ''
    const p = (v / whole) * 100
    return p > 0 && p < 0.1 ? '<0.1% of host' : `${Math.round(p * 10) / 10}% of host`
  }

  return (
    <section className="cabinet min-w-0 rounded-[4px] p-[5px]" aria-label="Container usage">
      <header className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1">
        <h3 className="font-plate text-[15px] font-semibold tracking-[0.01em] text-text">Container usage</h3>
        <span className="text-[12.5px] text-text-faint">average over the stretch shown</span>
        <span className="ml-auto flex items-center gap-1" role="group" aria-label="Order by">
          <button type="button" className="switch h-7 px-2 text-[13px]" aria-pressed={by === 'mem'} onClick={() => setBy('mem')}>By memory</button>
          <button type="button" className="switch h-7 px-2 text-[13px]" aria-pressed={by === 'cpu'} onClick={() => setBy('cpu')}>By CPU</button>
        </span>
      </header>
      <div className="hidden grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)] gap-x-5 px-3 pb-1.5 text-[12.5px] text-text-faint md:grid">
        <span>Container</span><span>CPU, in cores</span><span>Memory</span>
      </div>
      <ul className="flex flex-col gap-px bg-rail">
        {rows.map((c) => (
          <li key={c.name} className="face grid grid-cols-1 gap-x-5 gap-y-2 px-3 py-2.5 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)] md:items-center">
            <div className="min-w-0">
              <span className="flex items-center gap-2">
                <span className="truncate font-plate text-[14.5px] font-medium text-text" title={c.name}>{c.name}</span>
                {c.memNow == null && <span className="tape">not running now</span>}
              </span>
              {c.image && <span className="block truncate text-[12px] text-text-faint" title={c.image}>{c.image}</span>}
            </div>
            <div className="min-w-0 space-y-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className="text-[12px] text-text-faint md:hidden">CPU</span>
                <span className="font-plate tnum text-[14px] text-text">{c.cpu == null ? '—' : c.cpu < 0.01 ? '<0.01' : c.cpu.toFixed(c.cpu < 10 ? 2 : 1)}</span>
                <span className="text-[12px] text-text-faint">{ofHost(c.cpu, cores)}</span>
              </span>
              {bar(c.cpu, maxCpu)}
            </div>
            <div className="min-w-0 space-y-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className="text-[12px] text-text-faint md:hidden">Memory</span>
                <span className="font-plate tnum text-[14px] text-text">{fmt('bytes', c.mem)}</span>
                <span className="text-[12px] text-text-faint">{ofHost(c.mem, memTotal)}</span>
              </span>
              {bar(c.mem, maxMem)}
            </div>
          </li>
        ))}
      </ul>
      {list.length > SHOW && (
        <div className="flex items-center justify-between px-2 pt-1.5">
          <span className="text-[12.5px] text-text-faint">Showing {rows.length} of {list.length}</span>
          <button type="button" className="switch h-7 px-2 text-[13px]" aria-pressed={all} onClick={() => setAll((v) => !v)}>
            {all ? `Top ${SHOW} only` : `Show all ${list.length}`}
          </button>
        </div>
      )}
    </section>
  )
}
