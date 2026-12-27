'use client'

import { useMemo, useState } from 'react'
import { saveRoutesAction } from '@/app/(app)/alerts/actions'
import { Result } from './act-forms'
import { Btn, formDataOf, useManual } from './manual'
import { Diff } from './bits'
import { describeMatchers, matchersOf, routeAlert, shadowedRoutes } from '@/lib/alerting/route-sim'
import type { Route } from '@/lib/alerting/model'

interface Props {
  tree: Route
  baseHash: string
  receivers: string[]
  timings: string[]
  samples: Array<{ title: string; labels: Record<string, string> }>
  canEdit: boolean
}

type Path = number[]
const OPS = ['=', '!=', '=~', '!~'] as const

function at(tree: Route, path: Path): Route {
  return path.reduce<Route>((r, i) => r.routes![i], tree)
}

function RouteCard({ route, path, edit, receivers, timings, update }: {
  route: Route; path: Path; edit: boolean; receivers: string[]; timings: string[]; update: (path: Path, f: (r: Route) => void) => void
}) {
  const isRoot = path.length === 0
  const ms = matchersOf(route)
  const setMatchers = (next: Array<[string, string, string]>) => update(path, (r) => { r.object_matchers = next; delete r.matchers })
  return (
    <div className={`rounded-[3px] ${isRoot ? '' : 'border-l-2 border-line-soft pl-3'}`}>
      <div className="space-y-2 rounded-[3px] bg-rail px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-2 text-[14px]">
          <span className="font-plate text-text">{isRoot ? 'Default (everything else)' : `Route ${path.map((i) => i + 1).join('.')}`}</span>
          {!isRoot && <span className="text-text-dim">when {describeMatchers(route)}</span>}
          <span className="text-text-faint">→</span>
          {edit ? (
            <select aria-label="Contact point" value={route.receiver ?? ''} onChange={(e) => update(path, (r) => { r.receiver = e.target.value || undefined })} className="field h-8 min-w-0 max-w-full">
              {!isRoot && <option value="">(inherit)</option>}
              {receivers.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          ) : <span className="font-plate text-text">{route.receiver ?? '(inherits)'}</span>}
          {!isRoot && (edit ? (
            <label className="flex items-center gap-1.5 text-[13px] text-text-dim"><input type="checkbox" checked={Boolean(route.continue)} onChange={(e) => update(path, (r) => { r.continue = e.target.checked || undefined })} /> continue to later routes</label>
          ) : route.continue ? <span className="tape">continue</span> : null)}
          {edit && !isRoot && (
            <span className="ml-auto flex gap-1">
              <button type="button" className="switch h-7" aria-label="Move up" onClick={() => update(path.slice(0, -1), (p) => { const i = path[path.length - 1]; if (i > 0) [p.routes![i - 1], p.routes![i]] = [p.routes![i], p.routes![i - 1]] })}>↑</button>
              <button type="button" className="switch h-7" aria-label="Move down" onClick={() => update(path.slice(0, -1), (p) => { const i = path[path.length - 1]; if (i < p.routes!.length - 1) [p.routes![i + 1], p.routes![i]] = [p.routes![i], p.routes![i + 1]] })}>↓</button>
              <button type="button" className="switch h-7" onClick={() => update(path.slice(0, -1), (p) => { p.routes!.splice(path[path.length - 1], 1); if (!p.routes!.length) delete p.routes })}>Remove</button>
            </span>
          )}
        </div>
        {edit && !isRoot && (
          <div className="space-y-1.5">
            {ms.map((m, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1.5fr)_auto] gap-1.5">
                <input aria-label="Label" value={m[0]} onChange={(e) => setMatchers(ms.map((x, j) => (j === i ? [e.target.value, x[1], x[2]] : x)))} className="field h-8 min-w-0 px-2" spellCheck={false} />
                <select aria-label="Match" value={m[1]} onChange={(e) => setMatchers(ms.map((x, j) => (j === i ? [x[0], e.target.value, x[2]] : x)))} className="field h-8">{OPS.map((o) => <option key={o}>{o}</option>)}</select>
                <input aria-label="Value" value={m[2]} onChange={(e) => setMatchers(ms.map((x, j) => (j === i ? [x[0], x[1], e.target.value] : x)))} className="field h-8 min-w-0 px-2 font-mono text-[12.5px]" spellCheck={false} />
                <button type="button" className="switch h-8" aria-label="Remove matcher" onClick={() => setMatchers(ms.filter((_, j) => j !== i))}>×</button>
              </div>
            ))}
            <button type="button" className="switch h-7" onClick={() => setMatchers([...ms, ['', '=', '']])}>Add matcher</button>
          </div>
        )}
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-text-dim">
          {edit ? (
            <>
              <label className="flex items-center gap-1.5">group by <input value={(route.group_by ?? []).join(', ')} onChange={(e) => update(path, (r) => { const v = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); if (v.length) r.group_by = v; else delete r.group_by })} className="field h-7 w-40 px-2 sm:w-56" placeholder={isRoot ? '' : '(inherit)'} /></label>
              {(['group_wait', 'group_interval', 'repeat_interval'] as const).map((k) => (
                <label key={k} className="flex items-center gap-1.5">{k.replace('_', ' ')} <input value={route[k] ?? ''} onChange={(e) => update(path, (r) => { if (e.target.value) r[k] = e.target.value; else delete r[k] })} className="field h-7 w-20 px-2" placeholder="inherit" /></label>
              ))}
              {timings.length > 0 && !isRoot && (
                <span className="flex flex-wrap items-center gap-2">mute during
                  {timings.map((t) => <label key={t} className="flex items-center gap-1"><input type="checkbox" checked={(route.mute_time_intervals ?? []).includes(t)} onChange={(e) => update(path, (r) => { const cur = new Set(r.mute_time_intervals ?? []); if (e.target.checked) cur.add(t); else cur.delete(t); if (cur.size) r.mute_time_intervals = [...cur]; else delete r.mute_time_intervals })} />{t}</label>)}
                </span>
              )}
            </>
          ) : (
            <>
              {route.group_by && <span>group by {route.group_by.join(', ')}</span>}
              {route.group_wait && <span>wait {route.group_wait}</span>}
              {route.group_interval && <span>interval {route.group_interval}</span>}
              {route.repeat_interval && <span>repeat {route.repeat_interval}</span>}
              {route.mute_time_intervals?.length ? <span>muted during {route.mute_time_intervals.join(', ')}</span> : null}
            </>
          )}
        </div>
      </div>
      {(route.routes?.length || edit) && (
        <div className="mt-2 space-y-2 pl-3">
          {route.routes?.map((c, i) => <RouteCard key={i} route={c} path={[...path, i]} edit={edit} receivers={receivers} timings={timings} update={update} />)}
          {edit && <button type="button" className="switch h-7" onClick={() => update(path, (r) => { r.routes = [...(r.routes ?? []), { receiver: receivers[0], object_matchers: [['instance', '=~', '']] }] })}>Add a route {isRoot ? '' : 'inside this one'}</button>}
        </div>
      )}
    </div>
  )
}

export function RoutingEditor({ tree: saved, baseHash, receivers, timings, samples, canEdit }: Props) {
  const [tree, setTree] = useState<Route>(() => structuredClone(saved))
  const [edit, setEdit] = useState(false)
  const [labelsText, setLabelsText] = useState(() => Object.entries(samples[0]?.labels ?? { alertname: 'Example', instance: 'app-1', severity: 'major' }).map(([k, v]) => `${k}=${v}`).join('\n'))
  const { state, submit, pending } = useManual(saveRoutesAction)
  const update = (path: Path, f: (r: Route) => void) => setTree((t) => { const n = structuredClone(t); f(at(n, path)); return n })
  const labels = useMemo(() => Object.fromEntries(labelsText.split('\n').map((l) => l.split('=')).filter((p) => p.length >= 2 && p[0].trim()).map(([k, ...v]) => [k.trim(), v.join('=').trim()])), [labelsText])
  const before = routeAlert(saved, labels)
  const after = routeAlert(tree, labels)
  const changed = JSON.stringify(tree) !== JSON.stringify(saved)
  const shadow = shadowedRoutes(tree)

  return (
    <div className="space-y-5">
      <section className="cabinet rounded-[4px] p-[5px]">
        <div className="face space-y-3 rounded-[2px] px-5 pb-5 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-plate mr-auto text-[18px] font-semibold text-text">The tree</h2>
            {canEdit && !edit && <button type="button" className="switch border-cabinet-edge bg-cabinet text-text" onClick={() => setEdit(true)}>Edit</button>}
            {edit && <button type="button" className="switch" onClick={() => { setTree(structuredClone(saved)); setEdit(false) }}>Discard changes</button>}
          </div>
          <p className="text-[13.5px] text-text-dim">Routes are tried top to bottom. The first that matches takes the alert, and the search stops there unless that route says “continue”. An alert no route matches goes to the default.</p>
          {shadow.map((w) => <p key={w} className="text-[13.5px] text-warn">{w}</p>)}
          <RouteCard route={tree} path={[]} edit={edit} receivers={receivers} timings={timings} update={update} />
        </div>
      </section>

      <section className="cabinet rounded-[4px] p-[5px]">
        <div className="face space-y-3 rounded-[2px] px-5 pb-5 pt-4">
          <h2 className="font-plate text-[18px] font-semibold text-text">Where would this alert go?</h2>
          {samples.length > 0 && (
            <select aria-label="Use a firing alert" className="field w-full max-w-full" onChange={(e) => { const s = samples[Number(e.target.value)]; if (s) setLabelsText(Object.entries(s.labels).map(([k, v]) => `${k}=${v}`).join('\n')) }} defaultValue="">
              <option value="" disabled>Use the labels of a firing alert…</option>
              {samples.map((s, i) => <option key={i} value={i}>{s.title}</option>)}
            </select>
          )}
          <textarea aria-label="Alert labels, one per line" rows={5} value={labelsText} onChange={(e) => setLabelsText(e.target.value)} className="field h-auto w-full px-3 py-2 font-mono text-[12.5px]" spellCheck={false} />
          <div className={`grid gap-3 ${changed ? 'md:grid-cols-2' : ''}`}>
            {[['Saved tree', before], ...(changed ? [['Your edited tree', after] as const] : [])].map(([title, ds]) => (
              <div key={String(title)} className="rounded-[3px] bg-rail px-3 py-2">
                <p className="text-[12.5px] text-text-faint">{String(title)}</p>
                {(ds as typeof before).map((d, i) => <p key={i} className="text-[14px]"><span className="font-plate text-text">{d.receiver || '(nobody)'}</span> <span className="text-text-dim">via {d.path.join(' › ')}</span></p>)}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* After a save the draft equals the saved tree and the save panel closes, so the outcome is shown here. */}
      {!(edit && changed) && (state.ok || state.error) && <section className="cabinet rounded-[4px] px-4 py-3"><Result state={state} /></section>}

      {edit && changed && (
        <form method="post" onSubmit={(e) => submit(formDataOf(e))} className="cabinet rounded-[4px] p-[5px]">
          <div className="face space-y-3 rounded-[2px] px-5 pb-5 pt-4">
            <h2 className="font-plate text-[18px] font-semibold text-text">Save the tree</h2>
            <input type="hidden" name="tree" value={JSON.stringify(tree)} />
            <input type="hidden" name="baseHash" value={baseHash} />
            <details><summary className="cursor-pointer text-[13.5px] text-text-dim">What changes</summary><Diff before={saved} after={tree} /></details>
            <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
              <input aria-label="What this change is for" name="summary" required placeholder="What this change is for" className="field px-3" />
              <input aria-label="Type ROUTES to confirm" name="confirm" placeholder="type ROUTES" autoComplete="off" className="field px-3" />
            </div>
            <Btn main busy="Saving and checking" pending={pending}>Save routing tree</Btn>
            <Result state={state} />
            <p className="text-[12.5px] text-text-faint">If anyone changed the tree since this page loaded, the save is refused. The previous tree is recorded and can be put back from Changes.</p>
          </div>
        </form>
      )}
    </div>
  )
}
