import type { Accepted } from './outside'
import type { Message } from './warnings'

/**
 * What the small watcher on each server reports: programs that run where none of ours
 * should, and new scheduled jobs. It looks every two minutes. Pure, so it can be tested.
 */

export type Sign = 'miner' | 'temp' | 'memory' | 'hidden' | 'job'
export interface Found {
  sign: Sign
  user: string
  file: string
  /** The program that started it. */
  from: string
  /** The container it runs in, or empty. */
  box: string
}
export interface Program extends Found { server: string; first: number; last: number }
export interface ProgramState {
  version: 1
  /** When each server's watcher last spoke. It does so at least once an hour. */
  heard: Record<string, number>
  programs: Record<string, Program>
  accepted: Record<string, Accepted>
  untold: string[]
  lastTellError?: string
}
export const EMPTY_PROGRAMS: ProgramState = { version: 1, heard: {}, programs: {}, accepted: {}, untold: [] }

const MIN = 60_000, DAY = 86_400_000

export const SIGN: Record<Sign, { what: string; why: string }> = {
  miner: { what: 'A program that looks like a crypto miner', why: 'It has the name of one, or talks to a mining pool.' },
  temp: { what: 'A program in a folder for temporary files', why: 'Ours do not run from there. Intruders’ often do, because anyone may write there.' },
  memory: { what: 'A program without a file', why: 'It exists only in memory, which is how intruders avoid leaving a file.' },
  hidden: { what: 'A program in a hidden place', why: 'Ordinary programs have no reason to hide.' },
  job: { what: 'Something new that starts by itself', why: 'A scheduled job or a service was added or changed. Intruders use these to come back.' },
}
const TREAT = 'If nobody on the team started it, treat it as a break-in: do not restart the server, take a snapshot, open an incident.'
export const adviceFor = (sign: Sign) => (sign === 'job' ? 'If nobody on the team did it, open an incident.' : TREAT)

/** Null when this is no report. A hacked server may write anything here, so it is kept short and only ever shown as text. */
export function readFound(text: string): Found[] | null {
  const [head, ...lines] = text.split('\n')
  if (head.trim() !== 'WATCH 1') return null
  const clean = (v = '') => v.replace(/[^\x20-\x7e]/g, '').trim().slice(0, 200)
  return lines.slice(0, 40).flatMap((l): Found[] => {
    const [sign, user, file, from, box] = l.split('\t').map(clean)
    return Object.hasOwn(SIGN, sign) && file ? [{ sign: sign as Sign, user: user ?? '', file, from: from ?? '', box: box ?? '' }] : []
  })
}

/** Numbers and random parts of a name change with every start, and are the same program. */
export const programKey = (server: string, f: Found) => [server, f.sign === 'job' ? 'job' : 'run', f.user, f.box, f.file.replace(/[0-9a-f]{6,}|\d+/gi, '#')].join('|')

const MOST = 60

export function hear(s: ProgramState, server: string, found: Found[], now: number): ProgramState {
  const programs = Object.fromEntries(Object.entries(s.programs).filter(([k, p]) => now - p.last < 30 * DAY || s.accepted[k]))
  const untold = [...s.untold]
  for (const f of found) {
    const key = programKey(server, f), had = programs[key]
    // A job is reported for some minutes after it changed, so a later report is another change. A program is news again after a day without it.
    const known = had && now - had.last < (f.sign === 'job' ? 15 * MIN : DAY)
    programs[key] = { ...f, server, first: known ? had.first : now, last: now }
    if (!known && !s.accepted[key] && !untold.includes(key)) untold.push(key)
  }
  // One server that writes without end must not fill the list.
  const own = Object.entries(programs).filter(([k, p]) => p.server === server && !s.accepted[k]).sort(([, a], [, b]) => b.last - a.last)
  for (const [k] of own.slice(MOST)) delete programs[k]
  return { ...s, heard: { ...s.heard, [server]: now }, programs, untold: untold.filter((k) => programs[k]) }
}

export interface ProgramRow extends Program { key: string; running: boolean; accepted?: Accepted }

/** The last week, most urgent first. */
export function programRows(s: ProgramState, now: number): ProgramRow[] {
  return Object.entries(s.programs).filter(([, p]) => now - p.last < 7 * DAY)
    .map(([key, p]): ProgramRow => ({ ...p, key, running: p.sign !== 'job' && now - p.last < 6 * MIN, accepted: s.accepted[key] }))
    .sort((a, b) => Number(Boolean(a.accepted)) - Number(Boolean(b.accepted)) || Number(a.sign === 'job') - Number(b.sign === 'job') || Number(b.running) - Number(a.running) || b.last - a.last)
}

/** Watchers that have not spoken for three hours: the server is down, or someone stopped them. */
export const quietWatchers = (s: ProgramState, now: number) => Object.entries(s.heard).filter(([, at]) => now - at > 180 * MIN).map(([n]) => n).sort()

export const whoAndWhere = (p: Found) => [p.user && `as ${p.user}`, p.from && `started by ${p.from}`, p.box && `in the container ${p.box}`].filter(Boolean).join(', ')

const SAY = 10
export function programMessage(list: Program[]): Message | null {
  if (!list.length) return null
  const urgent = list.some((p) => p.sign !== 'job')
  const servers = [...new Set(list.map((p) => p.server))], where = servers.length === 1 ? servers[0] : `${servers.length} servers`
  return {
    urgent,
    summary: list.some((p) => p.sign === 'miner') ? `A crypto miner may be running on ${where}` : urgent ? `A suspicious program on ${where}` : `A new scheduled job or service on ${where}`,
    lines: [
      ...list.slice(0, SAY).map((p) => `${p.server}: ${SIGN[p.sign].what.charAt(0).toLowerCase()}${SIGN[p.sign].what.slice(1)}: ${p.file}${whoAndWhere(p) ? ` (${whoAndWhere(p)})` : ''}`),
      ...(list.length > SAY ? [`and ${list.length - SAY} more, in MONTRA under Security, Warnings`] : []),
      adviceFor(urgent ? 'miner' : 'job'),
    ],
  }
}
