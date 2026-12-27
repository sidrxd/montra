import type { Serious } from '../security/warnings'

/**
 * One warning on very many servers at once is one event, nearly always our own maintenance. It is said once, at the top of the report, and stays on each server as
 * information. Never dropped: whoever breaks in could use the same words. Pure.
 */
export interface Everywhere { title: string; servers: number; last: number; /** Who may sign in was changed. That goes into the message too. */ keys?: true }

const MANY = 10
/** The same command is written a little differently from server to server: quotes, /bin or /usr/bin. */
const same = (e: Serious) => `${e.rule}|${e.path ?? ''}|${e.title.toLowerCase().replaceAll('/usr/bin/', '/bin/').replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 160)}`

export function everywhere(list: Serious[]): { all: Everywhere[]; is: (e: Serious) => boolean } {
  const by = new Map<string, Serious[]>()
  // Critical ones are never folded together: each server has to be looked at.
  for (const e of list) if (e.level !== 'critical') by.set(same(e), [...(by.get(same(e)) ?? []), e])
  const wide = new Map([...by].filter(([, l]) => new Set(l.map((e) => e.server)).size >= MANY))
  return {
    all: [...wide.values()].map((l) => ({ title: l[0].title.slice(0, 200), servers: new Set(l.map((e) => e.server)).size, last: Math.max(...l.map((e) => e.at)), ...(l[0].path?.includes('/.ssh/') ? { keys: true as const } : {}) })),
    is: (e) => wide.has(same(e)),
  }
}
