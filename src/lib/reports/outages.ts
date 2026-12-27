import type { Outage } from './types'

/**
 * Uptime Kuma tells MONTRA how each monitor is now and how long it was up today, not when it was down. So MONTRA
 * looks every minute and writes the times down. Pure.
 */
export interface KumaNotes { version: 1; lastAt?: number; /** By monitor. */ outages: Record<string, Outage[]> }
export const EMPTY_NOTES: KumaNotes = { version: 1, outages: {} }

const KEEP = 8 * 86_400_000
/** Not looked at for this long: what happened meanwhile is not known. */
const HOLE = 5 * 60_000

export function note(s: KumaNotes, monitors: { id: string; status: string | null }[], now: number): KumaNotes {
  const hole = s.lastAt !== undefined && now - s.lastAt > HOLE
  const outages: KumaNotes['outages'] = {}
  for (const [id, list] of Object.entries(s.outages)) {
    // After a hole nobody can say the old outage lasted until now, so it ends where it was last seen.
    const kept = list.map((o) => (!o.to && hole ? { ...o, to: s.lastAt! } : o)).filter((o) => now - (o.to ?? now) < KEEP)
    if (kept.length) outages[id] = kept
  }
  for (const m of monitors) {
    const list = outages[m.id] ?? [], open = list.find((o) => !o.to)
    // "Pending" is a failed check being tried again: neither up nor down yet.
    if (m.status === 'down' && !open) outages[m.id] = [...list, { from: now, ...(s.lastAt === undefined || hole ? { earlier: true as const } : {}) }]
    else if ((m.status === 'up' || m.status === 'maintenance') && open) outages[m.id] = list.map((o) => (o === open ? { ...o, to: now } : o))
  }
  return { version: 1, lastAt: now, outages }
}
