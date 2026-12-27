'use client'

import { useFormStatus } from 'react-dom'
import type { InputHTMLAttributes, ReactNode, Ref } from 'react'

/**
 * Form parts in the rack vocabulary: a field is a recessed cut-out with its
 * label printed above it; a result is a lamp and a sentence.
 */

/**
 * For a field holding an API secret (a token, a webhook URL), never a person's password: a text
 * field masked on screen. Not type="password", because browsers fill a saved password into any
 * password field whatever `autocomplete` says, and saving would then replace a working token with
 * someone's MONTRA password. Password managers only act on password fields; the data-* attributes
 * cover the extensions that look further.
 */
export const SECRET_INPUT = {
  type: 'text', autoComplete: 'off', autoCorrect: 'off', autoCapitalize: 'none', spellCheck: false,
  'data-1p-ignore': 'true', 'data-lpignore': 'true', 'data-bwignore': 'true', 'data-form-type': 'other',
} as const
export const SECRET_MASK = '[-webkit-text-security:disc]'

export function Field({
  label, hint, error, id, className = '', ref, secret, ...input
}: {
  label: string
  hint?: ReactNode
  /** What is wrong with this field and how to put it right. Takes the hint's place. */
  error?: string | null
  id: string
  ref?: Ref<HTMLInputElement>
  secret?: boolean
} & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-[13px] text-text-dim">{label}</label>
      <input ref={ref} id={id} className={`field w-full px-3 ${secret ? SECRET_MASK : ''}`} aria-invalid={error ? true : undefined} aria-describedby={error || hint ? `${id}-hint` : undefined} {...input} {...(secret ? SECRET_INPUT : {})} />
      {(error || hint) && <p id={`${id}-hint`} className={`text-[12.5px] leading-relaxed ${error ? 'text-alarm' : 'text-text-faint'}`}>{error || hint}</p>}
    </div>
  )
}

/** The outcome of the last send: green lamp for done, red for refused. */
export function Outcome({ ok, error }: { ok?: string; error?: string }) {
  if (!ok && !error) return null
  return (
    <p role={error ? 'alert' : 'status'} className="flex items-start gap-2.5 text-[14px] leading-relaxed text-text">
      <span className="led mt-[6px] shrink-0" data-on={error ? 'alarm' : 'live'} aria-hidden />
      <span>{error ?? ok}</span>
    </p>
  )
}

/**
 * A submit switch. Seated (standing action) when it is the form's main act;
 * plain otherwise. While the form is sending, the pressed one says so and every
 * switch in the form holds still.
 */
export function Submit({
  children, busy, intent, main = false, className = '',
}: { children: ReactNode; busy: string; intent?: string; main?: boolean; className?: string }) {
  const { pending, data } = useFormStatus()
  const mine = pending && (intent === undefined || data?.get('intent') === intent)
  return (
    <button
      type="submit"
      name={intent ? 'intent' : undefined}
      value={intent}
      disabled={pending}
      className={['switch', main ? 'border-cabinet-edge bg-cabinet text-text' : '', className].join(' ')}
    >
      {mine && <span className="led" data-on="locate" data-blink aria-hidden />}
      {mine ? busy : children}
    </button>
  )
}
