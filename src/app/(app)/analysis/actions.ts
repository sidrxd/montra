'use server'

import { refresh } from 'next/cache'
import { adminOrReason } from '@/lib/auth/dal'
import { listContactPoints } from '@/lib/alerting/notify'
import { istDay } from '@/lib/reports/due'
import { makeReport, messageFor, runningSince, send } from '@/lib/reports/scheduler'
import { readDay, readIndex, readSettings, readState, writeSettings, writeState } from '@/lib/reports/store'
import { appendLine } from '@/lib/store'

export interface ReportActState { ok?: string; error?: string }

const audit = (event: string, user: string, detail: Record<string, unknown> = {}) => appendLine('audit.log', JSON.stringify({ t: new Date().toISOString(), event: `reports.${event}`, user, ...detail }))

/** Starts it and answers at once: it takes from half a minute to a few, longer than a proxy waits. The page follows it. */
export async function makeNowAction(): Promise<ReportActState> {
  const who = await adminOrReason()
  if (!('user' in who)) return { error: who.error }
  if (runningSince()) return { error: 'A report is already being made.' }
  audit('now', who.user.username)
  void makeReport('now').then(
    () => writeState({ ...readState(), lastError: undefined, lastErrorAt: undefined }),
    (e) => { console.error('MONTRA daily reports:', e); writeState({ ...readState(), lastError: e instanceof Error ? e.message : String(e), lastErrorAt: Date.now() }) },
  )
  refresh()
  return { ok: 'Started.' }
}

export async function reportSettingsAction(_: ReportActState, fd: FormData): Promise<ReportActState> {
  const who = await adminOrReason()
  if (!('user' in who)) return { error: who.error }
  const at = String(fd.get('at') ?? '').trim()
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) return { error: 'The time must be HH:MM, 24-hour (06:30).' }
  const skip = [...new Set(String(fd.get('skip') ?? '').split(/[\s,]+/).filter(Boolean))]
  const bad = skip.find((s) => !/^[A-Za-z0-9][A-Za-z0-9._-]{0,252}$/.test(s))
  if (bad) return { error: `“${bad.slice(0, 60)}” is not a server name.` }
  const tokens = Number(String(fd.get('tokens') ?? '').replace(/[\s,]/g, ''))
  if (!Number.isInteger(tokens) || tokens < 10_000 || tokens > 2_000_000) return { error: 'The daily limit must be between 10,000 and 2,000,000 tokens.' }
  const before = readSettings(), notifyTo = String(fd.get('notifyTo') ?? '')
  if (notifyTo && notifyTo !== before.notifyTo) {
    const names = await listContactPoints().then((l) => l.map((c) => c.name), () => null)
    if (!names) return { error: 'Grafana did not answer, so the channel could not be checked. Nothing was saved.' }
    if (!names.includes(notifyTo)) return { error: `There is no contact point called ${notifyTo.slice(0, 80)} in Grafana.` }
  }
  const s = { on: fd.get('on') === 'yes', at, skip, ai: fd.get('ai') === 'yes', tokens, notifyTo }
  // Choosing a channel is not asking for today's message: that one starts tomorrow, "Send today's now" is beside it.
  const st = readState()
  if (notifyTo && notifyTo !== before.notifyTo && st.doneFor === istDay(Date.now()) && !st.nextTryAt) writeState({ ...st, toldFor: st.doneFor, tellError: undefined })
  writeSettings(s)
  audit('settings', who.user.username, s)
  refresh()
  return { ok: 'Saved.' }
}

/** The newest report's message, now, to the channel that is saved. */
export async function sendNowAction(): Promise<ReportActState> {
  const who = await adminOrReason()
  if (!('user' in who)) return { error: who.error }
  const to = readSettings().notifyTo, r = readDay(readIndex()[0]?.day ?? '')
  if (!to) return { error: 'Choose a channel first, and save.' }
  if (!r) return { error: 'There is no report yet.' }
  audit('send', who.user.username, { to })
  try { await send(to, await messageFor(r)) } catch (e) { return { error: `Grafana could not send it: ${e instanceof Error ? e.message : String(e)}` } }
  return { ok: `Sent to ${to}. Check that it arrived.` }
}
