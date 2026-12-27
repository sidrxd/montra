'use client'

import { useActionState, useState } from 'react'
import {
  checksSettingsAction, deleteCheckAction, metricsTokenAction, pauseCheckAction, runNowAction, testMessageAction, type ChecksActState,
} from '@/app/(app)/third-parties/actions'
import { Field, Outcome as Line, Submit } from '@/components/auth/form-bits'
import type { Outcome } from '@/lib/checks/types'
import { CheckLamp } from './bits'

type Act = (s: ChecksActState, fd: FormData) => Promise<ChecksActState>
const useAct = (a: Act) => useActionState<ChecksActState, FormData>(a, {})

/** What a run found: lamp, reason, then the numbers. */
export function OutcomeView({ o }: { o: Outcome }) {
  return (
    <div className="space-y-1.5 rounded-[3px] bg-rail px-3 py-2.5 text-[14px]">
      <p className="flex items-start gap-2 text-text"><span className="mt-[6px]"><CheckLamp status={o.status} /></span><span>{o.reason}</span></p>
      <p className="text-[12.5px] text-text-faint">
        {[o.http != null ? `HTTP ${o.http}` : null, `${o.ms} ms`, o.kind ? `(${o.kind})` : null, o.value ? `${o.value.label}: ${o.value.n}${o.value.unit ? ` ${o.value.unit}` : ''}` : null].filter(Boolean).join(' · ')}
      </p>
      {o.excerpt && <p className="break-all font-mono text-[12px] text-text-faint">{o.excerpt}</p>}
    </div>
  )
}

export function ActResult({ state }: { state: ChecksActState }) {
  return (
    <div className="space-y-2 empty:hidden">
      <Line ok={state.ok} error={state.error} />
      {state.problems && state.problems.length > 0 && <ul className="list-disc space-y-1 pl-5 text-[13.5px] text-text-dim">{state.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {state.outcome && <OutcomeView o={state.outcome} />}
    </div>
  )
}

export function RunNow({ id, compact = false }: { id: string; compact?: boolean }) {
  const [state, action] = useAct(runNowAction)
  return (
    <form action={action} className={compact ? 'inline-block' : 'space-y-3'}>
      <input type="hidden" name="id" value={id} />
      <Submit busy="Running">Run now</Submit>
      {!compact && <ActResult state={state} />}
      {compact && (state.ok || state.error) && <span className="sr-only" role="status">{state.ok ?? state.error}</span>}
    </form>
  )
}

export function PauseResume({ id, enabled }: { id: string; enabled: boolean }) {
  const [state, action] = useAct(pauseCheckAction)
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="to" value={enabled ? 'pause' : 'resume'} />
      <Submit busy={enabled ? 'Pausing' : 'Resuming'}>{enabled ? 'Pause' : 'Resume'}</Submit>
      <ActResult state={state} />
    </form>
  )
}

export function DeleteCheck({ id, name }: { id: string; name: string }) {
  const [state, action] = useAct(deleteCheckAction)
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <Field id="del-check" label={`Type “${name}” to delete this check and its history`} name="confirm" autoComplete="off" spellCheck={false} />
      <Submit busy="Deleting">Delete check</Submit>
      <ActResult state={state} />
    </form>
  )
}

export function ChecksSettingsForm({ notifyTo, summaryAt, contactNames }: { notifyTo: string; summaryAt: string; contactNames: string[] }) {
  const [state, action] = useAct(checksSettingsAction)
  return (
    <form action={action} className="grid gap-4 md:grid-cols-2">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="ck-notify" className="text-[13px] text-text-dim">Send failure and recovery messages to</label>
        <select id="ck-notify" name="notifyTo" defaultValue={notifyTo} className="field">
          <option value="">Nobody (record only)</option>
          {contactNames.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <p className="text-[12.5px] text-text-faint">A Grafana contact point: the same Telegram, Slack or email that alerts use.</p>
      </div>
      <Field id="ck-summary" label="Daily summary at (IST, HH:MM)" name="summaryAt" defaultValue={summaryAt} placeholder="07:15" hint="Blank for no summary." autoComplete="off" />
      <div className="space-y-3 md:col-span-2">
        <Submit busy="Saving">Save</Submit>
        <ActResult state={state} />
      </div>
    </form>
  )
}

export function TestMessage() {
  const [state, action] = useActionState(testMessageAction, {})
  return (
    <form action={action} className="space-y-2">
      <Submit busy="Sending">Send a test message</Submit>
      <ActResult state={state} />
    </form>
  )
}

export function MetricsToken({ hasToken }: { hasToken: boolean }) {
  const [state, action] = useActionState(metricsTokenAction, {})
  const [armed, setArmed] = useState(false)
  return (
    <form action={action} className="space-y-3">
      {hasToken && !armed && !state.token
        ? <button type="button" className="switch" onClick={() => setArmed(true)}>Make a new token</button>
        : !state.token && <Submit busy="Making">{hasToken ? 'Replace the token (the old one stops working)' : 'Make a token'}</Submit>}
      <ActResult state={state} />
      {state.token && (
        <div className="space-y-1.5">
          <p className="text-[13px] text-text-dim">Copy it now; it is not shown again.</p>
          <input readOnly value={state.token} onFocus={(e) => e.currentTarget.select()} className="field w-full px-3 font-mono text-[13px]" aria-label="Metrics token" />
        </div>
      )}
    </form>
  )
}
