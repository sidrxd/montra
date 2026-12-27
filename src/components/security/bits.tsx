import type { Layer, LayerView, Level } from '@/lib/security/assess'
import { cn } from '@/lib/utils'

export const LEVEL_WORD: Record<Level, string> = { act: 'Act now', soon: 'Fix soon', unknown: 'Not fully checked', ok: 'Nothing found' }
export const LEVEL_LED: Record<Level, string> = { act: 'alarm', soon: 'warn', unknown: 'unknown', ok: 'live' }
const LAYER_LED: Record<Exclude<Layer, null>, string> = { good: 'live', poor: 'warn', bad: 'alarm' }

export function LevelLamp({ level }: { level: Level }) {
  return <span className="led shrink-0" data-on={LEVEL_LED[level]} aria-hidden />
}

/** One layer of protection: a lamp when it was measured, a hatched slot when nobody knows. */
export function LayerLamp({ v, name }: { v: LayerView; name: string }) {
  return (
    <span className="inline-flex items-center" title={`${name}: ${v.text}`}>
      {v.state ? <span className="led" data-on={LAYER_LED[v.state]} aria-hidden /> : <span className="hatch block h-2.5 w-4 rounded-[1px] bg-rail" aria-hidden />}
      <span className="sr-only">{name}: {v.text}</span>
    </span>
  )
}

export function Card({ id, title, tape, lead, children, className }: { id: string; title: string; tape?: React.ReactNode; lead?: React.ReactNode; children?: React.ReactNode; className?: string }) {
  return (
    <section aria-labelledby={id} className={cn('cabinet rounded-[4px] p-[5px]', className)}>
      <div className="face h-full rounded-[2px] px-5 pb-5 pt-4">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 id={id} className="font-plate text-[18px] font-semibold text-text">{title}</h2>
          {tape && <span className="tape ml-auto">{tape}</span>}
        </header>
        {lead && <div className="mt-1.5 max-w-[76ch] text-[14px] leading-relaxed text-text-dim">{lead}</div>}
        {children && <div className="mt-3">{children}</div>}
      </div>
    </section>
  )
}

/** What happened, newest first. */
export function Log({ rows, most = 8 }: { rows: { id: string; tone: string; text: React.ReactNode; at: number }[]; most?: number }) {
  return (
    <>
      <ul className="divide-y divide-line-soft rounded-[3px] bg-rail">
        {rows.slice(0, most).map((r) => (
          <li key={r.id} className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 px-3 py-2 text-[14px] leading-relaxed sm:grid-cols-[auto_1fr_auto]">
            <span className="led mt-[7px]" data-on={r.tone} aria-hidden />
            <span className="min-w-0 break-words text-text-dim">{r.text}</span>
            <span className="tnum col-start-2 whitespace-nowrap text-[13px] text-text-faint sm:col-start-3">{ist(r.at)}</span>
          </li>
        ))}
      </ul>
      {rows.length > most && <p className="mt-2 text-[13px] text-text-faint">The newest {most} of {rows.length}.</p>}
    </>
  )
}

const IST = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
/** `24 Dec, 19:35 IST`, the same on the server and in every browser. */
export const ist = (t: number | string) => `${IST.format(new Date(t))} IST`
const DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })
/** `24 Dec`, where the hour says nothing. */
export const day = (t: number | string) => DAY.format(new Date(t))

export function ago(t: number, now: number): string {
  const m = Math.max(0, Math.round((now - t) / 60_000))
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`
}
