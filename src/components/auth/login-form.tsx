'use client'

import { useActionState } from 'react'
import { signIn, signInCode, type FormState } from '@/lib/auth/actions'
import { Field, Outcome, Submit } from './form-bits'

export function LoginForm({ next }: { next: string }) {
  const [state, action] = useActionState<FormState, FormData>(signIn, {})
  if (state.ticket) return <CodeForm key={state.ticket} ticket={state.ticket} username={state.values?.username ?? ''} next={next} />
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

/** The second step, for accounts that have it. */
function CodeForm({ ticket, username, next }: { ticket: string; username: string; next: string }) {
  const [state, action] = useActionState<FormState, FormData>(signInCode, { ticket })
  // The five minutes are up, or the password changed: only starting again helps.
  const over = Boolean(state.error && !state.ticket)
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next} />
      <input type="hidden" name="ticket" value={state.ticket ?? ''} />
      <p className="text-[14px] leading-relaxed text-text-dim">
        Password accepted for <span className="font-plate text-[15px] text-text">{username}</span>. One more step.
      </p>
      {!over && (
        <Field
          id="login-code" label="Code from your authenticator app" name="code" required autoFocus
          autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} maxLength={14}
          hint="6 digits. Lost your phone? Enter one of your recovery codes instead."
        />
      )}
      <Outcome error={state.error} />
      {!over && <Submit main busy="Checking" className="mt-1 justify-center">Continue</Submit>}
      <button type="button" className="switch justify-center" onClick={() => window.location.reload()}>Start again</button>
    </form>
  )
}
