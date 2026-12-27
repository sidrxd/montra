'use client'

import { useState } from 'react'
import { saveMuteAction, saveTemplateAction } from '@/app/(app)/alerts/actions'
import { Result } from './act-forms'
import { Btn, formDataOf, useManual } from './manual'
import type { MuteTiming } from '@/lib/alerting/model'

type Win = MuteTiming['time_intervals'][number]

export function MuteForm({ initial, isNew }: { initial: MuteTiming; isNew: boolean }) {
  const { state, submit, pending } = useManual(saveMuteAction)
  const [wins, setWins] = useState<Win[]>(initial.time_intervals.length ? initial.time_intervals : [{ times: [{ start_time: '01:00', end_time: '03:00' }], weekdays: ['sunday'] }])
  return (
    <form method="post" onSubmit={(e) => submit(formDataOf(e))} className="space-y-4">
      <input type="hidden" name="isNew" value={isNew ? '1' : ''} />
      <input type="hidden" name="version" value={initial.version ?? ''} />
      <div className="flex max-w-md flex-col gap-1.5">
        <label htmlFor="mt-name" className="text-[13px] text-text-dim">Name</label>
        <input id="mt-name" name="name" required defaultValue={initial.name} readOnly={!isNew} className="field px-3" placeholder="Sunday maintenance" />
      </div>
      <p className="text-[13.5px] text-text-dim">Notifications on routes using this timing are held during any of these windows. Within a window, every part you fill in must match (e.g. Sundays <em>and</em> 01:00–03:00). Empty parts mean “any”.</p>
      {wins.map((w, i) => (
        <div key={i} className="grid gap-3 rounded-[3px] bg-rail px-3 py-3 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-[13px] text-text-dim">From (HH:MM)<input name="start" defaultValue={w.times?.[0]?.start_time ?? ''} className="field px-3" placeholder="22:00" /></label>
          <label className="flex flex-col gap-1 text-[13px] text-text-dim">To (HH:MM)<input name="end" defaultValue={w.times?.[0]?.end_time ?? ''} className="field px-3" placeholder="23:59" /></label>
          <label className="flex flex-col gap-1 text-[13px] text-text-dim">Time zone<input name="location" defaultValue={w.location ?? ''} className="field px-3" placeholder="Asia/Kolkata (default UTC)" /></label>
          <label className="flex flex-col gap-1 text-[13px] text-text-dim">Weekdays<input name="weekdays" defaultValue={(w.weekdays ?? []).join(', ')} className="field px-3" placeholder="saturday, sunday or monday:friday" /></label>
          <label className="flex flex-col gap-1 text-[13px] text-text-dim">Days of month<input name="daysOfMonth" defaultValue={(w.days_of_month ?? []).join(', ')} className="field px-3" placeholder="1, 15 or 1:7" /></label>
          <label className="flex flex-col gap-1 text-[13px] text-text-dim">Months<input name="months" defaultValue={(w.months ?? []).join(', ')} className="field px-3" placeholder="january or 1:3" /></label>
          <label className="flex flex-col gap-1 text-[13px] text-text-dim">Years<input name="years" defaultValue={(w.years ?? []).join(', ')} className="field px-3" placeholder="2026 (for a one-off)" /></label>
          <div className="flex items-end"><button type="button" className="switch" onClick={() => setWins(wins.filter((_, j) => j !== i))} disabled={wins.length === 1}>Remove window</button></div>
        </div>
      ))}
      <button type="button" className="switch" onClick={() => setWins([...wins, {}])}>Add window</button>
      <div className="space-y-3"><Btn main busy="Saving and checking" pending={pending}>{isNew ? 'Create mute timing' : 'Save changes'}</Btn><Result state={state} /></div>
      <p className="text-[12.5px] text-text-faint">A mute timing does nothing until a route uses it: attach it on the Routing page.</p>
    </form>
  )
}

export function TemplateForm({ name, template, version, isNew }: { name: string; template: string; version?: string; isNew: boolean }) {
  const { state, submit, pending } = useManual(saveTemplateAction)
  return (
    <form method="post" onSubmit={(e) => submit(formDataOf(e))} className="space-y-4">
      <input type="hidden" name="isNew" value={isNew ? '1' : ''} />
      <input type="hidden" name="version" value={version ?? ''} />
      <div className="flex max-w-md flex-col gap-1.5">
        <label htmlFor="tp-name" className="text-[13px] text-text-dim">Name</label>
        <input id="tp-name" name="name" required defaultValue={name} readOnly={!isNew} className="field px-3" />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="tp-body" className="text-[13px] text-text-dim">Template (Go template syntax)</label>
        <textarea id="tp-body" name="template" rows={18} defaultValue={template} spellCheck={false} className="field h-auto min-h-[320px] px-3 py-2 font-mono text-[12.5px] leading-relaxed" />
      </div>
      <div className="space-y-3"><Btn main busy="Saving and checking" pending={pending}>{isNew ? 'Create template' : 'Save changes'}</Btn><Result state={state} /></div>
      <p className="text-[12.5px] text-text-faint">Grafana checks the syntax when it saves; a broken template is refused rather than stored. If someone else saved it since this page loaded, the save is refused.</p>
    </form>
  )
}
