'use client'

import { useActionState, useState, type ReactNode } from 'react'
import Link from 'next/link'
import {
  adoptBaselineAction, alertingSettingsAction, bulkAction, deleteContactAction, deleteMuteAction, deleteRuleAction, deleteTemplateAction,
  expireSilenceAction, exportNowAction, groupIntervalAction, lockAction, pauseRuleAction, restoreVersionAction, silenceAction,
  testContactAction, trialAction, undoChangeAction, type ActState,
} from '@/app/(app)/alerts/actions'
import { Field, Outcome, Submit } from '@/components/auth/form-bits'
import { Btn, formDataOf, useManual } from './manual'

type Act = (s: ActState, fd: FormData) => Promise<ActState>

/** The outcome of an action: a lamp and a sentence, then any problems as a list. */
export function Result({ state }: { state: ActState }) {
  return (
    <div className="space-y-2 empty:hidden">
      <Outcome ok={state.ok} error={state.error ?? state.needsConfirm} />
      {state.problems && state.problems.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-[13.5px] text-text-dim">{state.problems.map((p) => <li key={p}>{p}</li>)}</ul>
      )}
      {state.changeId && <p className="text-[12.5px] text-text-faint">Recorded as change <Link className="underline" href={`/alerts/changes#${state.changeId}`}>{state.changeId}</Link>.</p>}
    </div>
  )
}

function useAct(a: Act) { return useActionState<ActState, FormData>(a, {}) }

export function PauseButton({ uid, paused }: { uid: string; paused: boolean }) {
  const [state, action] = useAct(pauseRuleAction)
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="uid" value={uid} />
      <input type="hidden" name="paused" value={paused ? '0' : '1'} />
      <Submit busy={paused ? 'Resuming' : 'Pausing'} main={paused}>{paused ? 'Resume' : 'Pause'}</Submit>
      <Result state={state} />
    </form>
  )
}

export function TrialForm({ uid, inTrial }: { uid: string; inTrial: boolean }) {
  const [state, action] = useAct(trialAction)
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="uid" value={uid} />
      {inTrial ? (
        <div className="flex flex-wrap gap-2">
          <input type="hidden" name="do" value="promote" />
          <Submit main busy="Promoting">Promote to live</Submit>
        </div>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="trial-hours" className="text-[13px] text-text-dim">Trial for</label>
            <select id="trial-hours" name="hours" defaultValue="24" className="field w-40">
              <option value="6">6 hours</option><option value="24">24 hours</option><option value="72">3 days</option><option value="168">7 days</option>
            </select>
          </div>
          <Submit busy="Starting trial">Start trial</Submit>
        </div>
      )}
      <Result state={state} />
    </form>
  )
}

export function RestoreVersion({ uid, version }: { uid: string; version: number }) {
  const [state, action] = useAct(restoreVersionAction)
  const [armed, setArmed] = useState(false)
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="uid" value={uid} />
      <input type="hidden" name="version" value={version} />
      {armed ? (
        <span className="flex flex-wrap gap-2"><Submit main busy="Restoring">Restore version {version}</Submit><button type="button" className="switch" onClick={() => setArmed(false)}>Keep current</button></span>
      ) : <button type="button" className="switch h-8" onClick={() => setArmed(true)}>Restore</button>}
      <Result state={state} />
    </form>
  )
}

/** Deleting needs the exact name typed: a stray click cannot do it. */
function TypedDelete({ act, hidden, name, noun, children }: { act: Act; hidden: Record<string, string>; name: string; noun: string; children?: ReactNode }) {
  const [state, action] = useAct(act)
  return (
    <form action={action} className="space-y-3">
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {children}
      <Field id={`del-${noun}`} label={`Type “${name}” to delete this ${noun}`} name="confirm" autoComplete="off" spellCheck={false} />
      <Submit busy="Deleting">Delete {noun}</Submit>
      <Result state={state} />
    </form>
  )
}

export const DeleteRule = ({ uid, title, baseHash }: { uid: string; title: string; baseHash?: string }) =>
  <TypedDelete act={deleteRuleAction} hidden={{ uid, baseHash: baseHash ?? '' }} name={title} noun="rule" />
export const DeleteContact = ({ uid, name }: { uid: string; name: string }) =>
  <TypedDelete act={deleteContactAction} hidden={{ uid, name }} name={name} noun="contact point" />
export const DeleteTemplate = ({ name }: { name: string }) =>
  <TypedDelete act={deleteTemplateAction} hidden={{ name }} name={name} noun="template" />

export function DeleteMute({ name }: { name: string }) {
  const [state, action] = useAct(deleteMuteAction)
  const [armed, setArmed] = useState(false)
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="name" value={name} />
      {armed ? <span className="flex gap-2"><Submit main busy="Deleting">Delete {name}</Submit><button type="button" className="switch" onClick={() => setArmed(false)}>Keep</button></span>
        : <button type="button" className="switch" onClick={() => setArmed(true)}>Delete</button>}
      <Result state={state} />
    </form>
  )
}

export function TestContact({ name }: { name: string }) {
  const [state, action] = useAct(testContactAction)
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="name" value={name} />
      <Submit busy="Sending">Send a test message</Submit>
      <Result state={state} />
    </form>
  )
}

const OPS_UI = [['=', 'equals'], ['!=', 'is not'], ['=~', 'matches regex'], ['!~', 'does not match']] as const

/** New silence. Prefilled from a host, a rule or a firing alert; an end and a reason are required. */
export function SilenceForm({ initial }: { initial: Array<{ name: string; op: string; value: string }> }) {
  const { state, submit, pending } = useManual(silenceAction)
  const [rows, setRows] = useState(initial.length ? initial : [{ name: 'instance', op: '=', value: '' }])
  return (
    <form method="post" onSubmit={(e) => submit(formDataOf(e))} className="space-y-4">
      <div className="space-y-2">
        <p className="text-[13px] text-text-dim">Silence alerts whose labels match all of these</p>
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1.4fr)_auto] gap-2">
            <input aria-label="Label" name="mName" defaultValue={r.name} className="field min-w-0 px-3" spellCheck={false} />
            <select aria-label="Match" name="mOp" defaultValue={r.op} className="field min-w-0">{OPS_UI.map(([v, w]) => <option key={v} value={v}>{w}</option>)}</select>
            <input aria-label="Value" name="mValue" defaultValue={r.value} className="field min-w-0 px-3" spellCheck={false} />
            <button type="button" className="switch" aria-label="Remove matcher" onClick={() => setRows(rows.filter((_, k) => k !== i))} disabled={rows.length === 1}>×</button>
          </div>
        ))}
        <button type="button" className="switch" onClick={() => setRows([...rows, { name: '', op: '=', value: '' }])}>Add matcher</button>
      </div>
      <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="sil-hours" className="text-[13px] text-text-dim">For</label>
          <select id="sil-hours" name="hours" defaultValue="2" className="field">
            <option value="0.5">30 minutes</option><option value="1">1 hour</option><option value="2">2 hours</option><option value="4">4 hours</option>
            <option value="8">8 hours</option><option value="24">1 day</option><option value="72">3 days</option><option value="168">7 days (the most)</option>
          </select>
        </div>
        <Field id="sil-comment" label="Why (shown to whoever finds this silence)" name="comment" required placeholder="Planned restart of nginx" />
      </div>
      <Btn main busy="Silencing" pending={pending}>Silence</Btn>
      <Result state={state} />
    </form>
  )
}

export function ExpireSilence({ id }: { id: string }) {
  const [state, action] = useAct(expireSilenceAction)
  return (
    <form action={action} className="space-y-1">
      <input type="hidden" name="id" value={id} />
      <Submit busy="Ending">End now</Submit>
      <Result state={state} />
    </form>
  )
}

export function UndoChange({ id }: { id: string }) {
  const [state, action] = useAct(undoChangeAction)
  const [armed, setArmed] = useState(false)
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      {armed ? <span className="flex gap-2"><Submit main busy="Undoing">Undo this change</Submit><button type="button" className="switch" onClick={() => setArmed(false)}>Keep</button></span>
        : <button type="button" className="switch h-8" onClick={() => setArmed(true)}>Undo</button>}
      <Result state={state} />
    </form>
  )
}

export function AdoptBaseline() {
  const [state, action] = useAct(adoptBaselineAction)
  return (
    <form action={action} className="space-y-3">
      <Field id="adopt" label="Type ADOPT to record Grafana’s current state as known" name="confirm" autoComplete="off" />
      <Submit busy="Recording">Adopt current state</Submit>
      <Result state={state} />
    </form>
  )
}

export function ExportNow() {
  const [state, action] = useActionState<ActState, FormData>(async () => exportNowAction(), {})
  return (
    <form action={action} className="space-y-2">
      <Submit busy="Exporting">Export now</Submit>
      <Result state={state} />
    </form>
  )
}

export function AlertingSettings({ publicUrl, announceTo, contactNames }: { publicUrl: string; announceTo: string; contactNames: string[] }) {
  const [state, action] = useAct(alertingSettingsAction)
  return (
    <form action={action} className="grid gap-4 md:grid-cols-2">
      <Field id="pub" label="MONTRA’s address, as Grafana reaches it" name="publicUrl" defaultValue={publicUrl} placeholder="https://montra.example.com" spellCheck={false}
        hint="Trial mode sends to this address + /api/alerting/trial." />
      <div className="flex min-w-0 flex-col gap-1.5">
        <label htmlFor="ann" className="text-[13px] text-text-dim">Announce every change to</label>
        <select id="ann" name="announceTo" defaultValue={announceTo} className="field w-full">
          <option value="">Nobody (record only)</option>
          {contactNames.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <p className="text-[12.5px] text-text-faint">One line per change, sent through that contact point.</p>
      </div>
      <div className="space-y-3 md:col-span-2"><Submit main busy="Saving">Save</Submit><Result state={state} /></div>
    </form>
  )
}

export function LockForm({ counts }: { counts: string }) {
  const [state, action] = useAct(lockAction)
  return (
    <form action={action} className="space-y-3">
      <p className="text-[14px] leading-relaxed text-text-dim">Rewrites {counts} as they are now, marked as provisioned. Grafana’s own UI then shows them read-only, and MONTRA becomes the only place to change them. <strong className="text-text">Grafana cannot unmark them:</strong> undoing means deleting and re-creating each one, which loses its version history.</p>
      <Field id="lock-confirm" label="Type LOCK to confirm" name="confirm" autoComplete="off" />
      <Submit busy="Locking">Lock Grafana’s alerting UI</Submit>
      <Result state={state} />
    </form>
  )
}

export function GroupInterval({ folderUID, group, interval }: { folderUID: string; group: string; interval: number }) {
  const [state, action] = useAct(groupIntervalAction)
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="folderUID" value={folderUID} />
      <input type="hidden" name="group" value={group} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="gi" className="text-[13px] text-text-dim">Evaluate every (seconds)</label>
        <input id="gi" name="interval" type="number" min={10} max={3600} defaultValue={interval} className="field w-32 px-3" />
      </div>
      <Submit busy="Saving">Save interval</Submit>
      <div className="basis-full"><Result state={state} /></div>
    </form>
  )
}

/** Operators may pause and resume in bulk; severity and contact point are admin changes. */
export function BulkBar({ uids, receivers, admin, onDone }: { uids: string[]; receivers: string[]; admin: boolean; onDone?: (said: ActState) => void }) {
  const [state, action] = useActionState<ActState, FormData>(async (s, fd) => { const r = await bulkAction(s, fd); if (r.ok) onDone?.(r); return r }, {})
  const [op, setOp] = useState('pause')
  return (
    <form action={action} className="cabinet space-y-3 rounded-[4px] px-4 py-3">
      {uids.map((u) => <input key={u} type="hidden" name="uid" value={u} />)}
      <div className="flex flex-wrap items-end gap-2">
        <p className="font-plate text-[15px] text-text">{uids.length} selected</p>
        <select aria-label="Change" name="op" value={op} onChange={(e) => setOp(e.target.value)} className="field">
          <option value="pause">Pause</option><option value="resume">Resume</option>
          {admin && <><option value="severity">Set severity</option><option value="receiver">Set contact point</option></>}
        </select>
        {op === 'severity' && (
          <select aria-label="Severity" name="value" className="field">
            <option value="normalize">Normalize to critical / major / minor / info</option>
            <option value="critical">critical</option><option value="major">major</option><option value="minor">minor</option><option value="info">info</option>
          </select>
        )}
        {op === 'receiver' && (
          <select aria-label="Contact point" name="value" className="field">
            <option value="">Routing tree</option>{receivers.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        )}
        <input aria-label={`Type ${uids.length} to confirm`} name="confirm" placeholder={`type ${uids.length}`} className="field w-28 px-3" autoComplete="off" />
        <Submit main busy="Applying">Apply to {uids.length}</Submit>
      </div>
      <Result state={state} />
    </form>
  )
}
