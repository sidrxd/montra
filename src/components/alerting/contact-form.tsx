'use client'

import { useState } from 'react'
import { saveContactAction } from '@/app/(app)/alerts/actions'
import { Result } from './act-forms'
import { Btn, formDataOf, useManual } from './manual'
import { SECRET_INPUT, SECRET_MASK } from '@/components/auth/form-bits'

interface Props {
  uid?: string
  name: string
  type: string
  settings: Record<string, string>
  secretsSet: string[]
  disableResolve: boolean
  baseHash?: string
  typeFields: Record<string, Array<[string, string, boolean]>>
  secretFields: Record<string, string[]>
}

export function ContactForm({ uid, name, type: t0, settings, secretsSet, disableResolve, baseHash, typeFields, secretFields }: Props) {
  const { state, submit, pending } = useManual(saveContactAction)
  const [type, setType] = useState(t0)
  return (
    <form method="post" onSubmit={(e) => submit(formDataOf(e))} className="grid gap-4 md:grid-cols-2">
      {uid && <input type="hidden" name="uid" value={uid} />}
      <input type="hidden" name="baseHash" value={baseHash ?? ''} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="cp-name" className="text-[13px] text-text-dim">Name</label>
        <input id="cp-name" name="name" required defaultValue={name} className="field px-3" autoComplete="off" data-1p-ignore="true" data-lpignore="true" />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="cp-type" className="text-[13px] text-text-dim">Type</label>
        <select id="cp-type" name="type" value={type} onChange={(e) => setType(e.target.value)} className="field" disabled={Boolean(uid)}>
          {Object.keys(typeFields).map((k) => <option key={k} value={k}>{k[0].toUpperCase() + k.slice(1)}</option>)}
        </select>
        {uid && <input type="hidden" name="type" value={type} />}
      </div>
      {(typeFields[type] ?? []).map(([k, label, required]) => {
        const secret = secretFields[type]?.includes(k)
        const isSet = secret && secretsSet.includes(k)
        return (
          <div key={`${type}-${k}`} className="flex flex-col gap-1.5">
            <label htmlFor={`cp-${k}`} className="text-[13px] text-text-dim">{label}{secret ? ' (secret)' : ''}{required && !isSet ? '' : ''}</label>
            <input id={`cp-${k}`} name={`set_${k}`} {...(secret ? SECRET_INPUT : { type: 'text', autoComplete: 'off', spellCheck: false })}
              defaultValue={secret ? '' : settings[k] ?? ''} placeholder={isSet ? 'Set. Leave blank to keep it.' : ''} className={`field px-3 ${secret ? SECRET_MASK : ''}`} />
          </div>
        )
      })}
      <label className="flex items-center gap-2.5 text-[14px] text-text-dim md:col-span-2">
        <input type="checkbox" name="disableResolve" value="1" defaultChecked={disableResolve} /> Do not send a message when the alert resolves
      </label>
      <div className="space-y-3 md:col-span-2">
        <Btn main busy="Saving and checking" pending={pending}>{uid ? 'Save changes' : 'Create contact point'}</Btn>
        <Result state={state} />
        <p className="text-[12.5px] text-text-faint">Secrets are sent to Grafana and never shown again, here or in exports.</p>
      </div>
    </form>
  )
}
