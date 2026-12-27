import 'server-only'
import { testContactPoint } from '@/lib/alerting/notify'
import { checksSettings, listChecks, patchMeta, readState, writeState, type CheckDef } from './store'
import { IST_OFFSET_MS } from './schedule'
import type { Status } from './types'

const HOUR = 3_600_000
const WORD: Record<Status, string> = { fail: 'FAILING', warn: 'WARNING', pass: 'OK again' }
/** The check's name, plus the products it serves unless the name already says them. */
const label = (d: CheckDef) => {
  const extra = d.products.filter((p) => !d.name.toLowerCase().includes(p.toLowerCase()))
  return `${d.name}${extra.length ? ` (${extra.join(', ')})` : ''}`
}

/**
 * Tell people what changed, through the chosen contact point. A check is reported when its
 * confirmed state differs from what people were last told, at most once an hour per check, so
 * a flapping provider is one message an hour, never a stream. A new check that passes is not
 * news; one that fails is. Everything due in one tick goes out as one message.
 */
export async function tellChanges(now = Date.now()): Promise<{ sent: number; error?: string }> {
  const { notifyTo } = checksSettings()
  if (!notifyTo) return { sent: 0 }
  const defs = new Map(listChecks().map((d) => [d.id, d]))
  const st = readState()
  const due: Array<{ d: CheckDef; status: Status; reason: string }> = []
  for (const [id, s] of Object.entries(st.checks)) {
    const d = defs.get(id)
    if (!d || !d.notify || !d.enabled || !s.confirmed) continue
    if (s.confirmed === (s.told ?? 'pass')) continue
    if (s.toldAt && now - s.toldAt < HOUR) continue
    due.push({ d, status: s.confirmed, reason: s.last?.reason ?? '' })
  }
  if (!due.length) return { sent: 0 }
  due.sort((a, b) => order(a.status) - order(b.status))
  const failing = due.filter((x) => x.status === 'fail').length
  const summary = failing
    ? `Third-party checks: ${failing} failing${due.length > failing ? `, ${due.length - failing} other change(s)` : ''}`
    : `Third-party checks: ${due.length} change(s)`
  const description = due.map((x) => `${WORD[x.status]}: ${label(x.d)}. ${x.reason}`).join('\n').slice(0, 3500)
  try {
    await testContactPoint(notifyTo, {
      labels: { alertname: 'Third-party checks', severity: failing ? 'critical' : 'warning', source: 'montra' },
      annotations: { summary, description },
    })
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e)
    patchMeta((m) => ({ ...m, lastNotifyError: error, lastNotifyErrorAt: now }))
    return { sent: 0, error }
  }
  const fresh = readState()
  for (const x of due) {
    const s = fresh.checks[x.d.id]
    if (s) { s.told = x.status; s.toldAt = now }
  }
  fresh.meta = { ...fresh.meta, lastNotifyError: undefined, lastNotifyAt: now }
  writeState(fresh)
  return { sent: due.length }
}

const order = (s: Status) => (s === 'fail' ? 0 : s === 'warn' ? 1 : 2)

/** Today's date in IST, as YYYY-MM-DD. */
export const istDay = (now: number) => new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10)

/** The daily summary, once a day after the chosen time. */
export async function maybeSummary(now = Date.now()): Promise<void> {
  const { notifyTo, summaryAt } = checksSettings()
  if (!notifyTo || !/^\d\d:\d\d$/.test(summaryAt)) return
  const st = readState()
  const today = istDay(now)
  if (st.meta.summarySentFor === today) return
  const [h, m] = summaryAt.split(':').map(Number)
  const minutesNow = Math.floor(((now + IST_OFFSET_MS) % 86_400_000) / 60_000)
  if (minutesNow < h * 60 + m) return
  const defs = listChecks().filter((d) => d.enabled)
  if (!defs.length) return
  const rows = defs.map((d) => ({ d, s: st.checks[d.id] }))
  const count = (k: Status) => rows.filter((r) => r.s?.confirmed === k).length
  const never = rows.filter((r) => !r.s?.lastRunAt).length
  const bad = rows.filter((r) => r.s?.confirmed === 'fail' || r.s?.confirmed === 'warn')
  const summary = `Third-party checks today: ${count('pass')} OK, ${count('warn')} warning, ${count('fail')} failing${never ? `, ${never} not run yet` : ''}`
  const description = bad.length
    ? bad.sort((a, b) => order(a.s!.confirmed!) - order(b.s!.confirmed!)).map((r) => `${WORD[r.s!.confirmed!]}: ${label(r.d)}. ${r.s?.last?.reason ?? ''}`).join('\n').slice(0, 3500)
    : 'Everything that ran is passing.'
  try {
    await testContactPoint(notifyTo, {
      labels: { alertname: 'Third-party checks: daily summary', severity: bad.some((r) => r.s?.confirmed === 'fail') ? 'critical' : 'info', source: 'montra' },
      annotations: { summary, description },
    })
    patchMeta((mm) => ({ ...mm, summarySentFor: today }))
  } catch (e) {
    patchMeta((mm) => ({ ...mm, lastNotifyError: e instanceof Error ? e.message : String(e), lastNotifyErrorAt: now }))
  }
}
