'use client'

import { useCallback, useMemo, useState } from 'react'
import {
  busyAt, DEFAULT_RANGE, integrate, mean, peak, pointCount, RANGE_KEYS, RANGES, slope, sumDevices, timeAbove,
  type HostHistory, type RangeKey, type Vals,
} from '@/lib/history/model'
import { writeParams } from '@/lib/url-state'
import { cn } from '@/lib/utils'
import { BenchContext, timeAt, type Bench } from './bench'
import { dmhm, duration, fmt, hm } from './format'
import { ContainerList, FsList } from './lists'
import { Ring, type Part } from './ring'
import { Figure, StripGroup, TimeChart, type Trace } from './time-chart'

export type Selection = { range: RangeKey; from?: number; to?: number }

const LIMITS = { warnAt: 75, critAt: 90 }
const LIMIT_REFS = [{ value: 75, label: '75%' }, { value: 90, label: '90%' }]
const NET_HALVES: [string, string] = ['In', 'Out']
const IO_HALVES: [string, string] = ['Read', 'Written']
const tone = (v: number | null | undefined) => (v == null ? undefined : v >= LIMITS.critAt ? 'alarm' : v >= LIMITS.warnAt ? 'warn' : undefined)

/**
 * The bench's instruments: one row of controls, then every display on the same window, the same
 * crosshair and the same zoom. Filters scope everything below them, so the figures always agree.
 *
 * The first window arrives with the page; switching range or zooming reads the history API and
 * holds the old drawing, dimmed, until the new one lands. Nothing jumps and nothing flashes.
 */
export function HistoryPanel({ instance, initial, initialError, initialSel }: {
  instance: string
  initial: HostHistory | null
  initialError: string | null
  initialSel: Selection
}) {
  const [data, setData] = useState<HostHistory | null>(initial)
  const [error, setError] = useState<string | null>(initialError)
  const [sel, setSel] = useState<Selection>(initialSel)
  // The selection the drawing on screen belongs to. A read that fails goes back to it, so the
  // switches and the address bar never claim a window the displays are not showing.
  const [shownSel, setShownSel] = useState<Selection>(initialSel)
  const [busy, setBusy] = useState(false)
  const [hover, setHover] = useState<number | null>(null)
  // The read in flight, so a newer choice cancels an older one. Only handlers touch it.
  const [inflight] = useState(() => {
    let current: AbortController | null = null
    return { next() { current?.abort(); current = new AbortController(); return current } }
  })

  // A page refresh (the Refresh switch, or its polling) re-reads the window on the server. While a
  // newer read of our own is in flight, the refresh is older than what the operator asked for.
  const [seen, setSeen] = useState(initial)
  if (initial !== seen) {
    setSeen(initial)
    if (initial && !busy) { setData(initial); setError(null) }
  }

  const load = useCallback(async (next: Selection, back: Selection) => {
    const ac = inflight.next()
    setSel(next)
    setBusy(true)
    setHover(null)
    const qs = new URLSearchParams({ instance })
    if (next.from != null && next.to != null) { qs.set('from', String(next.from)); qs.set('to', String(next.to)) }
    else qs.set('range', next.range)
    writeParams(paramsOf(next))
    const fail = (why: string) => { setError(why); setSel(back); writeParams(paramsOf(back)) }
    try {
      const res = await fetch(`/api/history?${qs}`, { signal: ac.signal, cache: 'no-store' })
      const body = await res.json().catch(() => null)
      if (ac.signal.aborted) return
      if (!res.ok || !body) fail(body?.error ?? `The history could not be read (${res.status}).`)
      else { setData(body as HostHistory); setShownSel(next); setError(null) }
    } catch {
      if (!ac.signal.aborted) fail('The history could not be read. Check the connection and try again.')
    } finally {
      if (!ac.signal.aborted) setBusy(false)
    }
  }, [instance, inflight])

  const zoomTo = useCallback((from: number, to: number) => {
    void load({ range: sel.range, from: Math.floor(from), to: Math.ceil(to) }, shownSel)
  }, [load, sel.range, shownSel])
  const n = data ? pointCount(data.window) : 0
  const window_ = data?.window
  const bench = useMemo<Bench | null>(
    () => (window_ ? { w: window_, n, hover, setHover, zoom: zoomTo } : null),
    [window_, n, hover, zoomTo],
  )

  const zoomed = sel.from != null

  return (
    <section aria-labelledby="history-title" className="space-y-5">
      <Toolbar
        sel={sel} zoomed={zoomed} busy={busy} error={error} data={data}
        onRange={(r) => void load({ range: r }, shownSel)}
        onUnzoom={() => void load({ range: sel.range }, shownSel)}
      />
      {!data || bench == null ? (
        <div className="cabinet rounded-[4px] p-[5px]">
          <div className="overflow-hidden rounded-[2px] bg-rail">
            <span className="hatch block h-2 w-full" aria-hidden />
            <p className="px-5 py-4 text-[14px] text-text-dim">{error ?? 'No history could be read for this host.'}</p>
          </div>
        </div>
      ) : (
        <BenchContext.Provider value={bench}>
          <div className={cn('space-y-5 transition-opacity duration-200', busy && 'opacity-55')} aria-busy={busy}>
            <Instruments d={data} />
          </div>
        </BenchContext.Provider>
      )}
    </section>
  )
}

function paramsOf(s: Selection): Record<string, string | null> {
  return {
    range: s.range === DEFAULT_RANGE ? null : s.range,
    from: s.from != null ? String(s.from) : null,
    to: s.to != null ? String(s.to) : null,
  }
}

function Toolbar({ sel, zoomed, busy, error, data, onRange, onUnzoom }: {
  sel: Selection; zoomed: boolean; busy: boolean; error: string | null; data: HostHistory | null
  onRange: (r: RangeKey) => void; onUnzoom: () => void
}) {
  const w = data?.window
  const span = w ? `${dmhm(w.start)} – ${dmhm(w.end)} UTC` : ''
  // At a 60 s step each point still averages two scrapes: a rate needs two readings.
  const res = w ? (w.step <= 60 ? '2 min averages, every minute' : `${duration(w.step)} averages`) : ''
  return (
    <div className="cabinet sticky z-20 rounded-[4px] p-[5px]" style={{ top: 'calc(var(--head-h) + 8px)' }}>
      <div className="face flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[2px] px-3 py-2">
        <h2 id="history-title" className="font-plate text-[18px] font-semibold text-text">History</h2>
        <div role="group" aria-label="Range" className="flex flex-wrap items-center gap-1">
          {RANGE_KEYS.map((r) => (
            <button key={r} type="button" className="switch h-8 px-2.5 tnum" aria-pressed={!zoomed && sel.range === r} onClick={() => onRange(r)}>
              {RANGES[r].label}
            </button>
          ))}
        </div>
        {zoomed && (
          <button type="button" className="switch h-8 border-cabinet-edge bg-cabinet text-text" onClick={onUnzoom}>
            Back to {RANGES[sel.range].label}
          </button>
        )}
        <p className="min-w-0 text-[13px] leading-snug text-text-faint">
          {zoomed && <span className="text-text-dim">Zoomed in: </span>}
          <span className="font-plate tnum">{span}</span>{res && <>, {res}</>}
        </p>
        <p className="ml-auto flex items-center gap-2 text-[13px]" role="status">
          {busy ? (
            <><span className="led" data-on="locate" data-blink aria-hidden /><span className="text-text-dim">Reading</span></>
          ) : error && data ? (
            <><span className="led" data-on="alarm" aria-hidden /><span className="text-alarm">{error}</span></>
          ) : (
            <span className="hidden text-text-faint xl:inline">Drag across a chart to zoom in</span>
          )}
        </p>
      </div>
    </div>
  )
}

/** "Peak 94% at 12 Dec 03:12, average 41%" for a series. */
function peakLine(v: Vals, env: Vals | null, unit: 'pct' | 'load', w: HostHistory['window']): string {
  const p = peak(env ?? v)
  const m = mean(v)
  if (!p) return ''
  return `Peak ${fmt(unit, p.value)} at ${dmhm(timeAt(w, p.i))}, average ${fmt(unit, m)}`
}

function Instruments({ d }: { d: HostHistory }) {
  const w = d.window
  const n = pointCount(w)
  const cores = d.cores
  const memGb = d.memTotal ? fmt('bytes', d.memTotal) : null

  const c = useMemo(() => {
    const busy = Array.from({ length: n }, (_, i) => busyAt(d.cpuModes, i))
    const mode = (names: string[]) => Array.from({ length: n }, (_, i) => {
      let s: number | null = null
      for (const m of names) { const v = d.cpuModes[m]?.[i]; if (v != null) s = (s ?? 0) + v }
      return s
    })
    const cpuParts = {
      user: mode(['user', 'nice']), system: mode(['system', 'irq', 'softirq']),
      iowait: mode(['iowait']), steal: mode(['steal']),
    }
    const rx = sumDevices(d.netRx, n), tx = sumDevices(d.netTx, n)
    const rd = sumDevices(d.diskRead, n), wr = sumDevices(d.diskWrite, n)
    const rootPct = d.rootSize ? d.rootUsed.map((v) => (v == null ? null : (v / d.rootSize!) * 100)) : d.rootUsed.map(() => null)
    return { busy, cpuParts, rx, tx, rd, wr, rootPct }
  }, [d, n])

  const cpuTraces: Trace[] = useMemo(() => [{ key: 'busy', label: 'Busy', values: c.busy, scale: true, envelope: d.cpuBusyMax }], [c, d])
  const memTraces: Trace[] = useMemo(() => [{ key: 'used', label: 'Used', values: d.memUsed, scale: true, envelope: d.memUsedMax }], [d])
  const netTraces: Trace[] = useMemo(() => [
    { key: 'rx', label: 'In', values: c.rx, ink: 1 },
    { key: 'tx', label: 'Out', values: c.tx, ink: 2, down: true },
  ], [c])
  const ioTraces: Trace[] = useMemo(() => [
    { key: 'read', label: 'Read', values: c.rd, ink: 1 },
    { key: 'write', label: 'Written', values: c.wr, ink: 2, down: true },
  ], [c])
  const loadTraces: Trace[] = useMemo(() => [
    { key: 'l1', label: '1 min', values: d.load1, ink: 1, envelope: d.load1Max },
    { key: 'l15', label: '15 min', values: d.load15, ink: 3, bare: true },
  ], [d])
  const rootTraces: Trace[] = useMemo(() => [{ key: 'root', label: 'Used', values: c.rootPct, scale: true }], [c])
  const psi = useMemo(() => [
    { title: 'CPU', traces: [{ key: 'psi-cpu', label: 'waiting', values: d.psiCpu, ink: 1 as const }] },
    { title: 'Memory', traces: [{ key: 'psi-mem', label: 'waiting', values: d.psiMemory, ink: 1 as const }] },
    { title: 'Disk I/O', traces: [{ key: 'psi-io', label: 'waiting', values: d.psiIo, ink: 1 as const }] },
  ], [d])
  const activity = useMemo(() => [
    { title: 'TCP connections', sub: 'established', traces: [{ key: 'tcp', label: 'established', values: d.tcp, ink: 1 as const }] },
    { title: 'Processes', sub: 'running', traces: [{ key: 'procs', label: 'running', values: d.procs, ink: 1 as const }] },
  ], [d])

  const cpuRefs = LIMIT_REFS
  const loadRefs = useMemo(() => (cores ? [{ value: cores, label: `${cores} cores` }] : undefined), [cores])
  // When reads failed, an empty display says so; it never claims the host reports nothing.
  const failed = d.errors.length > 0
  const none = (reported: string) => (failed ? 'This could not be read from the metrics store.' : reported)
  const psiMax = Math.max(1, ...[d.psiCpu, d.psiMemory, d.psiIo].map((v) => peak(v)?.value ?? 0))

  // Captions: what the stretch says, in words, so the exception is read without hovering.
  const above = (v: Vals, level: number) => timeAbove(v, level, w.step)
  const cpuHot = above(c.busy, LIMITS.critAt), cpuWarm = above(c.busy, LIMITS.warnAt)
  const memHot = above(d.memUsed, LIMITS.critAt)
  const rxTot = integrate(c.rx, w.step), txTot = integrate(c.tx, w.step)
  const rdTot = integrate(c.rd, w.step), wrTot = integrate(c.wr, w.step)
  const busiest = Object.entries(d.diskBusy).map(([dev, v]) => ({ dev, p: peak(v) })).filter((x) => x.p).sort((a, b) => b.p!.value - a.p!.value)[0]
  const swapPeak = peak(d.swapUsed)
  const loadOver = cores ? above(d.load1, cores) : 0

  const rootSlope = slope(d.rootUsed, w.step)
  const rootNow = [...d.rootUsed].reverse().find((v) => v != null) ?? null
  let growth = ''
  if (w.end - w.start < 86400) growth = 'Pick 7 d or 30 d to see how fast it is filling.'
  else if (rootSlope == null) growth = ''
  else if (rootSlope * 86400 < 50 * 1024 ** 2) growth = 'Not growing over this stretch.'
  else {
    const perDay = rootSlope * 86400
    const left = d.rootSize && rootNow != null ? d.rootSize - rootNow : null
    const days = left != null ? left / perDay : null
    growth = `Growing ${fmt('bytes', perDay)} a day over this stretch${days != null ? `; full in about ${days < 2 ? duration(days * 86400) : `${Math.round(days)} days`} at that rate` : ''}.`
  }

  return (
    <>
      {failed && (
        <div className="cabinet rounded-[4px] p-[5px]" role="status">
          <div className="face flex items-start gap-2.5 rounded-[2px] px-4 py-3">
            <span className="led mt-[6px]" data-on="warn" aria-hidden />
            <div className="min-w-0 text-[13.5px] leading-relaxed text-text-dim">
              <p className="font-plate text-[15px] font-semibold text-text">Part of this history could not be read</p>
              <p>What is drawn is real; a display that says it could not be read is missing, not empty. {[...new Set(d.errors)].join(' ')}</p>
            </div>
          </div>
        </div>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <TimeChart
          title="CPU" sub={cores ? `% busy, of ${cores} cores` : '% busy'} unit="pct" yMax={100} traces={cpuTraces}
          limits={LIMITS} refs={cpuRefs}
          readout={(i) => <Figure tone={tone(c.busy[i])}>{fmt('pct', c.busy[i])}</Figure>}
          extra={(i) => ([
            ['User', fmt('pct', c.cpuParts.user[i])], ['System', fmt('pct', c.cpuParts.system[i])],
            ['I/O wait', fmt('pct', c.cpuParts.iowait[i])], ['Steal', fmt('pct', c.cpuParts.steal[i])],
          ])}
          caption={[peakLine(c.busy, d.cpuBusyMax, 'pct', w), cpuHot ? `${duration(cpuHot)} at 90% or more` : cpuWarm ? `${duration(cpuWarm)} at 75% or more` : ''].filter(Boolean).join('. ')}
          empty={none('This host reports no CPU time.')}
        />
        <TimeChart
          title="Memory" sub={memGb ? `% in use, of ${memGb}` : '% in use'} unit="pct" yMax={100} traces={memTraces}
          limits={LIMITS} refs={LIMIT_REFS}
          readout={(i) => <Figure tone={tone(d.memUsed[i])}>{fmt('pct', d.memUsed[i])}</Figure>}
          extra={(i) => [
            ['In use', d.memTotal && d.memUsed[i] != null ? fmt('bytes', (d.memUsed[i]! / 100) * d.memTotal) : '—'],
            ['Swap in use', fmt('bytes', d.swapUsed[i])],
          ]}
          caption={[peakLine(d.memUsed, d.memUsedMax, 'pct', w), memHot ? `${duration(memHot)} at 90% or more` : '', swapPeak && swapPeak.value > 0 ? `swap peaked at ${fmt('bytes', swapPeak.value)}` : ''].filter(Boolean).join('. ')}
          empty={none('This host reports no memory figures.')}
        />
        <TimeChart
          title="Network" sub="physical interfaces" unit="bitsps" mirrored halves={NET_HALVES} traces={netTraces}
          readout={(i) => <span className="font-plate tnum text-[15px] text-text"><span className="text-text-faint">In</span> {fmt('bitsps', c.rx[i])} <span className="text-text-faint">Out</span> {fmt('bitsps', c.tx[i])}</span>}
          extra={(i) => Object.keys(d.netRx).sort().map((dev) => [dev, `${fmt('bitsps', d.netRx[dev]?.[i])} in, ${fmt('bitsps', d.netTx[dev]?.[i])} out`] as [string, string])}
          caption={rxTot != null ? `Received ${fmt('bytes', rxTot)}, sent ${fmt('bytes', txTot)} in this stretch` : undefined}
          empty={none('No physical network interface reported traffic.')}
        />
        <TimeChart
          title="Disk I/O" sub="whole disks" unit="bytesps" mirrored halves={IO_HALVES} traces={ioTraces}
          readout={(i) => <span className="font-plate tnum text-[15px] text-text"><span className="text-text-faint">Read</span> {fmt('bytesps', c.rd[i])} <span className="text-text-faint">Write</span> {fmt('bytesps', c.wr[i])}</span>}
          extra={(i) => Object.keys(d.diskBusy).sort().map((dev) => [`${dev} busy`, fmt('pct', d.diskBusy[dev]?.[i])] as [string, string])}
          caption={[rdTot != null ? `Read ${fmt('bytes', rdTot)}, wrote ${fmt('bytes', wrTot)}` : '', busiest?.p ? `${busiest.dev} was busiest, ${fmt('pct', Math.min(100, busiest.p.value))} of the time at its peak` : ''].filter(Boolean).join('. ')}
          empty={none('No disk reported reads or writes.')}
        />
        <TimeChart
          title="Load" sub="tasks running or waiting" unit="load" traces={loadTraces} refs={loadRefs} legend
          readout={(i) => <Figure>{fmt('load', d.load1[i])}</Figure>}
          caption={[peakLine(d.load1, d.load1Max, 'load', w), loadOver ? `above ${cores} for ${duration(loadOver)}` : ''].filter(Boolean).join('. ')}
          empty={none('This host reports no load average.')}
        />
        <TimeChart
          title="Root disk" sub={d.rootSize ? `% full, of ${fmt('bytes', d.rootSize)}` : '% full'} unit="pct" yMax={100} traces={rootTraces}
          limits={LIMITS} refs={LIMIT_REFS}
          readout={(i) => <Figure tone={tone(c.rootPct[i])}>{fmt('pct', c.rootPct[i])}</Figure>}
          extra={(i) => [['Used', fmt('bytes', d.rootUsed[i])]]}
          caption={growth || undefined}
          empty={none('This host reports no figures for /.')}
        />
        <StripGroup
          title="Pressure" sub="% of time work was waiting" unit="pct" strips={psi} sharedMax={psiMax}
          caption="From the kernel's pressure stall figures. A few percent is normal; a sustained rise means work is queueing for that resource."
        />
        <StripGroup title="Activity" unit="count" strips={activity} />
      </div>

      <Breakdown d={d} c={c} />
    </>
  )
}

function Breakdown({ d, c }: { d: HostHistory; c: { cpuParts: Record<'user' | 'system' | 'iowait' | 'steal', Vals>; busy: Vals } }) {
  const w = d.window
  const cores = d.cores
  const failed = d.errors.length > 0
  const none = (reported: string) => (failed ? 'This could not be read from the metrics store.' : reported)
  const user = mean(c.cpuParts.user), system = mean(c.cpuParts.system), iowait = mean(c.cpuParts.iowait), steal = mean(c.cpuParts.steal)
  const busyAvg = mean(c.busy)
  const idleRead = mean(d.cpuModes.idle ?? [])
  const idle = idleRead ?? Math.max(0, 100 - (user ?? 0) - (system ?? 0) - (iowait ?? 0) - (steal ?? 0))
  const asCores = (pct: number) => {
    if (!cores) return fmt('pct', pct)
    const k = (pct / 100) * cores
    return k === 0 ? '0 cores' : k < 0.01 ? '<0.01 cores' : `${k.toFixed(k < 10 ? 2 : 1)} cores`
  }
  // A mode the host does not report is left out of the ring, not drawn as zero.
  const cpuParts: Part[] = busyAvg == null ? [] : ([
    user != null && { key: 'user', label: 'User programs', value: user, ink: 1 },
    system != null && { key: 'system', label: 'Kernel and interrupts', value: system, ink: 2 },
    iowait != null && { key: 'iowait', label: 'Waiting on disk', value: iowait, ink: 3, flag: iowait >= 10 ? 'high' : undefined },
    steal != null && { key: 'steal', label: 'Taken by the hypervisor', value: steal, ink: 4, flag: steal >= 5 ? 'high' : undefined },
    { key: 'idle', label: 'Idle', value: idle, ink: 0 },
  ].filter(Boolean) as Part[])

  const mn = d.memNow
  const memParts: Part[] = mn ? [
    { key: 'programs', label: 'Programs', value: Math.max(0, mn.total - mn.available), ink: 1 },
    { key: 'cache', label: 'Cache it can give back', value: Math.max(0, mn.available - mn.free), ink: 2 },
    { key: 'free', label: 'Free', value: Math.max(0, mn.free), ink: 0 },
  ] : []
  const memPct = mn ? ((mn.total - mn.available) / mn.total) * 100 : null
  const swapUsed = mn?.swapTotal ? mn.swapTotal - (mn.swapFree ?? 0) : null

  // Traffic per interface over the stretch: in and out together.
  const nics = Object.keys(d.netRx).map((dev) => ({
    dev, bytes: (integrate(d.netRx[dev] ?? [], w.step) ?? 0) + (integrate(d.netTx[dev] ?? [], w.step) ?? 0),
  })).filter((x) => x.bytes > 0).sort((a, b) => b.bytes - a.bytes)
  const disks = Object.keys(d.diskRead).map((dev) => ({
    dev, bytes: (integrate(d.diskRead[dev] ?? [], w.step) ?? 0) + (integrate(d.diskWrite[dev] ?? [], w.step) ?? 0),
  })).filter((x) => x.bytes > 0).sort((a, b) => b.bytes - a.bytes)
  const toParts = (rows: Array<{ dev: string; bytes: number }>): Part[] => {
    const top = rows.slice(0, 3).map((r, k) => ({ key: r.dev, label: r.dev, value: r.bytes, ink: (k + 1) as 1 | 2 | 3 }))
    const rest = rows.slice(3).reduce((a, r) => a + r.bytes, 0)
    return rest > 0 ? [...top, { key: 'other', label: `${rows.length - 3} more`, value: rest, ink: 4 }] : top
  }
  const span = RANGE_WORDS(w)

  return (
    <div className="space-y-5">
      <h2 className="font-plate pt-1 text-[18px] font-semibold text-text">Where it goes</h2>
      <div className="grid items-start gap-5 [grid-template-columns:repeat(auto-fill,minmax(min(100%,400px),1fr))]">
        <Ring
          title="CPU time" sub={span} parts={cpuParts}
          format={(v) => asCores(v)}
          center={<Figure big tone={tone(busyAvg)}>{fmt('pct', busyAvg)}</Figure>}
          centerSub="busy on average"
          caption={cores ? `Shares of all ${cores} cores. Waiting on disk counts time the CPU sat idle with reads or writes outstanding.` : undefined}
          empty={none('No CPU time was reported in this stretch.')}
        />
        <Ring
          title="Memory" sub="now" parts={memParts}
          format={(v) => fmt('bytes', v)}
          center={<Figure big tone={tone(memPct)}>{fmt('pct', memPct)}</Figure>}
          centerSub={mn ? `of ${fmt('bytes', mn.total)} in use` : undefined}
          caption={mn ? (mn.swapTotal ? (
            <span className="inline-flex items-center gap-2">
              {swapUsed != null && swapUsed / mn.swapTotal >= 0.9 && <span className="led" data-on="warn" aria-hidden />}
              <span>Swap: {fmt('bytes', swapUsed)} of {fmt('bytes', mn.swapTotal)} in use{swapUsed != null && swapUsed / mn.swapTotal >= 0.9 ? ', nearly full' : ''}.</span>
            </span>
          ) : 'No swap is set up on this host.') : undefined}
          empty={none('This host reports no memory figures.')}
        />
        {nics.length >= 2 && (
          <Ring
            title="Traffic by interface" sub={span} parts={toParts(nics)} format={(v) => fmt('bytes', v)}
            center={<span className="font-plate text-[19px] font-semibold leading-none text-text">{fmt('bytes', nics.reduce((a, r) => a + r.bytes, 0))}</span>}
            centerSub="in and out"
          />
        )}
        {disks.length >= 2 && (
          <Ring
            title="Disk I/O by disk" sub={span} parts={toParts(disks)} format={(v) => fmt('bytes', v)}
            center={<span className="font-plate text-[19px] font-semibold leading-none text-text">{fmt('bytes', disks.reduce((a, r) => a + r.bytes, 0))}</span>}
            centerSub="read and written"
          />
        )}
      </div>
      <FsList list={d.filesystems} empty={none('No filesystems that hold data were reported.')} />
      {d.containers.length > 0 && <ContainerList list={d.containers} cores={cores} memTotal={d.memTotal} />}
    </div>
  )
}

function RANGE_WORDS(w: HostHistory['window']): string {
  const k = w.zoomed ? undefined : RANGE_KEYS.find((r) => RANGES[r].seconds === w.end - w.start)
  if (k) return RANGES[k].words
  return dmhm(w.start).slice(0, -6) === dmhm(w.end).slice(0, -6)
    ? `${dmhm(w.start)}–${hm(w.end)} UTC`
    : `${dmhm(w.start)} – ${dmhm(w.end)} UTC`
}
