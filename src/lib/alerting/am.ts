import 'server-only'
import { aAct, aRead } from './http'
import { runChange, type RunResult } from './changes'
import type { AlertInstance, Silence } from './model'

const AM = '/api/alertmanager/grafana/api/v2'

/** Every alert instance Grafana's Alertmanager holds: firing, silenced or inhibited. */
export async function listInstances(): Promise<AlertInstance[]> {
  return aRead<AlertInstance[]>(`${AM}/alerts?active=true&silenced=true&inhibited=true&unprocessed=true`)
}

export async function listSilences(): Promise<Silence[]> {
  const s = await aRead<Silence[]>(`${AM}/silences`)
  const order = { active: 0, pending: 1, expired: 2 }
  return s.sort((a, b) => order[a.status.state] - order[b.status.state] || b.endsAt.localeCompare(a.endsAt))
}

export const MAX_SILENCE_HOURS = 24 * 7

export interface SilenceInput {
  matchers: Array<{ name: string; value: string; isRegex: boolean; isEqual: boolean }>
  hours: number
  comment: string
  startsAt?: string
}

export function silenceProblems(s: SilenceInput): string[] {
  const p: string[] = []
  if (!s.matchers.length) p.push('A silence needs at least one matcher, or it would silence everything.')
  for (const m of s.matchers) {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(m.name)) p.push(`"${m.name}" is not a label name.`)
    if (!m.value) p.push(`Give ${m.name || 'the matcher'} a value.`)
    if (m.isRegex) { try { new RegExp(m.value) } catch { p.push(`"${m.value}" is not a valid regular expression.`) } }
    if (m.isRegex && /^(\.\*|\.\+)$/.test(m.value)) p.push(`${m.name}=~"${m.value}" matches everything.`)
  }
  if (!(s.hours > 0)) p.push('Choose how long it lasts.')
  if (s.hours > MAX_SILENCE_HOURS) p.push(`A silence can last at most ${MAX_SILENCE_HOURS / 24} days. For planned, recurring quiet, use a mute timing.`)
  if (s.comment.trim().length < 3) p.push('Say why, in a few words. Whoever finds this silence later needs to know.')
  return p
}

export async function createSilence(s: SilenceInput, by: string): Promise<RunResult<Silence>> {
  const start = s.startsAt ? new Date(s.startsAt) : new Date()
  const end = new Date(start.getTime() + s.hours * 3600_000)
  const body = { matchers: s.matchers, startsAt: start.toISOString(), endsAt: end.toISOString(), createdBy: by, comment: s.comment.trim() }
  const label = s.matchers.map((m) => `${m.name}${m.isEqual ? '' : '!'}${m.isRegex ? '=~' : '='}${m.value}`).join(', ')
  let id = ''
  return runChange<Silence>({
    by, kind: 'silence', action: 'silence', key: 'silence', title: `Silence ${label}`, summary: `For ${s.hours} h: ${s.comment.trim()}`,
    before: null,
    apply: async () => { id = (await aAct<{ silenceID: string }>('POST', `${AM}/silences`, body)).silenceID },
    readBack: () => aRead<Silence>(`${AM}/silence/${id}`),
    check: (got) => (got && got.status.state !== 'expired' ? null : 'Grafana does not show the silence as active.'),
    restore: async () => { if (id) await aAct('DELETE', `${AM}/silence/${id}`) },
    track: false,
  })
}

export async function expireSilence(id: string, by: string): Promise<RunResult<Silence>> {
  const cur = await aRead<Silence>(`${AM}/silence/${encodeURIComponent(id)}`)
  const label = cur.matchers.map((m) => `${m.name}${m.isRegex ? '=~' : '='}${m.value}`).join(', ')
  return runChange<Silence>({
    by, kind: 'silence', action: 'expire', key: 'silence', title: `Silence ${label}`, summary: 'Ended early.', before: cur,
    apply: async () => { await aAct('DELETE', `${AM}/silence/${encodeURIComponent(id)}`) },
    readBack: () => aRead<Silence>(`${AM}/silence/${encodeURIComponent(id)}`),
    check: (got) => (got?.status.state === 'expired' ? null : 'Grafana still shows it as active.'),
    track: false,
  })
}
