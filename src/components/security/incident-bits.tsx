import { leftText, type Clock, type Incident } from '@/lib/security/incident'
import { ist } from './bits'

export const STATUS_WORD: Record<Incident['status'], string> = { open: 'Open', contained: 'Contained, not cleaned', closed: 'Closed' }
export const STATUS_LED: Record<Incident['status'], string> = { open: 'alarm', contained: 'warn', closed: 'live' }

export function ClockLine({ c }: { c: Clock }) {
  const done = c.state !== 'undecided'
  return (
    <p className="flex items-start gap-2.5 text-[14px] leading-relaxed text-text-dim">
      <span className="led mt-[7px] shrink-0" data-on={done ? 'live' : c.overdue ? 'alarm' : 'warn'} aria-hidden />
      <span>
        <span className="text-text">{c.label}: </span>
        {c.state === 'reported' ? 'reported' : c.state === 'not-needed' ? 'not needed, says counsel' : c.overdue ? <span className="text-alarm">deadline passed {leftText(c.left)}, no answer recorded</span> : <span className="tnum">{leftText(c.left)}</span>}
        {!done && <span className="tnum text-text-faint"> ({ist(c.due)})</span>}
      </span>
    </p>
  )
}
