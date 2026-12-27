'use client'

import { useActionState } from 'react'
import { openIncident, updateIncident, type SecState } from '@/app/(app)/security/actions'
import { Field, Outcome, Submit } from '@/components/auth/form-bits'
import type { Incident } from '@/lib/security/incident'

function Pick({ id, label, name, options, value }: { id: string; label: string; name: string; options: [string, string][]; value?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] text-text-dim">{label}</label>
      <select id={id} name={name} defaultValue={value} data-set className="field w-full">{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
    </div>
  )
}
function Note({ id, label, value }: { id: string; label: string; value?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 md:col-span-2">
      <label htmlFor={id} className="text-[13px] text-text-dim">{label}</label>
      <textarea id={id} name="note" rows={4} maxLength={4000} defaultValue={value} aria-describedby={`${id}-hint`} className="field h-auto w-full px-3 py-2 leading-relaxed" />
      <p id={`${id}-hint`} className="text-[12.5px] text-text-faint">Never put passwords, keys or personal data here.</p>
    </div>
  )
}
const DATA: [string, string][] = [['unknown', 'Not known yet'], ['yes', 'Yes, or probably'], ['no', 'No']]
const REPORT: [string, string][] = [['undecided', 'Not decided yet'], ['reported', 'Reported'], ['not-needed', 'Not needed, says counsel']]

export function NewIncident({ nowIst }: { nowIst: string }) {
  const [state, action] = useActionState<SecState, FormData>(openIncident, {})
  const v = state.values ?? {}
  return (
    <form action={action} className="grid gap-4 md:grid-cols-2">
      <Field id="in-title" className="md:col-span-2" label="What happened" name="title" required minLength={5} maxLength={120} defaultValue={v.title} placeholder="Unknown program on a database server" />
      <Field id="in-noticed" label="First noticed (Indian time)" name="noticedAt" type="datetime-local" required max={nowIst} defaultValue={v.noticedAt ?? nowIst} hint="Every legal deadline counts from here." />
      <Pick id="in-sev" label="How serious" name="severity" value={v.severity ?? 'high'} options={[['critical', 'Critical: attacker inside, or data lost'], ['high', 'High: likely attack'], ['medium', 'Medium: needs looking at']]} />
      <Field id="in-servers" label="Servers" name="servers" defaultValue={v.servers} spellCheck={false} hint="Names, separated by spaces or commas." />
      <Pick id="in-data" label="Personal data involved?" name="personalData" value={v.personalData ?? 'unknown'} options={DATA} />
      <Note id="in-note" label="What is known so far (optional)" value={v.note} />
      <div className="space-y-3 md:col-span-2"><Submit main busy="Recording">Record incident</Submit><Outcome error={state.error} /></div>
    </form>
  )
}

export function EditIncident({ i }: { i: Incident }) {
  const [state, action] = useActionState<SecState, FormData>(updateIncident, {})
  return (
    <form action={action} className="grid gap-4 md:grid-cols-2">
      <input type="hidden" name="id" value={i.id} />
      <Pick id="ed-status" label="Status" name="status" value={i.status} options={[['open', 'Open'], ['contained', 'Contained: cannot spread, not cleaned'], ['closed', 'Closed: cleaned and checked']]} />
      <Pick id="ed-data" label="Personal data involved?" name="personalData" value={i.personalData} options={DATA} />
      <Pick id="ed-cert" label="CERT-In report" name="certIn" value={i.certIn} options={REPORT} />
      <Pick id="ed-board" label="Data Protection Board report" name="board" value={i.board} options={REPORT} />
      <Note id="ed-note" label="Add a note" value={state.values?.note} />
      <div className="space-y-3 md:col-span-2"><Submit main busy="Saving">Save</Submit><Outcome ok={state.ok} error={state.error} /></div>
    </form>
  )
}
