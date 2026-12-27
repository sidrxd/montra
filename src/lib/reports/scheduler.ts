import 'server-only'
import { every } from '../security/every'
import { buildDay } from './collect'
import { testContactPoint } from '../alerting/notify'
import { getConfig } from '../config'
import type { Message } from '../security/warnings'
import { AGAIN_MS, due, istDay, MOST_TRIES, tellDue } from './due'
import { startOutageNotes } from './from-kuma'
import { dayMessage, missingMessage } from './message'
import { explain } from './model'
import { readDay, readSettings, readState, saveDay, writeState } from './store'
import type { DayReport } from './types'

/** On globalThis: the server's start-up code and the pages are separate bundles, each with its own copy of this module. */
const g = globalThis as unknown as { __montraReports?: { running?: number } }
const S = (g.__montraReports ??= {})

export const runningSince = () => S.running ?? null
export const reportsOff = () => process.env.MONTRA_REPORTS === 'off'

/** Null when one is already being made. */
export async function makeReport(how: DayReport['how'], last = true): Promise<{ incomplete: boolean } | null> {
  if (S.running) return null
  S.running = Date.now()
  try {
    const { report, incomplete } = await buildDay(istDay(Date.now()), how)
    // Readable at once; the words follow. Not for a report that will be made again in a quarter of an hour.
    saveDay(report)
    if (!incomplete || last) saveDay(await explain(report))
    return { incomplete }
  } finally { S.running = undefined }
}

const publicUrl = async () => (await getConfig()).alerting.publicUrl.value

/** Sends through a Grafana contact point, as every other message of MONTRA's. */
export async function send(to: string, m: Message) {
  await testContactPoint(to, { labels: { alertname: 'Daily report', severity: m.urgent ? 'critical' : 'info', source: 'montra' }, annotations: { summary: m.summary, description: m.lines.join('\n').slice(0, 3500) } })
}
export async function messageFor(r: DayReport): Promise<Message> { return dayMessage(r, await publicUrl()) }

async function tell() {
  const now = Date.now(), set = readSettings(), st = readState(), today = istDay(now)
  if (S.running || !tellDue(set.notifyTo, st, set.at, now)) return
  const r = readDay(today)
  try {
    await send(set.notifyTo, r ? await messageFor(r) : missingMessage(today, st.lastError, await publicUrl()))
    writeState({ ...readState(), toldFor: today, tellTriedAt: undefined, tellError: undefined })
  } catch (e) { writeState({ ...readState(), tellTriedAt: now, tellError: e instanceof Error ? e.message : String(e) }) }
}

async function tick() {
  const now = Date.now(), st = readState(), today = istDay(now)
  if (!due(readSettings(), st, now) || S.running) return
  const tries = (st.doneFor === today ? st.tries ?? 0 : 0) + 1
  const again = tries < MOST_TRIES ? { nextTryAt: now + AGAIN_MS } : {}
  // Written before it starts, so a crash half-way waits for the next try and does not go round and round.
  const kept = { toldFor: st.toldFor }
  writeState({ ...kept, doneFor: today, tries, ...again })
  try {
    const r = await makeReport('schedule', tries >= MOST_TRIES)
    writeState({ ...kept, doneFor: today, tries, ...(r && !r.incomplete ? {} : again) })
  } catch (e) {
    const lastError = e instanceof Error ? e.message : String(e)
    writeState({ ...kept, doneFor: today, tries, ...again, lastError, lastErrorAt: Date.now() })
    throw e
  }
}

export function startReports() {
  if (reportsOff()) return
  startOutageNotes()
  every('daily reports', 60_000, 90_000, async () => { await tick().catch((e) => console.error('MONTRA daily reports:', e instanceof Error ? e.message : e)); await tell() })
}
