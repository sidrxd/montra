import 'server-only'
import { getConfig } from '../config'
import { aAct, aRead, aWrite, GrafanaError, stable } from './http'
import { runChange, type RunResult } from './changes'
import type { ContactPoint, MuteTiming, Route, Template } from './model'

/* =============================================================== contact points */

/** Fields Grafana treats as secret, per integration type. They are write-only in MONTRA. */
export const SECRET_FIELDS: Record<string, string[]> = {
  telegram: ['bottoken'],
  slack: ['url', 'token'],
  webhook: ['password', 'authorization_credentials'],
  email: [],
}

/** What the form offers per type: [field, label, required]. Secrets are marked separately. */
export const TYPE_FIELDS: Record<string, Array<[string, string, boolean]>> = {
  telegram: [['bottoken', 'Bot token', true], ['chatid', 'Chat id', true], ['message_thread_id', 'Topic (thread) id', false]],
  slack: [['url', 'Incoming webhook URL', true], ['recipient', 'Channel (optional)', false]],
  email: [['addresses', 'Addresses (separate with ;)', true], ['singleEmail', 'One email for all (true/false)', false]],
  webhook: [['url', 'URL', true], ['httpMethod', 'Method (POST or PUT)', false], ['authorization_scheme', 'Authorization scheme (e.g. Bearer)', false], ['authorization_credentials', 'Authorization credentials', false]],
}

export interface ContactPointView extends ContactPoint {
  /** Names of rules that send straight to it, and how many routes use it. */
  usedByRules: string[]
  usedByRoutes: number
  receiverName: string | null
}

interface V1Receiver {
  metadata: { name: string; resourceVersion?: string; annotations?: Record<string, string> }
  spec: { title: string; integrations: Array<{ uid: string; type: string; version?: string; settings: Record<string, unknown>; secureFields?: Record<string, boolean>; disableResolveMessage?: boolean }> }
}

const RECEIVERS = '/apis/notifications.alerting.grafana.app/v1beta1/namespaces/default/receivers'

async function receivers(): Promise<V1Receiver[]> {
  return (await aRead<{ items: V1Receiver[] }>(RECEIVERS)).items
}

export async function listContactPoints(rulesUsing?: Map<string, string[]>): Promise<ContactPointView[]> {
  const [cps, recv, tree] = await Promise.all([
    aRead<ContactPoint[]>('/api/v1/provisioning/contact-points'),
    receivers().catch(() => [] as V1Receiver[]),
    getRoutes().catch(() => null),
  ])
  const routeCount = new Map<string, number>()
  const walk = (r: Route) => { if (r.receiver) routeCount.set(r.receiver, (routeCount.get(r.receiver) ?? 0) + 1); r.routes?.forEach(walk) }
  if (tree) walk(tree)
  return cps.map((c) => ({
    ...c,
    usedByRules: rulesUsing?.get(c.name) ?? [],
    usedByRoutes: routeCount.get(c.name) ?? 0,
    receiverName: recv.find((r) => r.spec.title === c.name)?.metadata.name ?? null,
  })).sort((a, b) => a.name.localeCompare(b.name))
}

export async function getContactPoint(uid: string): Promise<ContactPoint | null> {
  const all = await aRead<ContactPoint[]>('/api/v1/provisioning/contact-points')
  return all.find((c) => c.uid === uid) ?? null
}

export interface ContactInput { uid?: string; name: string; type: string; settings: Record<string, string>; disableResolveMessage: boolean }

export function contactProblems(c: ContactInput, isNew: boolean): string[] {
  const p: string[] = []
  if (!c.name.trim()) p.push('Give the contact point a name.')
  if (!TYPE_FIELDS[c.type]) p.push('Choose a supported type.')
  for (const [k, label, required] of TYPE_FIELDS[c.type] ?? []) {
    const secret = SECRET_FIELDS[c.type]?.includes(k)
    if (required && !c.settings[k]?.trim() && (isNew || !secret)) p.push(`${label} is required.`)
  }
  if (c.type === 'webhook' || c.type === 'slack') {
    const u = c.settings.url
    if (u) {
      try {
        const x = new URL(u)
        if (c.type === 'slack' && x.protocol !== 'https:') p.push('A Slack webhook URL starts with https:// (https://hooks.slack.com/services/…).')
        else if (!/^https?:$/.test(x.protocol)) p.push('The URL must be http or https.')
      } catch { p.push(c.type === 'slack' ? 'That is not a webhook URL. Slack gives one like https://hooks.slack.com/services/…; check the field holds only that (a browser may have filled in a saved password).' : 'The URL is not valid.') }
    }
  }
  const bot = c.settings.bottoken?.trim()
  if (c.type === 'telegram' && bot && !/^\d{5,}:[A-Za-z0-9_-]{30,}$/.test(bot)) p.push('That is not a Telegram bot token (they look like 123456789:AA…). Check the field holds only the token: a browser may have filled in a saved password.')
  if (c.type === 'telegram' && c.settings.chatid && !/^-?\d+$|^@\w+$/.test(c.settings.chatid.trim())) p.push('A Telegram chat id is a number like -1001234567890, or @channelname.')
  return p
}

function settingsFor(c: ContactInput, existing: ContactPoint | null): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(existing?.type === c.type ? existing.settings : {}) }
  for (const [k] of TYPE_FIELDS[c.type] ?? []) {
    const v = (c.settings[k] ?? '').trim()
    const secret = SECRET_FIELDS[c.type]?.includes(k)
    if (secret) out[k] = v || (existing?.type === c.type ? '[REDACTED]' : '')
    else if (v) out[k] = k === 'singleEmail' ? v === 'true' : v
    else delete out[k]
  }
  return out
}

const cpPublic = (c: ContactPoint | null) => c && { uid: c.uid, name: c.name, type: c.type, settings: c.settings, disableResolveMessage: c.disableResolveMessage ?? false }

export async function saveContactPoint(input: ContactInput, by: string, baseHash: string | null): Promise<RunResult<ContactPoint>> {
  const existing = input.uid ? await getContactPoint(input.uid) : null
  if (input.uid && !existing) return { ok: false, id: '', error: 'This contact point no longer exists.', restored: false }
  if (existing && baseHash && stable(cpPublic(existing)) !== baseHash) {
    return { ok: false, id: '', error: 'Someone changed this contact point since you opened it. Reload to see their version.', restored: false }
  }
  if (existing && existing.name !== input.name.trim()) {
    const used = (await listContactPoints()).find((c) => c.uid === existing.uid)
    if (used && (used.usedByRoutes > 0 || used.usedByRules.length > 0)) {
      return { ok: false, id: '', error: 'This contact point is in use, so it cannot be renamed here. Point its routes and rules elsewhere first.', restored: false }
    }
  }
  const body: ContactPoint = {
    uid: existing?.uid ?? `mtr${Math.random().toString(36).slice(2, 12)}`,
    name: input.name.trim(),
    type: input.type,
    settings: settingsFor(input, existing),
    disableResolveMessage: input.disableResolveMessage,
  }
  const check = (got: ContactPoint | null) => {
    if (!got) return 'Grafana does not have the contact point.'
    if (got.name !== body.name || got.type !== body.type) return 'Grafana saved a different name or type.'
    for (const [k] of TYPE_FIELDS[body.type] ?? []) {
      if (SECRET_FIELDS[body.type]?.includes(k)) continue
      if (String(got.settings[k] ?? '') !== String(body.settings[k] ?? '')) return `Grafana saved a different ${k}.`
    }
    return null
  }
  return runChange<ContactPoint>({
    by, kind: 'contact', action: existing ? 'update' : 'create', key: `contact:${body.uid}`, title: `Contact point ${body.name}`,
    summary: existing ? `Updated (${body.type}).` : `Created (${body.type}).`,
    before: cpPublic(existing),
    apply: async () => {
      if (existing) await aWrite('PUT', `/api/v1/provisioning/contact-points/${body.uid}`, body)
      else await aWrite('POST', '/api/v1/provisioning/contact-points', body)
    },
    readBack: () => getContactPoint(body.uid),
    check,
    restore: async () => {
      if (existing) await aWrite('PUT', `/api/v1/provisioning/contact-points/${existing.uid}`, { ...existing, settings: { ...existing.settings } })
      else await aWrite('DELETE', `/api/v1/provisioning/contact-points/${body.uid}`)
    },
  })
}

export async function deleteContactPoint(uid: string, by: string): Promise<RunResult<ContactPoint>> {
  const all = await listContactPoints()
  const c = all.find((x) => x.uid === uid)
  if (!c) return { ok: false, id: '', error: 'This contact point no longer exists.', restored: false }
  if (c.usedByRoutes > 0 || c.usedByRules.length > 0) {
    return { ok: false, id: '', error: `It is in use by ${c.usedByRules.length} rule(s) and ${c.usedByRoutes} route(s). Point them elsewhere first.`, restored: false }
  }
  return runChange<ContactPoint>({
    by, kind: 'contact', action: 'delete', key: `contact:${uid}`, title: `Contact point ${c.name}`, summary: 'Deleted.',
    before: cpPublic(c),
    apply: async () => { await aWrite('DELETE', `/api/v1/provisioning/contact-points/${uid}`) },
    readBack: () => getContactPoint(uid),
    check: (got) => (got ? 'Grafana still has it.' : null),
    // A deleted contact point's secret cannot be read back, so it cannot be re-created with it.
  })
}

/** Send a test message through one contact point, using its stored secrets. */
export async function testContactPoint(name: string, alert?: { labels: Record<string, string>; annotations: Record<string, string> }): Promise<void> {
  const r = (await receivers()).find((x) => x.spec.title === name)
  if (!r) throw new GrafanaError(404, `No contact point called ${name}.`)
  for (const integ of r.spec.integrations) {
    await aAct('POST', `${RECEIVERS}/${encodeURIComponent(r.metadata.name)}/test`, {
      integration: { uid: integ.uid, type: integ.type, version: integ.version ?? 'v1', settings: integ.settings, secureFields: integ.secureFields ?? {}, disableResolveMessage: integ.disableResolveMessage ?? false },
      ...(alert ? { alert } : {}),
    })
  }
}

/** Decision D7: one line about each alerting change, to the chosen contact point. */
export async function announceChange(text: string, by: string, changeId: string) {
  const to = (await getConfig()).alerting.announceTo.value
  if (!to) return
  await testContactPoint(to, {
    labels: { alertname: 'MONTRA change', by, severity: 'info' },
    annotations: { summary: text.slice(0, 500), description: `Change ${changeId}, made in MONTRA by ${by}.` },
  })
}

/* =============================================================== routing tree */

export async function getRoutes(): Promise<Route> {
  return aRead<Route>('/api/v1/provisioning/policies')
}

export function routeProblems(tree: Route, receiverNames: Set<string>, timings: Set<string>): string[] {
  const p: string[] = []
  if (!tree.receiver) p.push('The top of the tree needs a default contact point.')
  const walk = (r: Route, path: string) => {
    if (r.receiver && !receiverNames.has(r.receiver)) p.push(`${path}: there is no contact point called ${r.receiver}.`)
    for (const m of r.object_matchers ?? []) {
      if (!m[0]) p.push(`${path}: a matcher has no label name.`)
      if (m[1] === '=~' || m[1] === '!~') { try { new RegExp(m[2]) } catch { p.push(`${path}: "${m[2]}" is not a valid regular expression.`) } }
    }
    for (const t of [...(r.mute_time_intervals ?? []), ...(r.active_time_intervals ?? [])]) if (!timings.has(t)) p.push(`${path}: there is no mute timing called ${t}.`)
    r.routes?.forEach((c, i) => {
      if (!c.object_matchers?.length && !c.matchers?.length) p.push(`${path} › route ${i + 1}: a route with no matchers catches everything, so nothing after it is reached.`)
      walk(c, `${path} › route ${i + 1}`)
    })
  }
  walk(tree, 'Top')
  return p
}

export async function saveRoutes(tree: Route, by: string, baseHash: string, summary: string): Promise<RunResult<Route>> {
  const current = await getRoutes()
  if (stable(current) !== baseHash) {
    return { ok: false, id: '', error: 'Someone changed the routing tree since you opened it. Reload to see their version, then make your change again.', restored: false }
  }
  const clean = (r: Route): Route => { const x = structuredClone(r); delete x.provenance; return x }
  return runChange<Route>({
    by, kind: 'routes', action: 'update', key: 'routes', title: 'Routing tree', summary,
    before: current,
    apply: async () => { await aWrite('PUT', '/api/v1/provisioning/policies', clean(tree)) },
    readBack: getRoutes,
    check: (got) => (stable(clean(got ?? {})) === stable(clean(tree)) ? null : 'Grafana saved a different tree.'),
    restore: async () => { await aWrite('PUT', '/api/v1/provisioning/policies', clean(current)) },
  })
}

/* =============================================================== mute timings */

export async function listMuteTimings(): Promise<MuteTiming[]> {
  return (await aRead<MuteTiming[]>('/api/v1/provisioning/mute-timings')).sort((a, b) => a.name.localeCompare(b.name))
}

export function muteProblems(m: MuteTiming): string[] {
  const p: string[] = []
  if (!/^[\w .-]{1,80}$/.test(m.name)) p.push('Name it with letters, digits, spaces, dots or dashes.')
  if (!m.time_intervals.length) p.push('Add at least one time window.')
  for (const [i, ti] of m.time_intervals.entries()) {
    for (const t of ti.times ?? []) if (!/^\d{2}:\d{2}$/.test(t.start_time) || !/^\d{2}:\d{2}$/.test(t.end_time)) p.push(`Window ${i + 1}: times look like 22:00.`)
    if (!ti.times?.length && !ti.weekdays?.length && !ti.days_of_month?.length && !ti.months?.length && !ti.years?.length) p.push(`Window ${i + 1} is empty, which would mean "always".`)
  }
  return p
}

export async function saveMuteTiming(m: MuteTiming, by: string, isNew: boolean): Promise<RunResult<MuteTiming>> {
  const all = await listMuteTimings()
  const existing = all.find((x) => x.name === m.name) ?? null
  if (isNew && existing) return { ok: false, id: '', error: 'A mute timing with this name already exists.', restored: false }
  if (!isNew && !existing) return { ok: false, id: '', error: 'This mute timing no longer exists.', restored: false }
  const path = `/api/v1/provisioning/mute-timings/${encodeURIComponent(m.name)}`
  const body = { name: m.name, time_intervals: m.time_intervals, ...(existing ? { version: m.version } : {}) }
  return runChange<MuteTiming>({
    by, kind: 'mute', action: isNew ? 'create' : 'update', key: `mute:${m.name}`, title: `Mute timing ${m.name}`,
    summary: `${m.time_intervals.length} window(s).`, before: existing,
    apply: async () => { if (isNew) await aWrite('POST', '/api/v1/provisioning/mute-timings', body); else await aWrite('PUT', path, body) },
    readBack: async () => (await listMuteTimings()).find((x) => x.name === m.name) ?? null,
    check: (got) => (got && stable(got.time_intervals) === stable(m.time_intervals) ? null : 'Grafana saved different windows.'),
    restore: async () => {
      if (existing) { const cur = (await listMuteTimings()).find((x) => x.name === m.name); await aWrite('PUT', path, { ...existing, version: cur?.version }) }
      else await aWrite('DELETE', path)
    },
  })
}

export async function deleteMuteTiming(name: string, by: string): Promise<RunResult<MuteTiming>> {
  const existing = (await listMuteTimings()).find((x) => x.name === name)
  if (!existing) return { ok: false, id: '', error: 'This mute timing no longer exists.', restored: false }
  const tree = await getRoutes()
  let used = false
  const walk = (r: Route) => { if ([...(r.mute_time_intervals ?? []), ...(r.active_time_intervals ?? [])].includes(name)) used = true; r.routes?.forEach(walk) }
  walk(tree)
  if (used) return { ok: false, id: '', error: 'A route uses this mute timing. Remove it from the route first.', restored: false }
  return runChange<MuteTiming>({
    by, kind: 'mute', action: 'delete', key: `mute:${name}`, title: `Mute timing ${name}`, summary: 'Deleted.', before: existing,
    apply: async () => { await aWrite('DELETE', `/api/v1/provisioning/mute-timings/${encodeURIComponent(name)}?version=${encodeURIComponent(existing.version ?? '')}`) },
    readBack: async () => (await listMuteTimings()).find((x) => x.name === name) ?? null,
    check: (got) => (got ? 'Grafana still has it.' : null),
    restore: async () => { await aWrite('POST', '/api/v1/provisioning/mute-timings', { name, time_intervals: existing.time_intervals }) },
  })
}

/* =============================================================== templates */

export async function listTemplates(): Promise<Template[]> {
  return (await aRead<Template[]>('/api/v1/provisioning/templates')).sort((a, b) => a.name.localeCompare(b.name))
}

export function templateProblems(t: Template): string[] {
  const p: string[] = []
  if (!/^[\w.-]{1,80}$/.test(t.name)) p.push('Name it with letters, digits, dots, dashes or underscores.')
  if (!/\{\{\s*define\s+"[^"]+"\s*\}\}/.test(t.template)) p.push('A template group must define at least one template: {{ define "name" }}…{{ end }}.')
  const opens = (t.template.match(/\{\{-?\s*(define|if|range|with|block)\b/g) ?? []).length
  const ends = (t.template.match(/\{\{-?\s*end\s*-?\}\}/g) ?? []).length
  if (opens !== ends) p.push(`The template opens ${opens} block(s) but closes ${ends}.`)
  return p
}

export async function saveTemplate(t: Template, by: string, isNew: boolean): Promise<RunResult<Template>> {
  const existing = (await listTemplates()).find((x) => x.name === t.name) ?? null
  if (isNew && existing) return { ok: false, id: '', error: 'A template with this name already exists.', restored: false }
  const path = `/api/v1/provisioning/templates/${encodeURIComponent(t.name)}`
  return runChange<Template>({
    by, kind: 'template', action: existing ? 'update' : 'create', key: `template:${t.name}`, title: `Template ${t.name}`,
    summary: `${t.template.length} characters.`, before: existing,
    apply: async () => { await aWrite('PUT', path, { template: t.template, ...(existing ? { version: t.version } : {}) }) },
    readBack: async () => (await listTemplates()).find((x) => x.name === t.name) ?? null,
    check: (got) => (got?.template.trim() === t.template.trim() ? null : 'Grafana saved a different template.'),
    restore: async () => {
      if (existing) { const cur = (await listTemplates()).find((x) => x.name === t.name); await aWrite('PUT', path, { template: existing.template, version: cur?.version }) }
      else await aWrite('DELETE', path)
    },
  })
}

export async function deleteTemplate(name: string, by: string): Promise<RunResult<Template>> {
  const existing = (await listTemplates()).find((x) => x.name === name)
  if (!existing) return { ok: false, id: '', error: 'This template no longer exists.', restored: false }
  const cps = await aRead<ContactPoint[]>('/api/v1/provisioning/contact-points')
  const usedBy = cps.filter((c) => JSON.stringify(c.settings).includes(`"${name}"`) || JSON.stringify(c.settings).includes(`template "`))
  const defined = [...existing.template.matchAll(/define\s+"([^"]+)"/g)].map((m) => m[1])
  if (usedBy.some((c) => defined.some((d) => JSON.stringify(c.settings).includes(d)))) {
    return { ok: false, id: '', error: 'A contact point uses a template defined here. Change the contact point first.', restored: false }
  }
  const path = `/api/v1/provisioning/templates/${encodeURIComponent(name)}`
  return runChange<Template>({
    by, kind: 'template', action: 'delete', key: `template:${name}`, title: `Template ${name}`, summary: 'Deleted.', before: existing,
    apply: async () => { await aWrite('DELETE', `${path}?version=${encodeURIComponent(existing.version ?? '')}`) },
    readBack: async () => (await listTemplates()).find((x) => x.name === name) ?? null,
    check: (got) => (got ? 'Grafana still has it.' : null),
    restore: async () => { await aWrite('PUT', path, { template: existing.template }) },
  })
}
