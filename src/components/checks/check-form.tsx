'use client'

import { startTransition, useActionState, type FormEvent } from 'react'
import { saveCheckAction, type ChecksActState } from '@/app/(app)/third-parties/actions'
import { SECRET_INPUT, SECRET_MASK } from '@/components/auth/form-bits'
import type { TemplateInfo } from '@/lib/checks/catalog'
import { PRODUCTS, type Schedule } from '@/lib/checks/types'
import { ScheduleFields } from './schedule-fields'
import { ActResult } from './act'

export interface FormInitial {
  id?: string
  name: string
  products: string[]
  values: Record<string, string>
  secretsSet: string[]
  schedule: Schedule
  enabled: boolean
  notify: boolean
  costAccepted: boolean
}

/**
 * Add or edit one check. Submits by hand, so a refusal or a test run never clears what was
 * typed (React resets a form after a form action). Secret fields are masked text fields that
 * password managers ignore; stored secrets are never sent here, and blank keeps them.
 */
export function CheckForm({ t, initial }: { t: TemplateInfo; initial: FormInitial }) {
  const [state, dispatch, pending] = useActionState<ChecksActState, FormData>(saveCheckAction, {})
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null)
    startTransition(() => dispatch(fd))
  }
  return (
    <form method="post" onSubmit={submit} className="space-y-5">
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      <input type="hidden" name="template" value={t.id} />
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="ck-name" className="text-[13px] text-text-dim">Name</label>
          <input id="ck-name" name="name" required defaultValue={initial.name} className="field px-3" autoComplete="off" data-1p-ignore="true" data-lpignore="true" placeholder={`${t.provider} (Product A)`} />
        </div>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-[13px] text-text-dim">Used by</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {PRODUCTS.map((p) => (
              <label key={p} className="flex items-center gap-1.5 text-[14px] text-text-dim">
                <input type="checkbox" name="products" value={p} defaultChecked={initial.products.includes(p)} /> {p}
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {t.fields.map((f) => {
          const isSet = f.secret && initial.secretsSet.includes(f.key)
          const id = `ck-${f.key}`
          const placeholder = isSet ? 'Set. Leave blank to keep it.' : f.placeholder ?? ''
          return (
            <div key={f.key} className={`flex min-w-0 flex-col gap-1.5 ${f.multiline ? 'md:col-span-2' : ''}`}>
              <label htmlFor={id} className="text-[13px] text-text-dim">{f.label}{f.secret ? ' (secret)' : ''}{f.required && !isSet ? '' : ' (optional)'}</label>
              {f.options ? (
                <select id={id} name={`set_${f.key}`} defaultValue={initial.values[f.key] ?? ''} className="field">
                  <option value="">{f.placeholder ? `${f.placeholder} (default)` : 'Choose'}</option>
                  {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : f.multiline ? (
                <textarea id={id} name={`set_${f.key}`} rows={f.secret ? 5 : 3} defaultValue={f.secret ? '' : initial.values[f.key] ?? ''} placeholder={placeholder}
                  className="field h-auto min-w-0 px-3 py-2 font-mono text-[12.5px]" spellCheck={false} autoComplete="off" data-1p-ignore="true" data-lpignore="true" />
              ) : (
                <input id={id} name={`set_${f.key}`} {...(f.secret ? SECRET_INPUT : { type: 'text', autoComplete: 'off', spellCheck: false })}
                  defaultValue={f.secret ? '' : initial.values[f.key] ?? ''} placeholder={placeholder} className={`field min-w-0 px-3 ${f.secret ? SECRET_MASK : ''}`} />
              )}
              {(f.hint || f.says) && <p className="text-[12.5px] text-text-faint">{f.hint ?? f.says}</p>}
            </div>
          )
        })}
      </div>

      <ScheduleFields initial={initial.schedule} floor={t.floor} tier={t.tier} idPrefix="ck" />

      <div className="space-y-2">
        {t.tier === 'metered' && (
          <label className="flex items-start gap-2.5 text-[14px] text-text-dim">
            <input type="checkbox" name="costAccepted" value="1" defaultChecked={initial.costAccepted} className="mt-1" />
            <span>I accept the cost of running this more often than hourly. {t.unitCost}</span>
          </label>
        )}
        <label className="flex items-center gap-2.5 text-[14px] text-text-dim">
          <input type="checkbox" name="notify" value="1" defaultChecked={initial.notify} /> Tell people when it starts failing and when it recovers
        </label>
        <label className="flex items-center gap-2.5 text-[14px] text-text-dim">
          <input type="hidden" name="enabled" value="0" />
          <input type="checkbox" name="enabled" value="1" defaultChecked={initial.enabled} /> Run on its schedule
        </label>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <button type="submit" name="intent" value="test" disabled={pending} className="switch">{pending ? 'Working' : 'Test without saving'}</button>
          <button type="submit" name="intent" value="save" disabled={pending} className="switch border-cabinet-edge bg-cabinet text-text">{initial.id ? 'Save changes' : 'Save check'}</button>
        </div>
        <ActResult state={state} />
        <p className="text-[12.5px] text-text-faint">Secrets are encrypted in MONTRA&rsquo;s data folder and never shown again, here or anywhere else.</p>
      </div>
    </form>
  )
}
