'use client'

import { useActionState } from 'react'
import { createFirstAdmin, type FormState } from '@/lib/auth/actions'
import { Field, Outcome, Submit } from './form-bits'

export function SetupForm() {
  const [state, action] = useActionState<FormState, FormData>(createFirstAdmin, {})
  return (
    <form action={action} className="flex flex-col gap-4">
      <Field
        id="setup-code" label="Setup code" name="code" required autoFocus
        autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX"
        className="[&_input]:font-plate [&_input]:text-[16px] [&_input]:tracking-[0.01em]"
        hint="MONTRA printed it in the server log when it started, and saved it as setup-code.txt in its data folder. It proves you can reach the machine, not just this page."
      />
      <Field
        id="setup-username" label="Username" name="username" required
        autoComplete="username" autoCapitalize="none" spellCheck={false}
        defaultValue={state.values?.username}
        hint="Lowercase letters, digits, dot, dash or underscore."
      />
      <Field
        id="setup-password" label="Password" name="password" type="password" required minLength={12}
        autoComplete="new-password" hint="At least 12 characters."
      />
      <Field id="setup-confirm" label="Password again" name="confirm" type="password" required autoComplete="new-password" />
      <Outcome error={state.error} />
      <Submit main busy="Creating the account" className="mt-1 justify-center">Create admin account</Submit>
    </form>
  )
}
