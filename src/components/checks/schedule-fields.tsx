'use client'

import { useState } from 'react'
import { DAY_NAMES, EVERY_MINUTES, runsPerMonth } from '@/lib/checks/schedule'
import type { Schedule } from '@/lib/checks/types'

const minutesWord = (m: number) => (m < 60 ? `${m} minutes` : m === 60 ? 'hour' : `${m / 60} hours`)

/** How often a check runs. Times are IST. `floor` greys out intervals the check may not use. */
export function ScheduleFields({ initial, floor = 5, tier, idPrefix = 'sch' }: { initial: Schedule; floor?: number; tier?: string; idPrefix?: string }) {
  const [kind, setKind] = useState(initial.kind)
  const [minutes, setMinutes] = useState(initial.kind === 'every' ? initial.minutes : 60)
  const [at, setAt] = useState(initial.kind === 'every' ? '07:00' : initial.at)
  const [day, setDay] = useState(initial.kind === 'weekly' ? initial.day : 1)
  const s: Schedule = kind === 'every' ? { kind, minutes } : kind === 'daily' ? { kind, at } : { kind, day, at }
  const runs = runsPerMonth(s)
  return (
    <fieldset className="space-y-2">
      <legend className="text-[13px] text-text-dim">Schedule (IST)</legend>
      <div className="flex flex-wrap items-end gap-2">
        <select aria-label="How often" name="schedKind" value={kind} onChange={(e) => setKind(e.target.value as Schedule['kind'])} className="field">
          <option value="every">Every …</option>
          <option value="daily">Daily at …</option>
          <option value="weekly">Weekly on …</option>
        </select>
        {kind === 'every' && (
          <select id={`${idPrefix}-min`} aria-label="Interval" name="schedMinutes" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="field">
            {EVERY_MINUTES.map((m) => <option key={m} value={m} disabled={tier !== 'metered' && m < floor}>{minutesWord(m)}{m < floor ? (tier === 'metered' ? ' (costs more)' : ' (too often for this check)') : ''}</option>)}
          </select>
        )}
        {kind === 'weekly' && (
          <select aria-label="Day" name="schedDay" value={day} onChange={(e) => setDay(Number(e.target.value))} className="field">
            {DAY_NAMES.map((d, i) => <option key={d} value={i}>{d}</option>)}
          </select>
        )}
        {kind !== 'every' && (
          <input aria-label="Time (HH:MM, 24-hour, IST)" name="schedAt" value={at} onChange={(e) => setAt(e.target.value)} placeholder="07:00" inputMode="numeric" pattern="([01]\d|2[0-3]):[0-5]\d" className="field w-24 px-3" autoComplete="off" />
        )}
      </div>
      <p className="text-[12.5px] text-text-faint">About {runs.toLocaleString('en-IN')} runs a month.{floor > 5 ? ` This check may run at most every ${minutesWord(floor)}.` : ''}</p>
    </fieldset>
  )
}
