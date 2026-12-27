import type { Message } from '../security/warnings'
import { redact } from './redact.ts'
import { STATUSES, STATUS_WORD, type DayReport, type Finding, type ServerReport } from './types.ts'

/** The one message of the morning. No log lines, and what the security checks found is only named: a chat has no two-step sign-in. Pure. */
const CRITICAL = 12, NEW = 12, ROOM = 3_300
const DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' })

const says = (f: Finding) => (f.key === 'investigation' ? 'under investigation, do not restart it.' : f.source === 'wazuh' || f.source === 'montra' ? 'a security finding, see MONTRA.' : redact(f.what).replace(/\s*\(https?:[^)]*\)/g, '').slice(0, 200))
const real = (s: ServerReport) => s.findings.filter((f) => f.level !== 'info')
function row(s: ServerReport, list: Finding[]): string {
  const lines = [...new Set(list.map(says))]
  return `${s.server}: ${lines.slice(0, 2).join(' ')}${lines.length > 2 ? ` And ${lines.length - 2} more.` : ''}`
}

export function dayMessage(r: DayReport, link: string): Message {
  const n = Object.fromEntries(STATUSES.map((x) => [x, r.servers.filter((s) => s.status === x).length]))
  const critical = r.servers.filter((s) => s.status === 'critical').sort((a, b) => fresh(b) - fresh(a))
  const others = r.servers.filter((s) => s.status !== 'critical' && fresh(s))
  const solved = r.servers.reduce((x, s) => x + s.solved.length, 0)
  const lines: string[] = []
  const part = (title: string, list: ServerReport[], most: number, of: (s: ServerReport) => Finding[]) => {
    if (!list.length) return
    lines.push(title, ...list.slice(0, most).map((s) => `- ${row(s, of(s))}`), ...(list.length > most ? [`- and ${list.length - most} more servers`] : []))
  }
  const keys = (r.everywhere ?? []).filter((e) => e.keys)
  if (keys.length) lines.push(`SSH KEYS were changed on ${Math.max(...keys.map((e) => e.servers))} servers. If nobody on the team did it, treat it as a break-in. See MONTRA.`)
  part('CRITICAL', critical, CRITICAL, (s) => real(s).filter((f) => f.level === 'critical'))
  part('NEW TODAY', others, NEW, (s) => real(s).filter((f) => f.change === 'new'))
  if (r.previous) lines.push(solved ? `Solved since ${DAY.format(Date.parse(r.previous))}: ${solved}` : `Nothing solved since ${DAY.format(Date.parse(r.previous))}.`)
  if (r.problems.length) lines.push(`Not everything could be read: ${redact(r.problems[0]).slice(0, 160)}${r.problems.length > 1 ? ` And ${r.problems.length - 1} more.` : ''}`)
  // The link is the last thing to go when it gets long.
  const end = link ? [`All servers: ${link.replace(/\/$/, '')}/analysis`] : []
  while (lines.join('\n').length > ROOM) lines.splice(lines.findLastIndex((l) => l.startsWith('- ')), 1)
  return { urgent: keys.length > 0 || critical.some((s) => fresh(s) > 0) || (!r.previous && critical.length > 0), summary: `Servers, ${DAY.format(Date.parse(r.day))}: ${STATUSES.map((x) => `${n[x]} ${STATUS_WORD[x].toLowerCase()}`).join(', ')}`, lines: [...lines, ...end] }
}
const fresh = (s: ServerReport) => real(s).filter((f) => f.change === 'new').length

export const missingMessage = (day: string, why: string | undefined, link: string): Message => ({
  urgent: true, summary: `No daily report for ${DAY.format(Date.parse(day))}`,
  lines: [`MONTRA tried four times and could not make it.${why ? ` ${redact(why).slice(0, 300)}` : ''}`, 'Until it works again, nobody is told about new problems this way.', ...(link ? [`${link.replace(/\/$/, '')}/analysis`] : [])],
})
