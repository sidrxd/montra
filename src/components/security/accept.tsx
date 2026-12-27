'use client'

import { useActionState, useState } from 'react'
import type { SecState } from '@/app/(app)/security/actions'
import { Field, Outcome, Submit } from '@/components/auth/form-bits'
import type { Accepted } from '@/lib/security/outside'

/** "This is meant to be so", with a reason and a name, so the next person does not have to ask. */
export function Accept({ action: save, about, accepted, ask, says }: {
  action: (s: SecState, fd: FormData) => Promise<SecState>
  /** Hidden fields that say what this is about. */
  about: Record<string, string | number>
  accepted?: Accepted
  ask: string
  /** Read out after "Mark as expected", because a list has many of these buttons. */
  says: string
}) {
  const [open, setOpen] = useState(false)
  const [state, action] = useActionState<SecState, FormData>(save, {})
  const hidden = Object.entries(about).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)
  if (accepted) {
    return (
      <form action={action} className="space-y-1.5">
        {hidden}<input type="hidden" name="intent" value="undo" />
        <p className="text-[13px] leading-snug text-text-dim">{accepted.reason} <span className="text-text-faint">({accepted.by})</span></p>
        <Submit busy="Undoing">Undo</Submit>
        <Outcome error={state.error} />
      </form>
    )
  }
  if (!open) return <button type="button" className="switch whitespace-nowrap" onClick={() => setOpen(true)}>Mark as expected<span className="sr-only">: {says}</span></button>
  return (
    <form action={action} className="max-w-[320px] space-y-2">
      {hidden}<input type="hidden" name="intent" value="accept" />
      <Field id={`why-${Object.values(about).join('-').replace(/[^A-Za-z0-9]+/g, '-')}`} label={ask} name="reason" required minLength={8} maxLength={160} autoFocus />
      <div className="flex gap-2"><Submit main busy="Saving">Save</Submit><button type="button" className="switch" onClick={() => setOpen(false)}>Cancel</button></div>
      <Outcome error={state.error} />
    </form>
  )
}
