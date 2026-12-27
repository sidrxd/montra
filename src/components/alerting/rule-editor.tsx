'use client'

import { useState } from 'react'
import { previewRuleAction, saveRuleAction } from '@/app/(app)/alerts/actions'
import { Result } from './act-forms'
import { Btn, formDataOf, useManual } from './manual'
import { OP_WORDS, OPS, REDUCERS, SEVERITIES, describeRule, type Op, type RuleForm } from '@/lib/alerting/model'

interface Props {
  initial: RuleForm
  baseHash?: string
  isNew: boolean
  folders: Array<{ uid: string; title: string }>
  groups: Array<{ folderUID: string; title: string; interval: number }>
  receivers: string[]
  noDataWhy?: string
}

const NODATA: Array<[string, string]> = [
  ['OK', 'Treat as normal. Right for queries that only return problems (failed units, down probes): no data means nothing is wrong.'],
  ['NoData', 'Show as "no data" (unknown). Right for measurements (disk, CPU): no data means the metrics stopped, which is not "fine".'],
  ['Alerting', 'Fire. Only when missing data is itself the emergency; it also fires when a host is simply removed.'],
  ['KeepLast', 'Keep the last state until data returns.'],
]
const EXECERR: Array<[string, string]> = [
  ['Error', 'Show as an error (recommended): a broken query is visible, not silent.'],
  ['Alerting', 'Fire.'],
  ['OK', 'Treat as normal. Hides broken queries; avoid.'],
  ['KeepLast', 'Keep the last state.'],
]

function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="cabinet rounded-[4px] p-[5px]">
      <div className="face rounded-[2px] px-5 pb-5 pt-4">
        <h2 className="font-plate mb-3 text-[18px] font-semibold text-text"><span className="tnum mr-2 text-text-faint">{n}</span>{title}</h2>
        {children}
      </div>
    </section>
  )
}

const L = ({ htmlFor, children }: { htmlFor: string; children: React.ReactNode }) => <label htmlFor={htmlFor} className="text-[13px] text-text-dim">{children}</label>

export function RuleEditor({ initial, baseHash, isNew, folders: given, groups, receivers, noDataWhy }: Props) {
  // The rule's own folder is always an option, so the select can never silently show another.
  const folders = initial.folderUID && !given.some((f) => f.uid === initial.folderUID) ? [{ uid: initial.folderUID, title: initial.folderUID }, ...given] : given
  const save = useManual(saveRuleAction)
  const prev = useManual(previewRuleAction)
  const [folder, setFolder] = useState(initial.folderUID || folders[0]?.uid || '')
  const folderGroups = groups.filter((g) => g.folderUID === folder)
  const [group, setGroup] = useState(initial.ruleGroup && folderGroups.some((g) => g.title === initial.ruleGroup) ? initial.ruleGroup : (folderGroups[0]?.title ?? '__new__'))
  const [op, setOp] = useState<Op>(initial.op)
  const [instant, setInstant] = useState(initial.instant)
  const [routeMode, setRouteMode] = useState(initial.route.mode)
  const [labels, setLabels] = useState(Object.entries(initial.labels).filter(([k]) => k !== 'severity'))
  const extraAnn = Object.entries(initial.annotations).filter(([k]) => !['summary', 'description', 'runbook_url'].includes(k))
  const [anns, setAnns] = useState(extraAnn)
  const p = prev.state.preview
  const pending = save.pending || prev.pending

  return (
    <form
      method="post"
      className="space-y-5"
      onSubmit={(e) => {
        const fd = formDataOf(e)
        if (fd.get('intent') === 'preview') prev.submit(fd)
        else save.submit(fd)
      }}
    >
      {initial.uid && <input type="hidden" name="uid" value={initial.uid} />}
      <input type="hidden" name="baseHash" value={baseHash ?? ''} />
      <input type="hidden" name="datasourceUid" value={initial.datasourceUid} />

      <Section n={1} title="Name and place">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-1.5 md:col-span-2">
            <L htmlFor="r-title">Name</L>
            <input id="r-title" name="title" required defaultValue={initial.title} className="field px-3" placeholder="Disk filling up" />
          </div>
          <div className="flex flex-col gap-1.5">
            <L htmlFor="r-folder">Folder</L>
            <select id="r-folder" name="folderUID" value={folder} onChange={(e) => { setFolder(e.target.value); setGroup(groups.find((g) => g.folderUID === e.target.value)?.title ?? '__new__') }} className="field">
              {folders.map((f) => <option key={f.uid} value={f.uid}>{f.title}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <L htmlFor="r-group">Evaluation group (sets how often it runs)</L>
            <select id="r-group" name="ruleGroup" value={group} onChange={(e) => setGroup(e.target.value)} className="field">
              {folderGroups.map((g) => <option key={g.title} value={g.title}>{g.title}, every {g.interval} s</option>)}
              <option value="__new__">New group…</option>
            </select>
          </div>
          {group === '__new__' && (
            <>
              <div className="flex flex-col gap-1.5"><L htmlFor="r-newgroup">New group name</L><input id="r-newgroup" name="newGroup" className="field px-3" /></div>
              <div className="flex flex-col gap-1.5"><L htmlFor="r-newint">It runs every (seconds)</L><input id="r-newint" name="newGroupInterval" type="number" min={10} max={3600} defaultValue={60} className="field px-3" /></div>
            </>
          )}
        </div>
      </Section>

      <Section n={2} title="What to watch, and when to fire">
        <div className="space-y-4">
          <div className="flex flex-col gap-1.5">
            <L htmlFor="r-expr">PromQL query (one series per thing to alert on: host, disk, unit…)</L>
            <textarea id="r-expr" name="expr" required rows={5} defaultValue={initial.expr} spellCheck={false} className="field h-auto min-h-[120px] px-3 py-2 font-mono text-[13px] leading-relaxed" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1.5">
              <L htmlFor="r-instant">Query type</L>
              <select id="r-instant" name="instant" value={instant ? 'instant' : 'range'} onChange={(e) => setInstant(e.target.value === 'instant')} className="field">
                <option value="instant">Latest value (instant)</option><option value="range">Over a window (range)</option>
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <L htmlFor="r-window">{instant ? 'Look-back for the query (min)' : 'Window (minutes)'}</L>
              <input id="r-window" name="windowMinutes" type="number" min={1} max={10080} defaultValue={Math.round(initial.window / 60)} className="field px-3" />
            </div>
            <div className="flex flex-col gap-1.5">
              <L htmlFor="r-reducer">Reduce each series to</L>
              <select id="r-reducer" name="reducer" defaultValue={initial.reducer} className="field">
                {REDUCERS.map((r) => <option key={r} value={r}>{r === 'last' ? 'its latest value' : `its ${r}`}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <L htmlFor="r-op">Fire when it</L>
              <select id="r-op" name="op" value={op} onChange={(e) => setOp(e.target.value as Op)} className="field">
                {OPS.map((o) => <option key={o} value={o}>{OP_WORDS[o]}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <L htmlFor="r-th">{op === 'within_range' || op === 'outside_range' ? 'From' : 'Threshold'}</L>
              <input id="r-th" name="threshold" type="number" step="any" required defaultValue={initial.threshold} className="field px-3" />
            </div>
            {(op === 'within_range' || op === 'outside_range') && (
              <div className="flex flex-col gap-1.5"><L htmlFor="r-th2">To</L><input id="r-th2" name="threshold2" type="number" step="any" defaultValue={initial.threshold2} className="field px-3" /></div>
            )}
            <div className="flex flex-col gap-1.5">
              <L htmlFor="r-for">…for at least (pending)</L>
              <input id="r-for" name="for" defaultValue={initial.for} className="field px-3" placeholder="5m" />
            </div>
            <div className="flex flex-col gap-1.5">
              <L htmlFor="r-keep">Keep firing after it clears</L>
              <input id="r-keep" name="keepFiringFor" defaultValue={initial.keepFiringFor} className="field px-3" placeholder="0s" />
            </div>
          </div>
        </div>
      </Section>

      <Section n={3} title="When there is no data, or the query fails">
        {noDataWhy && <p className="mb-3 max-w-[80ch] text-[14px] text-text-dim">For this starter: {noDataWhy}</p>}
        <div className="grid gap-5 lg:grid-cols-2">
          <fieldset className="space-y-2">
            <legend className="mb-1 text-[13px] text-text-dim">No data</legend>
            {NODATA.map(([v, why]) => (
              <label key={v} className="flex items-start gap-2.5 text-[14px]">
                <input type="radio" name="noDataState" value={v} defaultChecked={initial.noDataState === v} className="mt-1" />
                <span><span className="font-plate text-text">{v === 'NoData' ? 'No data' : v === 'KeepLast' ? 'Keep last' : v}</span> <span className="text-text-dim">{why}</span></span>
              </label>
            ))}
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-[13px] text-text-dim">Query error or timeout</legend>
            {EXECERR.map(([v, why]) => (
              <label key={v} className="flex items-start gap-2.5 text-[14px]">
                <input type="radio" name="execErrState" value={v} defaultChecked={initial.execErrState === v} className="mt-1" />
                <span><span className="font-plate text-text">{v === 'KeepLast' ? 'Keep last' : v}</span> <span className="text-text-dim">{why}</span></span>
              </label>
            ))}
          </fieldset>
        </div>
      </Section>

      <Section n={4} title="Labels">
        <div className="space-y-3">
          <div className="flex max-w-xs flex-col gap-1.5">
            <L htmlFor="r-sev">Severity</L>
            <select id="r-sev" name="severity" defaultValue={(SEVERITIES as readonly string[]).includes(initial.labels.severity ?? '') ? initial.labels.severity : ''} className="field">
              <option value="">Choose…</option>
              {SEVERITIES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            {initial.labels.severity && !(SEVERITIES as readonly string[]).includes(initial.labels.severity) && (
              <p className="text-[12.5px] text-warn">Was “{initial.labels.severity}”, outside the scale. Choose one to save.</p>
            )}
          </div>
          {labels.map(([k, v], i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] gap-2">
              <input aria-label="Label name" name="labelKey" defaultValue={k} className="field min-w-0 px-3" spellCheck={false} placeholder="product" />
              <input aria-label="Label value" name="labelValue" defaultValue={v} className="field min-w-0 px-3 font-mono text-[13px]" spellCheck={false} />
              <button type="button" className="switch" aria-label="Remove label" onClick={() => setLabels(labels.filter((_, j) => j !== i))}>×</button>
            </div>
          ))}
          <button type="button" className="switch" onClick={() => setLabels([...labels, ['', '']])}>Add label</button>
        </div>
      </Section>

      <Section n={5} title="The message">
        <div className="grid gap-4">
          <div className="flex flex-col gap-1.5"><L htmlFor="r-sum">Summary (first line of the message)</L><input id="r-sum" name="summary" defaultValue={initial.annotations.summary} className="field px-3" placeholder="Disk {{ $labels.mountpoint }} on {{ $labels.instance }} is full" /></div>
          <div className="flex flex-col gap-1.5"><L htmlFor="r-desc">Description</L><textarea id="r-desc" name="description" rows={3} defaultValue={initial.annotations.description} className="field h-auto px-3 py-2" /></div>
          <div className="flex flex-col gap-1.5"><L htmlFor="r-run">Runbook link</L><input id="r-run" name="runbook_url" defaultValue={initial.annotations.runbook_url} className="field px-3" placeholder="https://…" /></div>
          {anns.map(([k, v], i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] gap-2">
              <input aria-label="Annotation name" name="annKey" defaultValue={k} className="field min-w-0 px-3" />
              <input aria-label="Annotation value" name="annValue" defaultValue={v} className="field min-w-0 px-3" />
              <button type="button" className="switch" aria-label="Remove annotation" onClick={() => setAnns(anns.filter((_, j) => j !== i))}>×</button>
            </div>
          ))}
          <div><button type="button" className="switch" onClick={() => setAnns([...anns, ['', '']])}>Add annotation</button></div>
          <p className="text-[12.5px] text-text-faint">Placeholders such as {'{{ $labels.instance }}'} and {'{{ printf "%.0f" $values.B.Value }}'} are filled in per alert. Preview shows one rendered.</p>
        </div>
      </Section>

      <Section n={6} title="Who hears about it">
        <div className="space-y-3">
          <label className="flex items-start gap-2.5 text-[14px]"><input type="radio" name="routeMode" value="tree" checked={routeMode === 'tree'} onChange={() => setRouteMode('tree')} className="mt-1" />
            <span><span className="font-plate text-text">Through the routing tree</span> <span className="text-text-dim">matches its labels (instance, product…) against the routes.</span></span></label>
          <label className="flex items-start gap-2.5 text-[14px]"><input type="radio" name="routeMode" value="contact" checked={routeMode === 'contact'} onChange={() => setRouteMode('contact')} className="mt-1" />
            <span><span className="font-plate text-text">Straight to one contact point</span> <span className="text-text-dim">skips the tree.</span></span></label>
          {routeMode === 'contact' && (
            <div className="grid gap-4 pl-6 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5"><L htmlFor="r-recv">Contact point</L>
                <select id="r-recv" name="receiver" defaultValue={initial.route.mode === 'contact' ? initial.route.receiver : ''} className="field">
                  <option value="">Choose…</option>{receivers.map((r) => <option key={r} value={r}>{r}</option>)}
                </select></div>
              <div className="flex flex-col gap-1.5"><L htmlFor="r-rep">Repeat while firing, every</L>
                <input id="r-rep" name="repeatInterval" defaultValue={initial.route.mode === 'contact' ? initial.route.repeatInterval : ''} placeholder="4h (default)" className="field px-3" /></div>
            </div>
          )}
        </div>
      </Section>

      <section className="cabinet rounded-[4px] p-[5px]">
        <div className="face space-y-4 rounded-[2px] px-5 pb-5 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-plate mr-auto text-[18px] font-semibold text-text">Preview, then save</h2>
            <Btn name="intent" value="preview" busy="Running the query" pending={prev.pending}>Preview against live data</Btn>
          </div>
          <Result state={prev.state} />
          {prev.state.warnings && prev.state.warnings.length > 0 && (
            <ul className="space-y-1 text-[13.5px] text-warn">{prev.state.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
          )}
          {p && p.ok && (
            <div className="space-y-3">
              <p className="flex items-center gap-2.5 text-[15px] text-text">
                <span className="led" data-on={p.firing === 0 ? 'live' : p.storm === 'none' ? 'warn' : 'alarm'} aria-hidden />
                Right now it would fire for <strong className="tnum">{p.firing}</strong> of <span className="tnum">{p.total}</span> series.
                {p.storm !== 'none' && <span className="text-alarm"> That is a storm: {p.storm === 'refuse' ? 'saving is refused unless it starts in trial or paused' : 'saving asks you to confirm'}.</span>}
              </p>
              {p.rendered && (p.rendered.summary || p.rendered.description) && (
                <div className="rounded-[3px] bg-rail px-3 py-2 text-[14px]">
                  <p className="text-[12.5px] text-text-faint">The message, for the first series:</p>
                  <p className="font-medium text-text">{p.rendered.summary}</p>
                  {p.rendered.description && <p className="text-text-dim">{p.rendered.description}</p>}
                </div>
              )}
              <div className="max-h-[360px] overflow-auto rounded-[3px] bg-rail">
                <table className="w-full text-[13px]">
                  <thead><tr className="text-left text-text-faint"><th className="px-3 py-1.5 font-normal">Series</th><th className="px-3 py-1.5 text-right font-normal">Value</th><th className="px-3 py-1.5 font-normal">Goes to</th></tr></thead>
                  <tbody>
                    {p.series.slice(0, 60).map((s, i) => (
                      <tr key={i} className="border-t border-line-soft align-top">
                        <td className="px-3 py-1.5"><span className="flex items-start gap-2"><span className="led mt-[5px]" data-on={s.firing ? 'alarm' : 'live'} aria-hidden />
                          <span className="break-all font-mono text-[12px] text-text">{Object.entries(s.labels).filter(([k]) => k !== 'alertname').map(([k, v]) => `${k}=${v}`).join(', ')}</span></span></td>
                        <td className="tnum px-3 py-1.5 text-right text-text">{s.value === null ? '—' : Math.round(s.value * 100) / 100}</td>
                        <td className="px-3 py-1.5 text-text-dim">{s.firing ? s.deliveries.map((d) => d.receiver).join(', ') || 'nobody' : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          <div className="grid gap-4 border-t border-line-soft pt-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <L htmlFor="r-trial">Start in trial mode (sends only to MONTRA)</L>
              <select id="r-trial" name="trialHours" defaultValue={isNew ? '24' : ''} className="field">
                <option value="">No, live straight away</option><option value="6">Yes, for 6 hours</option><option value="24">Yes, for 24 hours</option><option value="72">Yes, for 3 days</option>
              </select>
            </div>
            <label className="flex items-center gap-2.5 self-end text-[14px] text-text-dim">
              <input type="checkbox" name="paused" value="1" defaultChecked={initial.paused} /> Save it paused
            </label>
          </div>
          {save.state.needsConfirm && (
            <label className="flex items-center gap-2.5 text-[14px] text-text"><input type="checkbox" name="stormOk" value="1" /> I expect this many</label>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Btn name="intent" value="save" main busy="Saving and checking" pending={save.pending}>{isNew ? 'Create rule' : 'Save changes'}</Btn>
            {pending && <span className="text-[13px] text-text-faint">Working…</span>}
          </div>
          <Result state={save.state} />
          <p className="text-[12.5px] text-text-faint">{describeRule(initial)} Saving records the previous version, checks what Grafana stored, and puts the old version back if it does not match.</p>
        </div>
      </section>
    </form>
  )
}
