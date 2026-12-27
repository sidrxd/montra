'use client'

import { useActionState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { makeNowAction, reportSettingsAction, sendNowAction, type ReportActState } from '@/app/(app)/analysis/actions'
import { Field, Outcome, Submit } from '@/components/auth/form-bits'

/** Makes today's report again, and follows it until it is there. */
export function MakeNow({ running }: { running: boolean }) {
  const [state, action] = useActionState<ReportActState>(makeNowAction, {})
  const router = useRouter()
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => router.refresh(), 4_000)
    return () => clearInterval(t)
  }, [running, router])
  if (running) return <span role="status" className="flex h-8 items-center gap-2 text-[13px] text-text-dim"><span className="led" data-on="locate" data-blink aria-hidden />Making the report</span>
  return (
    <form action={action} className="flex items-center gap-3">
      <Outcome error={state.error} />
      <Submit busy="Starting">Make it now</Submit>
    </form>
  )
}

export function DayPicker({ day, days }: { day: string; days: { day: string; label: string }[] }) {
  const router = useRouter()
  return (
    <label className="flex items-center gap-2 text-[13px] text-text-dim">
      <span className="max-sm:sr-only">Day</span>
      <select value={day} onChange={(e) => router.push(e.target.value === days[0]?.day ? '/analysis' : `/analysis/day/${e.target.value}`)} className="field h-8 pl-2.5 pr-8 text-[14px] text-text">
        {days.map((d) => <option key={d.day} value={d.day}>{d.label}</option>)}
      </select>
    </label>
  )
}

export interface FormSettings { on: boolean; at: string; skip: string[]; ai: boolean; tokens: number; notifyTo: string }
const Check = ({ name, on, children }: { name: string; on: boolean; children: React.ReactNode }) => (
  <label className="flex items-start gap-2.5 text-[14px] text-text"><input type="checkbox" name={name} value="yes" defaultChecked={on} className="mt-[3px] size-4 accent-[var(--accent)]" /><span>{children}</span></label>
)

/** `openToAll`: the gateway answers without a key. Null when it did not answer. */
export function ReportSettingsForm({ on, at, skip, ai, tokens, notifyTo, channels, spent, openToAll }: FormSettings & { channels: string[] | null; spent: number; openToAll: boolean | null }) {
  const [state, action] = useActionState<ReportActState, FormData>(reportSettingsAction, {})
  return (
    <form action={action} className="max-w-[520px] space-y-6">
      <fieldset className="space-y-4">
        <Check name="on" on={on}>Make a report every morning</Check>
        <Field id="at" label="Time, in India (24-hour)" name="at" type="time" defaultValue={at} required />
        <Field id="skip" label="Servers to leave out, separated by commas" name="skip" defaultValue={skip.join(', ')} />
      </fieldset>
      <fieldset className="space-y-3">
        <legend className="mb-3 font-plate text-[16px] font-semibold text-text">Message</legend>
        <label htmlFor="notifyTo" className="block text-[13px] text-text-dim">Send one message a day to</label>
        <select id="notifyTo" name="notifyTo" defaultValue={notifyTo} className="field w-full pl-3 pr-8">
          <option value="">Nobody</option>
          {[...new Set([...(channels ?? []), ...(notifyTo ? [notifyTo] : [])])].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <p className="text-[12.5px] leading-relaxed text-text-faint">{channels ? 'The channels alerts already use in Grafana. Totals, critical servers and what is new. Security findings are only mentioned, never described.' : 'Grafana did not answer, so its channels cannot be listed now.'}</p>
      </fieldset>
      <fieldset className="space-y-4">
        <legend className="mb-3 font-plate text-[16px] font-semibold text-text">Explanations by AI</legend>
        <Check name="ai" on={ai}>For each server with a problem, write the likely cause and what to check</Check>
        <p className="text-[12.5px] leading-relaxed text-text-faint">The findings of these servers go to our model gateway, with passwords, keys, e-mail addresses and phone numbers blanked. Nothing goes out about servers under investigation or servers that may belong to a customer. The AI never decides a status.</p>
        {openToAll !== false && (
          <p className="flex items-start gap-2.5 text-[14px] leading-relaxed text-text-dim"><span className="led mt-[7px] shrink-0" data-on={openToAll ? 'warn' : 'unknown'} aria-hidden />{openToAll ? 'The gateway answers anybody, without a key: whoever finds its address uses it at our cost. Switch on “require a key” there.' : 'The gateway did not answer just now.'}</p>
        )}
        <Field id="tokens" label="At most this many tokens a day" name="tokens" inputMode="numeric" defaultValue={tokens.toLocaleString('en-IN')} hint={`Used today: ${spent.toLocaleString('en-IN')}. The worst servers come first; when the limit is reached, the others keep their findings without an explanation.`} required />
      </fieldset>
      <Submit main busy="Saving">Save</Submit>
      <Outcome ok={state.ok} error={state.error} />
    </form>
  )
}

export function SendNow({ to }: { to: string }) {
  const [state, action] = useActionState<ReportActState>(sendNowAction, {})
  return <form action={action} className="space-y-2"><Submit busy="Sending">Send the newest report’s message to {to} now</Submit><Outcome ok={state.ok} error={state.error} /></form>
}
