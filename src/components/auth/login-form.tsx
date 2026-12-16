'use client'

import { useActionState } from 'react'
import { signIn, type FormState } from '@/lib/auth/actions'
import { Field, Outcome, Submit } from './form-bits'

export function LoginForm({ next }: { next: string }) {
  const [state, action] = useActionState<FormState, FormData>(signIn, {})
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next} />
      <Field
        id="login-username" label="Username" name="username" required autoFocus
        autoComplete="username" autoCapitalize="none" spellCheck={false}
        defaultValue={state.values?.username}
      />
      <Field id="login-password" label="Password" name="password" type="password" required autoComplete="current-password" />
      <Outcome error={state.error} />
      <Submit main busy="Signing in" className="mt-1 justify-center">Sign in</Submit>
    </form>
  )
}
