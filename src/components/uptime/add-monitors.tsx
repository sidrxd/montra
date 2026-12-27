'use client'

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { addToKumaAction } from '@/app/(app)/uptime/actions'
import { Field, Outcome } from '@/components/auth/form-bits'
import { FilterSelect, Pager, SearchField, SortTh, Toolbar, facet, nextSort, paginate, scrollToList } from '@/components/dashboard/controls'
import { Empty } from '@/components/dashboard/empty'
import { PageFrame, type Crumb } from '@/components/dashboard/frame'
import { ProbeLamp, probeWord } from '@/components/dashboard/uptime-bits'
import { domainOf } from '@/lib/domain'
import { BATCH, EVERY, parseTarget, type AddItem, type AddMode, type AddResult, type AddState, type Target } from '@/lib/kuma/plan'
import { useUrlState, writeParams } from '@/lib/url-state'
import { cn } from '@/lib/utils'

/** A name nginx answers for that no monitor covers. */
export interface MissingRow {
  name: string
  hosts: string[]
  /** Grafana's own probe of the name; null when it has none. */
  probe: { ok: boolean; status: number | null } | null
}

const DEFAULTS = { q: '', host: '', tld: '', probe: '', sort: 'name', dir: 'asc', page: '1', size: '25' }
const SIZES = [25, 50, 100]

const probeKind = (r: MissingRow) => (r.probe ? (r.probe.ok ? 'passing' : 'failing') : 'none')
const PROBE_LABEL: Record<string, string> = { passing: 'Passing', failing: 'Failing', none: 'Not probed' }
const PROBE_RANK: Record<string, number> = { passing: 0, failing: 1, none: 2 }

const SORTS: Record<string, (a: MissingRow, b: MissingRow) => number> = {
  name: (a, b) => a.name.localeCompare(b.name),
  host: (a, b) => a.hosts[0].localeCompare(b.hosts[0]),
  probe: (a, b) => PROBE_RANK[probeKind(a)] - PROBE_RANK[probeKind(b)],
}

const probeText = (r: MissingRow) => {
  if (!r.probe) return 'Not probed'
  const w = probeWord(r.probe)
  return w[0].toUpperCase() + w.slice(1)
}

interface Run {
  mode: AddMode
  every: number
  total: number
  results: AddResult[]
  busy: boolean
  stopped?: boolean
  error?: string
  /** The error is a sign-in Uptime Kuma stopped accepting, so signing in again answers it. */
  signedOut?: boolean
  silent?: boolean
}

function EverySelect({ id, value, onChange, label, className }: { id: string; value: number; onChange: (n: number) => void; label?: string; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className={label ? 'text-[13px] text-text-dim' : 'sr-only'}>{label ?? 'How often to check'}</label>
      <select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))} className="field">
        {EVERY.map((e) => <option key={e.value} value={e.value}>{e.label}</option>)}
      </select>
    </div>
  )
}

/** How a typed address was understood, before anything is sent. */
function reading(t: Target): string {
  if (t.kind === 'port') return `Checks that port ${t.port} opens on ${t.host}.`
  if (t.open) return `Checks ${t.url}, or http:// if only that answers.`
  return `Checks ${t.url}.`
}

function OneAddress({ busy, focus, onStart }: { busy: boolean; focus: boolean; onStart: (items: AddItem[], every: number, mode: AddMode) => Promise<Run | null> }) {
  const sp = useSearchParams()
  // From the address bar: a link can fill the form in, and a form sent before the
  // page's scripts were ready (which reloads it) comes back as it was typed.
  const [address, setAddress] = useState(() => sp.get('address') ?? '')
  const [name, setName] = useState(() => sp.get('name') ?? '')
  const [every, setEvery] = useState<number>(60)
  const [problem, setProblem] = useState<string | null>(null)
  const field = useRef<HTMLInputElement>(null)
  const parsed = useMemo(() => (address.trim() ? parseTarget(address) : null), [address])

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const pressed = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
    const p = parseTarget(address)
    if ('problem' in p) { setProblem(p.problem); field.current?.focus(); return }
    const run = await onStart([{ address: address.trim(), name: name.trim() || undefined }], every, pressed?.value === 'test' ? 'test' : 'add')
    if (run?.results[0]?.state === 'added') { setAddress(''); setName(''); writeParams({ address: null, name: null }) }
  }

  return (
    <section aria-labelledby="one-title" className="cabinet rounded-[4px] p-[5px]">
      <form onSubmit={submit} noValidate className="face rounded-[2px] px-5 pb-5 pt-4">
        <h2 id="one-title" className="font-plate text-[18px] font-semibold text-text">Add one address</h2>
        <div className="mt-3 grid gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)_auto]">
          <Field
            ref={field} id="km-address" label="Web address, or host:port" name="address" value={address} error={problem}
            onChange={(e) => { setAddress(e.target.value); setProblem(null) }}
            onBlur={() => { if (parsed && 'problem' in parsed) setProblem(parsed.problem) }}
            autoFocus={focus} placeholder="api.example.com or 203.0.113.7:7114" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={500}
            hint={parsed && 'target' in parsed ? reading(parsed.target) : 'With a port, it checks that the port opens. Without one, that the site answers.'}
          />
          <Field
            id="km-name" label="Name in Uptime Kuma (optional)" name="name" value={name} onChange={(e) => setName(e.target.value)}
            autoComplete="off" maxLength={150} hint="The address, if left empty."
          />
          <EverySelect id="km-every" label="Check" value={every} onChange={setEvery} />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="submit" value="add" disabled={busy} className="switch border-cabinet-edge bg-cabinet text-text">Add to Uptime Kuma</button>
          <button type="submit" value="test" disabled={busy} className="switch">Test without adding</button>
        </div>
      </form>
    </section>
  )
}

const LAMP: Record<AddResult['state'], 'live' | 'warn' | 'alarm' | undefined> = { added: 'live', answers: 'live', failing: 'alarm', refused: 'warn', exists: undefined }
const lampOf = (r: AddResult) => (r.state === 'added' && r.first ? r.first.lamp : LAMP[r.state])
/** What needs a decision comes first; what went well can wait at the end. */
const resultRank = (r: AddResult) => (r.state === 'failing' || r.state === 'refused' ? 0 : lampOf(r) === 'alarm' ? 1 : r.state === 'exists' ? 2 : 3)

const count = (run: Run, state: AddResult['state']) => run.results.filter((r) => r.state === state).length

function runTitle(run: Run): string {
  const n = run.total
  if (run.busy) return `${run.mode === 'test' ? 'Looking at' : 'Adding'} ${n === 1 ? 'it' : `${run.results.length} of ${n}`}`
  if (!run.results.length) return 'Nothing was added'
  if (run.mode === 'test') {
    const ok = count(run, 'answers')
    if (n === 1) return ok ? 'It answers. Nothing was added yet.' : 'Nothing was added'
    // Cut short: only what was looked at can be spoken for.
    return `${ok} of ${run.results.length < n ? `the first ${run.results.length}` : n} can be added. Nothing was added yet.`
  }
  const added = count(run, 'added')
  if (n === 1) return added ? 'Added to Uptime Kuma' : 'Not added'
  return `Added ${added} of ${n}`
}

function Results({
  run, forcing, headingRef, onStop, onForce, onAddAnswering, onClose,
}: {
  run: Run
  /** The address being added although it does not answer. */
  forcing: string | null
  headingRef: React.Ref<HTMLHeadingElement>
  onStop: () => void
  onForce: (r: AddResult) => void
  onAddAnswering: () => void
  onClose: () => void
}) {
  const rows = useMemo(() => [...run.results].sort((a, b) => resultRank(a) - resultRank(b)), [run.results])
  const answering = count(run, 'answers')
  const left = run.total - run.results.length
  return (
    <section aria-labelledby="run-title" className="cabinet scroll-mt-[calc(var(--head-h)+16px)] rounded-[4px] p-[5px]">
      <div className="face rounded-[2px] px-5 pb-5 pt-4">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="led" data-on={run.busy ? 'locate' : undefined} data-blink={run.busy || undefined} aria-hidden />
          <h2 id="run-title" ref={headingRef} tabIndex={-1} aria-live="polite" className="font-plate tnum text-[18px] font-semibold text-text outline-none">{runTitle(run)}</h2>
          <span className="ml-auto flex gap-2">
            {run.busy && run.total > BATCH && <button type="button" className="switch" onClick={onStop} disabled={run.stopped}>{run.stopped ? 'Stopping' : 'Stop'}</button>}
            {!run.busy && <button type="button" className="switch" onClick={onClose}>Close</button>}
          </span>
        </header>

        {run.error && <div className="mt-3"><Outcome error={run.error} /></div>}
        {!run.busy && left > 0 && run.total > 1 && (
          <p className="mt-2 text-[14px] text-text-dim">{left} {left === 1 ? 'was' : 'were'} not reached, and {left === 1 ? 'is' : 'are'} still ticked below.</p>
        )}
        {run.silent && (
          <div className="mt-3"><Outcome error="Uptime Kuma has no default notification, so nobody will be told when these stop answering. In Uptime Kuma, open Settings, Notifications, and set one as the default." /></div>
        )}

        {rows.length > 0 && (
          <ul tabIndex={0} aria-label="What happened to each address" className="mt-3 max-h-[420px] divide-y divide-line-soft overflow-y-auto rounded-[3px] bg-rail">
            {rows.map((r) => {
              const failing = r.state === 'failing'
              return (
                <li key={r.address} className="flex flex-wrap items-start gap-x-3 gap-y-2 px-3 py-2.5">
                  <span className="led mt-[7px] shrink-0" data-on={lampOf(r)} aria-hidden />
                  <div className="min-w-0 flex-1 basis-[240px]">
                    <div className="font-plate break-all text-[15px] font-medium text-text">{r.name}</div>
                    {r.name !== r.address && <div className="break-all text-[13px] text-text-faint">{r.address}</div>}
                    <div className="text-[13.5px] leading-relaxed text-text-dim">
                      {failing ? `${run.mode === 'test' ? 'It looks down, so a monitor on it would alert within minutes.' : 'Not added, because it looks down and would alert within minutes.'} ${r.text}` : r.state === 'added' ? `Added. ${r.text}` : r.text}
                      {r.first && <span className={cn('block', r.first.lamp === 'alarm' && 'text-alarm')}>Uptime Kuma’s first check: {r.first.text}</span>}
                    </div>
                  </div>
                  {failing && (
                    <button type="button" className="switch" disabled={run.busy || forcing !== null} onClick={() => onForce(r)} aria-label={`Add ${r.name} anyway`}>
                      {forcing === r.address ? 'Adding' : 'Add anyway'}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}

        {!run.busy && run.mode === 'test' && answering > 0 && (
          <button type="button" className="switch mt-4 border-cabinet-edge bg-cabinet text-text" onClick={onAddAnswering}>
            {answering === 1 ? 'Add it to Uptime Kuma' : `Add the ${answering} that answer`}
          </button>
        )}
      </div>
    </section>
  )
}

/** A checkbox that can also say "some of these". */
function PageCheckbox({ all, some, onChange }: { all: boolean; some: boolean; onChange: () => void }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (ref.current) ref.current.indeterminate = some && !all }, [all, some])
  return <input ref={ref} type="checkbox" checked={all} onChange={onChange} aria-label="Select every name on this page" />
}

/**
 * Add monitors to Uptime Kuma: one typed address, or any number of the names
 * nginx serves that nothing watches yet.
 */
export function AddMonitors({
  missing, leftOut, probed, signIn, title, crumbs, sub, right, banner, nav,
}: {
  /** Null when the names could not be read, which is not the same as none missing. */
  missing: MissingRow[] | null
  /** Entries that are not public names, so were never offered. */
  leftOut: string[]
  /** Grafana's probes were read, so "not probed" is known rather than assumed. */
  probed: boolean
  /** The sign-in panel, while MONTRA has none. Nothing can be added until then. */
  signIn: ReactNode | null
  title: string
  crumbs: Crumb[]
  sub: ReactNode
  right?: ReactNode
  banner?: ReactNode
  nav: ReactNode
}) {
  const router = useRouter()
  const sp = useSearchParams()
  const [s, set] = useUrlState(DEFAULTS)
  const all = useMemo(() => missing ?? [], [missing])
  const canAdd = !signIn
  // The form that takes the sign-in panel's place takes the keyboard with it.
  const [wasOut, setWasOut] = useState(!canAdd)
  if (!canAdd && !wasOut) setWasOut(true)
  // A link from the URLs page can arrive with a name already ticked.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(sp.getAll('pick').map((n) => n.toLowerCase())))
  const [every, setEvery] = useState<number>(300)
  const [run, setRun] = useState<Run | null>(null)
  const [forcing, setForcing] = useState<string | null>(null)
  const halt = useRef(false)
  const listRef = useRef<HTMLElement>(null)
  const runHeading = useRef<HTMLHeadingElement>(null)
  const busy = Boolean(run?.busy)

  // Leaving the page stops a long run at the end of the batch it is on.
  useEffect(() => () => { halt.current = true }, [])

  const picked = useMemo(() => all.filter((r) => ticked.has(r.name)).map((r) => r.name), [all, ticked])

  const rows = useMemo(() => {
    const needle = s.q.trim().toLowerCase()
    const sign = s.dir === 'desc' ? -1 : 1
    return all
      .filter((r) => !s.host || r.hosts.includes(s.host))
      .filter((r) => !s.tld || domainOf(r.name) === s.tld)
      .filter((r) => !s.probe || !probed || probeKind(r) === s.probe)
      .filter((r) => !needle || r.name.includes(needle) || r.hosts.some((h) => h.toLowerCase().includes(needle)))
      .sort((a, b) => sign * (SORTS[s.sort] ?? SORTS.name)(a, b) || a.name.localeCompare(b.name))
  }, [all, s, probed])

  const size = Number(s.size) || 25
  const pg = paginate(rows, Number(s.page), size)
  const pageNames = pg.rows.map((r) => r.name)
  const onPage = pageNames.filter((n) => ticked.has(n)).length
  const everyMatch = rows.length > 0 && rows.every((r) => ticked.has(r.name))

  const tick = (names: string[], on: boolean) => setTicked((was) => {
    const next = new Set(was)
    for (const n of names) { if (on) next.add(n); else next.delete(n) }
    return next
  })

  /** Read the list again, unless something broke: then the page would drop the report of what did get added. */
  const reread = (r: { error?: string; signedOut?: boolean }, changed: boolean) => {
    if (r.signedOut || (changed && !r.error)) router.refresh()
  }

  async function start(items: AddItem[], often: number, mode: AddMode): Promise<Run | null> {
    if (busy || !items.length) return null
    halt.current = false
    let now: Run = { mode, every: often, total: items.length, results: [], busy: true }
    setRun(now)
    requestAnimationFrame(() => {
      runHeading.current?.focus({ preventScroll: true })
      runHeading.current?.closest('section')?.scrollIntoView({ block: 'nearest' })
    })
    for (let i = 0; i < items.length && !halt.current; i += BATCH) {
      let r: AddState
      try {
        r = await addToKumaAction({ items: items.slice(i, i + BATCH), every: often, mode })
      } catch {
        r = { error: 'MONTRA did not answer, so it is not known what happened to the last few. Reload the page to see what is still missing.' }
      }
      now = { ...now, results: [...now.results, ...(r.results ?? [])], error: r.error, signedOut: r.signedOut, silent: now.silent || r.silent, stopped: halt.current }
      setRun(now)
      if (r.error) break
    }
    now = { ...now, busy: false }
    setRun(now)
    if (mode !== 'test') {
      // What was dealt with is unticked; what was never reached stays ticked.
      tick(now.results.map((r) => r.address), false)
    }
    reread(now, mode !== 'test')
    return now
  }

  async function addAnyway(r: AddResult) {
    if (!run) return
    setForcing(r.address)
    let a: AddState
    try {
      a = await addToKumaAction({ items: [{ address: r.address, name: r.name }], every: run.every, mode: 'anyway' })
    } catch {
      a = { error: 'MONTRA did not answer. Reload the page to see whether it was added.' }
    }
    setForcing(null)
    const got = a.results?.[0]
    setRun((was) => was && { ...was, error: a.error, signedOut: a.signedOut, silent: was.silent || a.silent, results: got ? was.results.map((o) => (o.address === r.address ? got : o)) : was.results })
    reread(a, true)
  }

  const names = (list: string[]): AddItem[] => list.map((address) => ({ address }))
  const clear = () => set({ q: '', host: '', tld: '', probe: '', page: '1' })
  const th = { sort: s.sort, dir: s.dir, onSort: (k: string) => set({ ...nextSort(s, k), page: '1' }) }

  const toolbar = all.length > 0 && (
    <>
      <Toolbar
        search={<SearchField value={s.q} onChange={(q) => set({ q, page: '1' })} label="Find a missing name" placeholder="Find a missing name" />}
        filters={
          <>
            <FilterSelect label="Host" any="Host" value={s.host} onChange={(host) => set({ host, page: '1' })} options={facet(all.flatMap((r) => r.hosts), (h) => h)} />
            <FilterSelect label="Domain" any="Domain" value={s.tld} onChange={(tld) => set({ tld, page: '1' })} options={facet(all, (r) => domainOf(r.name)).slice(0, 40)} />
            {probed && <FilterSelect label="Grafana’s probe" any="Grafana’s probe" value={s.probe} onChange={(probe) => set({ probe, page: '1' })} options={facet(all, probeKind, (k) => PROBE_LABEL[k])} />}
          </>
        }
        active={(s.host ? 1 : 0) + (s.tld ? 1 : 0) + (probed && s.probe ? 1 : 0) + (s.q ? 1 : 0)}
        onClear={clear}
        status={rows.length === all.length ? `${all.length} missing` : `${rows.length} of ${all.length}`}
      />
      {canAdd && picked.length > 0 && (
        <div role="group" aria-label="Selected names" className="mt-2 flex flex-wrap items-center gap-2 border-t border-line-soft pt-2">
          <span className="font-plate tnum text-[15px] font-medium text-text" aria-live="polite">{picked.length} selected</span>
          <button type="button" disabled={busy} className="switch" onClick={() => setTicked(new Set())}>Clear</button>
          <EverySelect id="km-bulk-every" value={every} onChange={setEvery} />
          <button type="button" disabled={busy} className="switch border-cabinet-edge bg-cabinet text-text" onClick={() => void start(names(picked), every, 'add')}>
            Add {picked.length} to Uptime Kuma
          </button>
          <button type="button" disabled={busy} className="switch" onClick={() => void start(names(picked), every, 'test')}>Test without adding</button>
        </div>
      )}
    </>
  )

  return (
    <PageFrame title={title} crumbs={crumbs} sub={sub} right={right} toolbar={toolbar || undefined}>
      {nav}
      {banner}
      <div className="max-w-[1100px] space-y-5">
        {signIn ?? <OneAddress busy={busy} focus={wasOut} onStart={start} />}

        {run && (
          <Results
            run={run.signedOut && canAdd ? { ...run, error: undefined } : run} forcing={forcing} headingRef={runHeading}
            onStop={() => { halt.current = true; setRun((was) => was && { ...was, stopped: true }) }}
            onForce={(r) => void addAnyway(r)}
            onAddAnswering={() => void start(run.results.filter((r) => r.state === 'answers').map((r) => ({ address: r.address, name: r.name })), run.every, 'add')}
            onClose={() => setRun(null)}
          />
        )}

        {missing === null ? (
          <Empty
            title="The list of missing names could not be read"
            body="It is what nginx serves on each web host, read through Grafana, set against what Uptime Kuma watches. An address can still be added above."
          />
        ) : all.length === 0 ? (
          <Empty title="Nothing is missing" body="Uptime Kuma watches every public name nginx serves. A port, or an address served some other way, can still be added above." />
        ) : (
          <section ref={listRef} aria-labelledby="missing-title" className="scroll-mt-[calc(var(--head-h)+16px)] space-y-3">
            <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
              <div className="min-w-0 flex-1 basis-[280px]">
                <h2 id="missing-title" className="font-plate text-[18px] font-semibold text-text">Not in Uptime Kuma</h2>
                <p className="mt-0.5 max-w-[80ch] text-[14px] leading-relaxed text-text-dim">
                  Names nginx serves that no monitor covers.{canAdd && ' Tick the ones to add. Each is looked at first, and one that is not answering is left out until you decide.'}
                  {leftOut.length > 0 && <span className="text-text-faint"> Not listed, because they are not public names: {leftOut.slice(0, 4).join(', ')}{leftOut.length > 4 ? ` and ${leftOut.length - 4} more` : ''}.</span>}
                </p>
              </div>
              {canAdd && rows.length > 1 && (
                <button type="button" className="switch" onClick={() => tick(rows.map((r) => r.name), !everyMatch)}>
                  {everyMatch ? `Untick all ${rows.length}` : `Tick all ${rows.length}`}
                </button>
              )}
            </div>

            {rows.length === 0 ? (
              <Empty
                title="No missing name matches"
                body="Clear the filters to see every name that is not in Uptime Kuma."
                action={<button type="button" onClick={clear} className="switch mt-2 border-cabinet-edge bg-cabinet">Clear filters</button>}
              />
            ) : (
              <>
                <ul className="flex flex-col gap-px overflow-clip rounded-[4px] border border-cabinet-edge bg-rail md:hidden">
                  {pg.rows.map((r) => (
                    <li key={r.name}>
                      <label className="face flex min-h-14 items-start gap-3 px-3.5 py-2.5">
                        {canAdd && <input type="checkbox" className="mt-1.5" checked={ticked.has(r.name)} onChange={(e) => tick([r.name], e.target.checked)} />}
                        <span className="min-w-0 flex-1">
                          <span className="font-plate block break-all text-[16px] font-medium text-text">{r.name}</span>
                          <span className="block break-words text-[13px] text-text-faint">{r.hosts.join(', ')}</span>
                          {probed && <span className="mt-0.5 flex items-center gap-2 text-[13px] text-text-dim"><ProbeLamp result={r.probe} />{r.probe ? `Grafana’s probe: ${probeText(r).toLowerCase()}` : 'Not probed by Grafana'}</span>}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>

                <div className="cabinet hidden overflow-clip rounded-[4px] md:block">
                  <table className="w-full border-separate border-spacing-y-px bg-rail text-[14px]">
                    <thead>
                      <tr className="text-left text-[13px]">
                        {canAdd && (
                          <th scope="col" className="sticky top-[var(--head-h)] z-10 w-11 bg-cabinet pl-4">
                            <PageCheckbox all={onPage === pageNames.length} some={onPage > 0} onChange={() => tick(pageNames, onPage !== pageNames.length)} />
                          </th>
                        )}
                        <SortTh label="Name" k="name" {...th} className={canAdd ? undefined : 'pl-4'} />
                        <SortTh label="Served by" k="host" {...th} className={probed ? undefined : 'pr-4'} />
                        {probed && <SortTh label="Grafana’s probe" k="probe" {...th} className="pr-4" />}
                      </tr>
                    </thead>
                    <tbody>
                      {pg.rows.map((r) => (
                        <tr key={r.name} className="face row-hover">
                          {canAdd && <td className="py-2 pl-4"><input type="checkbox" aria-label={`Select ${r.name}`} checked={ticked.has(r.name)} onChange={(e) => tick([r.name], e.target.checked)} /></td>}
                          <td className={cn('px-3 py-2', !canAdd && 'pl-4')}><span className="font-plate break-all text-[15px] font-medium text-text">{r.name}</span></td>
                          <td className="px-3 py-2 text-text-dim">{r.hosts.join(', ')}</td>
                          {probed && <td className="whitespace-nowrap py-2 pl-3 pr-4 text-text-dim"><span className="flex items-center gap-2"><ProbeLamp result={r.probe} />{probeText(r)}</span></td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <Pager
                  {...pg} size={size} sizes={SIZES} noun="names"
                  onPage={(p) => { set({ page: String(p) }); scrollToList(listRef.current) }}
                  onSize={(n) => set({ size: String(n), page: '1' })}
                />
              </>
            )}
          </section>
        )}
      </div>
    </PageFrame>
  )
}
