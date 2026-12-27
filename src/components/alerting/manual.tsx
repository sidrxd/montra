'use client'

import { startTransition, useActionState, type FormEvent, type ReactNode } from 'react'
import type { ActState } from '@/app/(app)/alerts/actions'

/**
 * Long forms submit by hand rather than through `<form action>`: React resets a form
 * after a form action, which would wipe a half-written rule after a preview or a refusal.
 * Every such form also carries method="post": a click before the page hydrates then sends a
 * native POST, never a GET that would put every field (secrets included) into the address bar,
 * the browser history and the server's access log.
 */
export function useManual(act: (s: ActState, fd: FormData) => Promise<ActState>) {
  const [state, dispatch, pending] = useActionState<ActState, FormData>(act, {})
  const submit = (fd: FormData) => startTransition(() => dispatch(fd))
  return { state, submit, pending }
}

export function formDataOf(e: FormEvent<HTMLFormElement>): FormData {
  e.preventDefault()
  const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null
  return new FormData(e.currentTarget, submitter)
}

export function Btn({ children, busy, pending, main, value, name, className = '' }: {
  children: ReactNode; busy: string; pending: boolean; main?: boolean; value?: string; name?: string; className?: string
}) {
  return (
    <button type="submit" name={name} value={value} disabled={pending} className={['switch', main ? 'border-cabinet-edge bg-cabinet text-text' : '', className].join(' ')}>
      {pending && <span className="led" data-on="locate" data-blink aria-hidden />}
      {pending ? busy : children}
    </button>
  )
}
