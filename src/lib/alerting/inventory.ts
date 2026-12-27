import 'server-only'
import { readdirSync } from 'node:fs'
import { dataDir, removeFile, writeText } from '../store'
import { aRead } from './http'
import { computeDrift, rememberAll, type Drift } from './changes'
import type { ContactPoint, MuteTiming, ProvRule, Route, Template } from './model'

/**
 * Every alerting resource, keyed the way changes are recorded: rule:<uid>,
 * contact:<uid>, routes, mute:<name>, template:<name>. Used for drift detection,
 * the baseline ("adopt what is there now") and the export.
 */

export interface Bundle {
  exportedAt: string
  rules: ProvRule[]
  contactPoints: ContactPoint[]
  routes: Route
  muteTimings: MuteTiming[]
  templates: Template[]
}

export async function readBundle(): Promise<Bundle> {
  const [rules, contactPoints, routes, muteTimings, templates] = await Promise.all([
    aRead<ProvRule[]>('/api/v1/provisioning/alert-rules'),
    aRead<ContactPoint[]>('/api/v1/provisioning/contact-points'),
    aRead<Route>('/api/v1/provisioning/policies'),
    aRead<MuteTiming[]>('/api/v1/provisioning/mute-timings'),
    aRead<Template[]>('/api/v1/provisioning/templates'),
  ])
  return { exportedAt: new Date().toISOString(), rules, contactPoints, routes, muteTimings, templates }
}

/** What Grafana's own UI can still edit: anything not provisioned (through the API or a file). */
export function unlocked(b: Bundle): string[] {
  const marked = (x: unknown) => ['api', 'file'].includes(String((x as { provenance?: string }).provenance ?? ''))
  return [
    ...b.rules.filter((r) => !marked(r)).map((r) => `rule ${r.title}`),
    ...b.contactPoints.filter((c) => !marked(c)).map((c) => `contact point ${c.name}`),
    ...b.muteTimings.filter((m) => !marked(m)).map((m) => `mute timing ${m.name}`),
    ...b.templates.filter((t) => !marked(t)).map((t) => `template ${t.name}`),
    ...(marked(b.routes) ? [] : ['routing tree']),
  ]
}

const cpPublic = (c: ContactPoint) => ({ uid: c.uid, name: c.name, type: c.type, settings: c.settings, disableResolveMessage: c.disableResolveMessage ?? false })

export function keyed(b: Bundle): Record<string, unknown> {
  const out: Record<string, unknown> = { routes: b.routes }
  for (const r of b.rules) out[`rule:${r.uid}`] = r
  for (const c of b.contactPoints) out[`contact:${c.uid}`] = cpPublic(c)
  for (const m of b.muteTimings) out[`mute:${m.name}`] = m
  for (const t of b.templates) out[`template:${t.name}`] = t
  return out
}

export async function drift(): Promise<{ baseline: boolean; drift: Drift[]; total: number }> {
  const k = keyed(await readBundle())
  return { ...computeDrift(k), total: Object.keys(k).length }
}

/** Take Grafana's current state as MONTRA's known state (first run, or after reviewing drift). */
export async function adoptBaseline(): Promise<number> {
  const k = keyed(await readBundle())
  rememberAll(k)
  return Object.keys(k).length
}

/* ------------------------------------------------------------- nightly export */

const PREFIX = 'alerting-export-'
const KEEP = 30

export async function writeExport(): Promise<string> {
  const b = await readBundle()
  const name = `${PREFIX}${b.exportedAt.slice(0, 10)}.json`
  writeText(name, JSON.stringify(b, null, 1) + '\n')
  const old = listExports().slice(KEEP)
  for (const o of old) removeFile(o)
  return name
}

export function listExports(): string[] {
  try {
    return readdirSync(/* turbopackIgnore: true */ dataDir()).filter((f) => f.startsWith(PREFIX)).sort().reverse()
  } catch {
    return []
  }
}

let scheduled = false
/** Once a day (and soon after start if today's is missing). Best effort: a failure waits for the next day. */
export function scheduleExports() {
  if (scheduled) return
  scheduled = true
  const today = () => `${PREFIX}${new Date().toISOString().slice(0, 10)}.json`
  const run = () => { if (!listExports().includes(today())) writeExport().catch(() => {}) }
  setTimeout(run, 60_000).unref?.()
  setInterval(run, 3600_000).unref?.()
}
