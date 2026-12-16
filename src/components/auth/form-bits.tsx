'use client'

import { useFormStatus } from 'react-dom'
import type { InputHTMLAttributes, ReactNode, Ref } from 'react'

/**
 * Form parts in the rack vocabulary: a field is a recessed cut-out with its
 * label printed above it; a result is a lamp and a sentence.
 */

export function Field({
  label, hint, id, className = '', ref, ...input
}: { label: string; hint?: ReactNode; id: string; ref?: Ref<HTMLInputElement> } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="text-[13px] text-text-dim">{label}</label>
      <input ref={ref} id={id} className="field w-full px-3" aria-describedby={hint ? `${id}-hint` : undefined} {...input} />
      {hint && <p id={`${id}-hint`} className="text-[12.5px] leading-relaxed text-text-faint">{hint}</p>}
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
