'use client'

import { useActionState, useState } from 'react'
import { addAccount, changeOwnPassword, removeAccount, type FormState } from '@/lib/auth/actions'
import { Field, Outcome, Submit } from '@/components/auth/form-bits'

/** The account forms. Lists and facts are drawn by the pages on the server. */

export function AddAccountForm() {
  const [state, action] = useActionState<FormState, FormData>(addAccount, {})
  return (
    <form action={action} className="grid gap-4 md:grid-cols-2">
      <Field id="acc-username" label="Username" name="username" required autoFocus autoComplete="off" autoCapitalize="none" spellCheck={false} defaultValue={state.values?.username} hint="Lowercase letters, digits, dot, dash or underscore." />
      <div className="flex min-w-0 flex-col gap-1.5">
        <label htmlFor="acc-role" className="text-[13px] text-text-dim">Role</label>
        <select id="acc-role" name="role" defaultValue={state.values?.role ?? 'viewer'} data-set className="field w-full">
          <option value="viewer">Viewer: reads the dashboards</option>
          <option value="operator">Operator: also silences and pauses alerts (on call)</option>
          <option value="admin">Admin: also alert configuration, connections, accounts and the terminal</option>
        </select>
      </div>
      <Field id="acc-password" label="Starting password" name="password" type="password" required minLength={12} autoComplete="new-password" hint="At least 12 characters. They can change it after signing in." />
      <Field id="acc-confirm" label="Starting password again" name="confirm" type="password" required autoComplete="new-password" />
      <div className="space-y-3 md:col-span-2">
        <Submit main busy="Creating">Create account</Submit>
        <Outcome error={state.error} />
      </div>
    </form>
  )
}

/** Two presses, because removing an account cannot be undone from here. */
export function RemoveAccountForm({ username }: { username: string }) {
  const [armed, setArmed] = useState(false)
  const [state, action] = useActionState<FormState, FormData>(removeAccount, {})
  return (
    <div className="space-y-3">
      {!armed ? (
        <button type="button" className="switch border-cabinet-edge bg-cabinet text-text" onClick={() => setArmed(true)}>Remove {username}</button>
      ) : (
        <form action={action} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="username" value={username} />
          <span className="text-[14px] text-text">Remove {username} and sign them out everywhere?</span>
          <Submit main busy="Removing">Yes, remove</Submit>
          <button type="button" className="switch" onClick={() => setArmed(false)}>Keep</button>
        </form>
      )}
      <Outcome error={state.error} />
    </div>
  )
}

export function PasswordForm() {
  const [state, action] = useActionState<FormState, FormData>(changeOwnPassword, {})
  return (
    <form action={action} className="grid gap-4 md:grid-cols-3">
      <Field id="pw-current" label="Current password" name="current" type="password" required autoComplete="current-password" />
      <Field id="pw-new" label="New password" name="password" type="password" required minLength={12} autoComplete="new-password" hint="At least 12 characters." />
      <Field id="pw-confirm" label="New password again" name="confirm" type="password" required autoComplete="new-password" />
      <div className="space-y-3 md:col-span-3">
        <Submit main busy="Changing">Change password</Submit>
        <Outcome ok={state.ok} error={state.error} />
      </div>
    </form>
  )
}
