'use server'

import { redirect } from 'next/navigation'
import { refresh } from 'next/cache'
import { rateLimited } from '@/lib/alerting/changes'
import { testContactPoint } from '@/lib/alerting/notify'
import { getCloud } from '@/lib/security/digitalocean'
import { securityOrReason } from '@/lib/security/gate'
import { parseIst, type Incident, type ReportState } from '@/lib/security/incident'
import { portKey } from '@/lib/security/outside'
import { outsideOff, outsideRunning, runOutside, securityNotifyTo } from '@/lib/security/prober'
import { audit, getIncident, newIncidentId, readGuests, readOpenState, readOutside, readPrograms, readWebState, saveIncident, writeGuests, writeOpenState, writeOutside, writePrograms, writeWebState } from '@/lib/security/store'

export interface SecState { ok?: string; error?: string; values?: Record<string, string> }

const s = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim()

async function gate() {
  const who = await securityOrReason()
  if ('error' in who) return who
  if (rateLimited(who.user.username)) return { error: 'Too many changes in a minute. Wait a moment.' }
  return who
}

export async function runOutsideNow(): Promise<SecState> {
  const who = await gate()
  if ('error' in who) return { error: who.error }
  if (outsideOff()) return { error: 'The outside test is switched off on this copy of MONTRA.' }
  if (outsideRunning()) return { ok: 'A test is already running.' }
  const last = readOutside().lastRun?.startedAt ?? 0
  if (Date.now() - last < 10 * 60_000) return { error: 'The last test started less than ten minutes ago. Give it a moment, so our hosting companies do not take it for an attack.' }
  audit('outside-test', who.user.username, {})
  void runOutside().catch((e) => console.error('MONTRA outside test:', e instanceof Error ? e.message : e))
  refresh()
  return { ok: 'Started.' }
}

export async function acceptPort(_: SecState, fd: FormData): Promise<SecState> {
  const who = await gate()
  if ('error' in who) return { error: who.error }
  const ip = s(fd, 'ip'), port = Number(s(fd, 'port')), key = portKey(ip, port)
  const f = readOutside()
  if (!f.results[ip]?.open[port]) return { error: 'That port is no longer open. Refresh the page.' }
  const accepted = { ...f.accepted }
  if (s(fd, 'intent') === 'undo') delete accepted[key]
  else {
    const reason = s(fd, 'reason')
    if (reason.length < 8 || reason.length > 160) return { error: 'Say why in a few words, for example "Our devices send data here".' }
    accepted[key] = { reason, by: who.user.username, at: Date.now() }
  }
  writeOutside({ ...f, accepted })
  audit(accepted[key] ? 'port-expected' : 'port-not-expected', who.user.username, { server: f.results[ip].name, address: key })
  refresh()
  return { ok: 'Saved.' }
}

export async function acceptWebsite(_: SecState, fd: FormData): Promise<SecState> {
  const who = await gate()
  if ('error' in who) return { error: who.error }
  // Two lists on one page: what the weekly test from outside found, and what the servers say their websites hand out.
  const key = s(fd, 'key'), own = key.startsWith('open|'), open = readOpenState(), web = readWebState()
  if (!Object.hasOwn(own ? open.found : web.since, key)) return { error: 'That is no longer on the list. Refresh the page.' }
  const accepted = { ...(own ? open : web).accepted }
  if (s(fd, 'intent') === 'undo') delete accepted[key]
  else {
    const reason = s(fd, 'reason')
    if (reason.length < 8 || reason.length > 160) return { error: 'Say why in a few words, for example "Meant for our customers".' }
    accepted[key] = { reason, by: who.user.username, at: Date.now() }
  }
  if (own) writeOpenState({ ...open, accepted })
  else writeWebState({ ...web, accepted })
  audit(accepted[key] ? 'website-expected' : 'website-not-expected', who.user.username, { finding: key })
  refresh()
  return { ok: 'Saved.' }
}

export async function acceptGuest(_: SecState, fd: FormData): Promise<SecState> {
  const who = await gate()
  if ('error' in who) return { error: who.error }
  const address = s(fd, 'address'), cloud = await getCloud()
  if (cloud.state !== 'ok' || !cloud.guests.some((g) => g.address === address)) return { error: 'That address is no longer in a firewall rule. Refresh the page.' }
  const reason = s(fd, 'reason'), undo = s(fd, 'intent') === 'undo'
  if (!undo && (reason.length < 8 || reason.length > 160)) return { error: 'Say whose it is in a few words, for example "Our monitoring server at E2E".' }
  const accepted = { ...readGuests() }
  if (undo) delete accepted[address]
  else accepted[address] = { reason, by: who.user.username, at: Date.now() }
  writeGuests(accepted)
  audit(undo ? 'address-not-expected' : 'address-expected', who.user.username, { address })
  refresh()
  return { ok: 'Saved.' }
}

export async function acceptProgram(_: SecState, fd: FormData): Promise<SecState> {
  const who = await gate()
  if ('error' in who) return { error: who.error }
  const key = s(fd, 'key'), p = readPrograms()
  if (!Object.hasOwn(p.programs, key)) return { error: 'That is no longer on the list. Refresh the page.' }
  const accepted = { ...p.accepted }
  if (s(fd, 'intent') === 'undo') delete accepted[key]
  else {
    const reason = s(fd, 'reason')
    if (reason.length < 8 || reason.length > 160) return { error: 'Say why in a few words, for example "Our build server compiles there".' }
    accepted[key] = { reason, by: who.user.username, at: Date.now() }
  }
  writePrograms({ ...p, accepted })
  audit(accepted[key] ? 'program-expected' : 'program-not-expected', who.user.username, { program: key })
  refresh()
  return { ok: 'Saved.' }
}

const SEVERITY = ['critical', 'high', 'medium'] as const
const DATA = ['yes', 'no', 'unknown'] as const
const STATUS = ['open', 'contained', 'closed'] as const
const REPORT = ['undecided', 'reported', 'not-needed'] as const
const oneOf = <T extends string>(list: readonly T[], v: string): T | null => (list as readonly string[]).includes(v) ? (v as T) : null

export async function openIncident(_: SecState, fd: FormData): Promise<SecState> {
  const who = await gate()
  if ('error' in who) return { error: who.error }
  const values = Object.fromEntries(['title', 'severity', 'servers', 'noticedAt', 'personalData', 'note'].map((k) => [k, s(fd, k)]))
  const now = Date.now()
  const severity = oneOf(SEVERITY, values.severity), personalData = oneOf(DATA, values.personalData)
  const noticedAt = parseIst(values.noticedAt, now)
  if (values.title.length < 5 || values.title.length > 120) return { error: 'Give it a title of 5 to 120 characters.', values }
  if (!noticedAt) return { error: 'Enter when someone first noticed it, in Indian time. It cannot be in the future.', values }
  if (!severity || !personalData) return { error: 'Choose how serious it is, and whether personal data may be involved.', values }
  if (values.note.length > 4000) return { error: 'Keep the note under 4,000 characters.', values }
  const by = who.user.username
  const i: Incident = {
    id: newIncidentId(), title: values.title, severity, personalData, noticedAt, certIn: 'undecided', board: 'undecided', status: 'open',
    servers: values.servers.split(/[\s,]+/).filter(Boolean).slice(0, 100), notes: values.note ? [{ at: now, by, text: values.note }] : [], createdAt: now, createdBy: by,
  }
  saveIncident(i)
  audit('incident-opened', by, { incident: i.id })
  const notifyTo = securityNotifyTo()
  // Best effort: the record matters more than the message, and the page shows the clock either way.
  if (notifyTo) await testContactPoint(notifyTo, { labels: { alertname: 'Security incident opened', severity: severity === 'medium' ? 'warning' : 'critical', source: 'montra' }, annotations: { summary: `Security incident: ${i.title}`, description: `Opened by ${by} in MONTRA. If it must be reported to CERT-In, six hours run from when it was noticed.` } }).catch(() => {})
  redirect(`/security/incidents/${i.id}`)
}

export async function updateIncident(_: SecState, fd: FormData): Promise<SecState> {
  const who = await gate()
  if ('error' in who) return { error: who.error }
  const i = getIncident(s(fd, 'id'))
  if (!i) return { error: 'That incident is no longer there.' }
  const by = who.user.username, now = Date.now()
  const note = s(fd, 'note')
  if (note.length > 4000) return { error: 'Keep the note under 4,000 characters.', values: { note } }
  const next: Incident = { ...i, notes: [...i.notes] }
  const said: string[] = []
  const set = <K extends 'status' | 'certIn' | 'board' | 'personalData'>(k: K, list: readonly Incident[K][], words: string) => {
    const v = oneOf(list as readonly string[], s(fd, k)) as Incident[K] | null
    if (v && v !== i[k]) { next[k] = v; said.push(`${words}: ${String(v).replace('-', ' ')}`) }
  }
  set('status', STATUS, 'Status')
  set('certIn', REPORT as readonly ReportState[], 'CERT-In report')
  set('board', REPORT as readonly ReportState[], 'Data Protection Board report')
  set('personalData', DATA, 'Personal data involved')
  if (!said.length && !note) return { error: 'Nothing was changed.' }
  // Changes are written into the timeline itself, so the record explains its own history.
  if (said.length) next.notes.push({ at: now, by, text: said.join('. ') + '.' })
  if (note) next.notes.push({ at: now, by, text: note })
  saveIncident(next)
  audit('incident-updated', by, { incident: i.id })
  refresh()
  return { ok: 'Saved.' }
}
