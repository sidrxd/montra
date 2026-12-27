import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { statSync } from 'node:fs'
import path from 'node:path'
import { getConfig } from '../config'
import { appendLine, dataDir, derivedKey, readText, writeText } from '../store'
import { aRead, aWrite } from './http'
import { getRule, putRule } from './rules'
import type { ContactPoint, ProvRule } from './model'
import { ruleUidFromUrl, TRIAL_RESTORE as RESTORE } from './model'
import { remember, type RunResult } from './changes'

/**
 * Trial mode: a rule sends only to MONTRA for a while, so you see what it would have
 * sent before it reaches anyone's phone. The rule's real routing is kept in an
 * annotation and put back on "promote". A trial never ends by itself: when its time is
 * up MONTRA says so, and someone promotes it or extends it.
 */

export const TRIAL_RECEIVER = 'MONTRA trial'
const LOG = 'alerting-trial.jsonl'

/** The bearer secret Grafana sends with trial webhooks; derived, never stored. */
export function trialSecret(): string {
  return createHmac('sha256', derivedKey('settings')).update('alerting-trial-webhook').digest('base64url')
}

export function trialAuthorized(header: string | null): boolean {
  const want = Buffer.from(`Bearer ${trialSecret()}`)
  const got = Buffer.from(header ?? '')
  return want.length === got.length && timingSafeEqual(want, got)
}

export async function ensureTrialReceiver(): Promise<{ ok: true } | { ok: false; error: string }> {
  const base = (await getConfig()).alerting.publicUrl.value.replace(/\/$/, '')
  if (!base) return { ok: false, error: 'Trial mode needs MONTRA’s address as Grafana can reach it. Set it under Alerts, Settings.' }
  const cps = await aRead<ContactPoint[]>('/api/v1/provisioning/contact-points')
  const url = `${base}/api/alerting/trial`
  const existing = cps.find((c) => c.name === TRIAL_RECEIVER)
  const body = {
    uid: existing?.uid ?? 'montra-trial', name: TRIAL_RECEIVER, type: 'webhook',
    settings: { url, httpMethod: 'POST', authorization_scheme: 'Bearer', authorization_credentials: trialSecret() },
    disableResolveMessage: false,
  }
  if (!existing || existing.settings.url !== url) {
    if (!existing) await aWrite('POST', '/api/v1/provisioning/contact-points', body)
    else await aWrite('PUT', `/api/v1/provisioning/contact-points/${existing.uid}`, body)
    // MONTRA made it, so it is known, not drift.
    const made = (await aRead<ContactPoint[]>('/api/v1/provisioning/contact-points')).find((c) => c.name === TRIAL_RECEIVER)
    if (made) remember(`contact:${made.uid}`, { uid: made.uid, name: made.name, type: made.type, settings: made.settings, disableResolveMessage: made.disableResolveMessage ?? false })
  }
  return { ok: true }
}

export function trialOf(r: ProvRule): { until: string; restore: { receiver: string | null; repeat?: string } } | null {
  const until = r.labels?.montra_trial
  if (!until) return null
  try {
    return { until, restore: JSON.parse(r.annotations?.[RESTORE] ?? '{"receiver":null}') }
  } catch {
    return { until, restore: { receiver: null } }
  }
}

export async function startTrial(uid: string, hours: number, by: string): Promise<RunResult<ProvRule>> {
  const ready = await ensureTrialReceiver()
  if (!ready.ok) return { ok: false, id: '', error: ready.error, restored: false }
  const cur = await getRule(uid)
  if (!cur) return { ok: false, id: '', error: 'This rule no longer exists.', restored: false }
  const prior = trialOf(cur)
  const until = new Date(Date.now() + hours * 3600_000).toISOString()
  const next = structuredClone(cur)
  next.labels = { ...(cur.labels ?? {}), montra_trial: until }
  next.annotations = {
    ...(cur.annotations ?? {}),
    [RESTORE]: prior ? cur.annotations![RESTORE] : JSON.stringify({ receiver: cur.notification_settings?.receiver ?? null, repeat: cur.notification_settings?.repeat_interval }),
  }
  next.notification_settings = { receiver: TRIAL_RECEIVER }
  return putRule(cur, next, by, 'trial', `In trial until ${until}: it sends only to MONTRA.`)
}

export async function promote(uid: string, by: string): Promise<RunResult<ProvRule>> {
  const cur = await getRule(uid)
  if (!cur) return { ok: false, id: '', error: 'This rule no longer exists.', restored: false }
  const t = trialOf(cur)
  if (!t) return { ok: false, id: '', error: 'This rule is not in trial.', restored: false }
  const next = structuredClone(cur)
  const labels = { ...(cur.labels ?? {}) }; delete labels.montra_trial
  const ann = { ...(cur.annotations ?? {}) }; delete ann[RESTORE]
  next.labels = labels
  next.annotations = ann
  next.notification_settings = t.restore.receiver ? { receiver: t.restore.receiver, ...(t.restore.repeat ? { repeat_interval: t.restore.repeat } : {}) } : null
  return putRule(cur, next, by, 'promote', `Live: it sends to ${t.restore.receiver ?? 'the routing tree'} again.`)
}

export interface TrialDelivery { at: string; ruleUid: string | null; status: string; labels: Record<string, string>; summary: string }

/** Called by the webhook route with Grafana's payload. Keeps the newest ~5 MB. */
export function recordTrial(payload: { alerts?: Array<{ status: string; labels: Record<string, string>; annotations?: Record<string, string>; generatorURL?: string }> }) {
  for (const a of payload.alerts ?? []) {
    appendLine(LOG, JSON.stringify({
      at: new Date().toISOString(), ruleUid: ruleUidFromUrl(a.generatorURL), status: a.status, labels: a.labels, summary: a.annotations?.summary ?? '',
    } satisfies TrialDelivery))
  }
  try {
    if (statSync(/* turbopackIgnore: true */ path.join(dataDir(), LOG)).size > 5_000_000) {
      const lines = (readText(LOG) ?? '').trim().split('\n')
      writeText(LOG, lines.slice(-5000).join('\n') + '\n')
    }
  } catch { /* first write */ }
}

export function trialDeliveries(uid?: string, limit = 200): TrialDelivery[] {
  const out: TrialDelivery[] = []
  for (const line of (readText(LOG) ?? '').split('\n').reverse()) {
    if (!line.trim()) continue
    try {
      const d = JSON.parse(line) as TrialDelivery
      if (!uid || d.ruleUid === uid) out.push(d)
    } catch { /* torn line */ }
    if (out.length >= limit) break
  }
  return out
}
