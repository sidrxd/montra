import { acceptGuest } from '@/app/(app)/security/actions'
import type { GuestRow } from '@/lib/security/firewall'
import { Accept } from './accept'

const some = (list: string[], most = 5) => (list.length > most ? `${list.slice(0, most - 1).join(', ')} and ${list.length - most + 1} more` : list.join(', '))

function Rows({ rows }: { rows: GuestRow[] }) {
  return (
    <ul className="divide-y divide-line-soft rounded-[3px] bg-rail">
      {rows.map((g) => (
        <li key={g.address} className="flex flex-wrap items-start gap-x-3 gap-y-2 px-3 py-2.5 text-[14px] leading-relaxed">
          <span className="led mt-[7px] shrink-0" data-on={g.accepted ? 'live' : g.wide.length ? 'alarm' : 'warn'} aria-hidden />
          <div className="min-w-0 flex-1 basis-[240px]">
            <span className="tnum font-plate text-[15px] text-text">{g.address}</span>
            {g.customer && <span className="tape ml-2">May be a customer’s</span>}
            {g.wide.length > 0 && <span className="block text-text-dim">Every port on {some(g.wide)}</span>}
            {g.narrow.length > 0 && <span className="block text-text-dim">{g.ports.length === 1 ? 'Port' : 'Ports'} {g.ports.join(', ')} on {some(g.narrow)}</span>}
            <span className="block text-[13px] text-text-faint">In {g.firewalls.length === 1 ? 'the firewall' : 'the firewalls'} {g.firewalls.join(', ')}</span>
          </div>
          <Accept action={acceptGuest} about={{ address: g.address }} accepted={g.accepted} ask="Whose address is it?" says={g.address} />
        </li>
      ))}
    </ul>
  )
}

/** The widest are in sight, the rest are one click away. */
export function GuestList({ rows, most = 8 }: { rows: GuestRow[]; most?: number }) {
  return (
    <>
      <Rows rows={rows.slice(0, most)} />
      {rows.length > most && (
        <details className="mt-3">
          <summary className="cursor-pointer text-[13px] text-text-dim hover:text-text">Show {rows.length - most} more</summary>
          <div className="mt-2"><Rows rows={rows.slice(most)} /></div>
        </details>
      )}
    </>
  )
}
