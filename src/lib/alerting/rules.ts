import 'server-only'
import { createHash } from 'node:crypto'
import { aRead, aWrite, GrafanaError, stable } from './http'
import { runChange, type RunResult } from './changes'
import { applyForm, describeRule, fitsBuilder, toForm, type ProvRule, type RuleForm } from './model'

/** Rule state as Grafana's evaluator reports it. */
export interface RuleState {
  state: 'firing' | 'pending' | 'inactive' | 'nodata' | 'error' | 'paused' | 'unknown'
  health: string
  lastEvaluation?: string
  evaluationMs?: number
  error?: string | null
  instances: Array<{ labels: Record<string, string>; state: string; activeAt?: string; value?: string }>
}

export interface RuleView { rule: ProvRule; state: RuleState; folderTitle: string; interval: number; builder: boolean }
export interface Folder { uid: string; title: string }
export interface Group { folderUID: string; title: string; interval: number }

interface PromRules {
  data?: { groups?: Array<{ name: string; folderUid: string; file?: string; interval?: number; rules?: Array<{
    uid?: string; state?: string; health?: string; lastEvaluation?: string; evaluationTime?: number; lastError?: string; isPaused?: boolean
    alerts?: Array<{ labels: Record<string, string>; state: string; activeAt?: string; value?: string }>
  }> }> }
}

/**
 * Real folders only ("Shared with me" is a virtual one). Grafana 13's folder search can
 * briefly return almost nothing while its index rebuilds, so listRules also adds every
 * folder the evaluator reports a rule in: a rule's own folder is never missing.
 */
export async function listFolders(): Promise<Folder[]> {
  const f = await aRead<Array<{ id?: number; uid: string; title: string }>>('/api/folders?limit=1000').catch(() => [])
  return f.filter((x) => x.uid !== 'sharedwithme' && x.id !== -1).map((x) => ({ uid: x.uid, title: x.title })).sort((a, b) => a.title.localeCompare(b.title))
}

export async function listRules(): Promise<{ rules: RuleView[]; folders: Folder[]; groups: Group[] }> {
  const [prov, prom, folders] = await Promise.all([
    aRead<ProvRule[]>('/api/v1/provisioning/alert-rules'),
    aRead<PromRules>('/api/prometheus/grafana/api/v1/rules'),
    listFolders(),
  ])
  const states = new Map<string, RuleState>()
  const groups: Group[] = []
  for (const g of prom.data?.groups ?? []) {
    groups.push({ folderUID: g.folderUid, title: g.name, interval: g.interval ?? 60 })
    for (const r of g.rules ?? []) {
      if (!r.uid) continue
      const raw = (r.state ?? 'inactive').toLowerCase()
      states.set(r.uid, {
        state: r.isPaused ? 'paused' : (['firing', 'pending', 'inactive', 'nodata', 'error'].includes(raw) ? raw : 'unknown') as RuleState['state'],
        health: r.health ?? 'unknown',
        // A rule that has never run reports year 0001.
        lastEvaluation: r.lastEvaluation && Date.parse(r.lastEvaluation) > Date.UTC(2000, 0) ? r.lastEvaluation : undefined,
        evaluationMs: r.evaluationTime != null ? Math.round(r.evaluationTime * 1000) : undefined,
        error: r.lastError || null,
        instances: r.alerts ?? [],
      })
    }
  }
  for (const g of prom.data?.groups ?? []) {
    if (g.folderUid && !folders.some((f) => f.uid === g.folderUid)) folders.push({ uid: g.folderUid, title: g.file || g.folderUid })
  }
  folders.sort((a, b) => a.title.localeCompare(b.title))
  const titles = new Map(folders.map((f) => [f.uid, f.title]))
  const intervalOf = (r: ProvRule) => groups.find((g) => g.folderUID === r.folderUID && g.title === r.ruleGroup)?.interval ?? 60
  const rules = prov.map((rule) => ({
    rule,
    state: states.get(rule.uid) ?? { state: rule.isPaused ? 'paused' : 'unknown', health: 'unknown', instances: [] } as RuleState,
    folderTitle: titles.get(rule.folderUID) ?? rule.folderUID,
    interval: intervalOf(rule),
    builder: fitsBuilder(rule),
  }))
  return { rules, folders, groups }
}

export async function getRule(uid: string): Promise<ProvRule | null> {
  try {
    return await aRead<ProvRule>(`/api/v1/provisioning/alert-rules/${encodeURIComponent(uid)}`)
  } catch (e) {
    if (e instanceof GrafanaError && e.status === 404) return null
    throw e
  }
}

export interface RuleVersion { version: number; updated: string; updatedBy: string; rule: ProvRule }

interface RulerVersion {
  for?: string; keep_firing_for?: string; labels?: Record<string, string>; annotations?: Record<string, string>
  grafana_alert: {
    uid: string; title: string; condition: string; data: ProvRule['data']; namespace_uid: string; rule_group: string
    no_data_state: ProvRule['noDataState']; exec_err_state: ProvRule['execErrState']; is_paused?: boolean
    notification_settings?: ProvRule['notification_settings']; updated: string; version?: number; updated_by?: { name?: string }
  }
}

export async function ruleVersions(uid: string): Promise<RuleVersion[]> {
  const v = await aRead<RulerVersion[]>(`/api/ruler/grafana/api/v1/rule/${encodeURIComponent(uid)}/versions`)
  return v.map((x) => {
    const g = x.grafana_alert
    return {
      version: g.version ?? 0,
      updated: g.updated,
      updatedBy: g.updated_by?.name ?? 'unknown',
      rule: {
        uid: g.uid, title: g.title, folderUID: g.namespace_uid, ruleGroup: g.rule_group, condition: g.condition, data: g.data,
        noDataState: g.no_data_state, execErrState: g.exec_err_state, for: x.for ?? '0s', keep_firing_for: x.keep_firing_for ?? '0s',
        isPaused: Boolean(g.is_paused), labels: x.labels ?? {}, annotations: x.annotations ?? {},
        notification_settings: g.notification_settings ?? null,
      },
    }
  }).sort((a, b) => b.version - a.version)
}

export interface HistoryEntry { time: number; from: string; to: string; text: string; values?: string }

/** State changes Grafana recorded for this rule (annotation-backed state history). */
export async function ruleHistory(uid: string, days = 7): Promise<HistoryEntry[]> {
  const to = Date.now()
  const from = to - days * 86400_000
  const d = await aRead<{ data?: { values?: unknown[][] } }>(`/api/v1/rules/history?ruleUID=${encodeURIComponent(uid)}&from=${Math.floor(from / 1000)}&to=${Math.floor(to / 1000)}&limit=250`)
  const v = d.data?.values ?? []
  const n = (v[0] as unknown[] | undefined)?.length ?? 0
  const out: HistoryEntry[] = []
  for (let i = 0; i < n; i++) {
    const data = v[4]?.[i] as { values?: Record<string, number> } | undefined
    out.push({
      time: Number(v[0][i]),
      text: String(v[1]?.[i] ?? ''),
      from: String(v[2]?.[i] ?? ''),
      to: String(v[3]?.[i] ?? ''),
      values: data?.values ? Object.entries(data.values).map(([k, x]) => `${k}=${Math.round(x * 100) / 100}`).join(' ') : undefined,
    })
  }
  return out.sort((a, b) => b.time - a.time)
}

/* ------------------------------------------------------------- writes */

/** The fields that define a rule, for checking a read-back against what was meant. */
export function projection(r: ProvRule | null) {
  if (!r) return null
  const [a, b, c] = r.data
  return {
    title: r.title, folderUID: r.folderUID, ruleGroup: r.ruleGroup, condition: r.condition, for: r.for,
    keep_firing_for: r.keep_firing_for ?? '0s', noDataState: r.noDataState, execErrState: r.execErrState,
    isPaused: Boolean(r.isPaused), labels: r.labels ?? {}, annotations: r.annotations ?? {},
    receiver: r.notification_settings?.receiver ?? null,
    expr: a?.model?.expr ?? null, range: a?.relativeTimeRange ?? null,
    reducer: b?.model?.reducer ?? null, evaluator: (c?.model?.conditions as Array<{ evaluator: unknown }> | undefined)?.[0]?.evaluator ?? null,
  }
}
const sameRule = (want: ProvRule, got: ProvRule | null) =>
  stable(projection(want)) === stable(projection(got)) ? null : 'Grafana saved something different from what was sent.'

/**
 * A fingerprint of a rule's content, used to tell whether someone changed it since a page
 * was opened. Grafana's `updated` time is not usable for that: writing a rule group bumps it
 * on every rule in the group, so pausing one rule would block saves on all its neighbours.
 */
export function ruleHash(r: ProvRule): string {
  return createHash('sha256').update(stable(r)).digest('base64url').slice(0, 16)
}

/** Deterministic uid from where the rule lives and its name, so a repeated submit cannot make two. */
export function uidFor(folderUID: string, group: string, title: string): string {
  return 'mtr' + createHash('sha256').update(`${folderUID}\u0000${group}\u0000${title}`).digest('base64url').replace(/[-_]/g, '').slice(0, 16)
}

const rulePath = (uid: string) => `/api/v1/provisioning/alert-rules/${encodeURIComponent(uid)}`

export async function createRule(form: RuleForm, by: string, groupInterval?: number): Promise<RunResult<ProvRule>> {
  const uid = uidFor(form.folderUID, form.ruleGroup.trim(), form.title.trim())
  const existing = await getRule(uid)
  if (existing) return { ok: false, id: '', error: 'A rule with this name already exists in this folder and group.', restored: false }
  const rule = applyForm(form, null, uid)
  const res = await runChange<ProvRule>({
    by, kind: 'rule', action: 'create', key: `rule:${uid}`, title: rule.title, summary: describeRule(form),
    before: null,
    apply: async () => { await aWrite('POST', '/api/v1/provisioning/alert-rules', rule) },
    readBack: () => getRule(uid),
    check: (got) => sameRule(rule, got),
    restore: async () => { await aWrite('DELETE', rulePath(uid)) },
  })
  if (res.ok && groupInterval) await setGroupInterval(form.folderUID, form.ruleGroup.trim(), groupInterval, by).catch(() => {})
  return res
}

/**
 * Update a rule. `baseHash` is the rule's ruleHash when the editor opened it: if Grafana's
 * copy has changed since, the save is refused rather than overwriting someone else's change.
 */
export async function updateRule(uid: string, form: RuleForm, by: string, baseHash: string | undefined, action: 'update' | 'pause' | 'resume' | 'restore' | 'trial' | 'promote' = 'update', summary?: string): Promise<RunResult<ProvRule>> {
  const current = await getRule(uid)
  if (!current) return { ok: false, id: '', error: 'This rule no longer exists in Grafana.', restored: false }
  if (baseHash && ruleHash(current) !== baseHash) {
    return { ok: false, id: '', error: `Someone changed this rule in Grafana at ${current.updated} since you opened it. Reload to see their version, then make your change again.`, restored: false }
  }
  const next = applyForm(form, current, uid)
  return putRule(current, next, by, action, summary ?? describeChange(current, next))
}

/** Write a whole rule (used by the form, restore, trial mode and bulk changes). */
const groupPath = (folderUID: string, group: string) =>
  `/api/v1/provisioning/folder/${encodeURIComponent(folderUID)}/rule-groups/${encodeURIComponent(group)}`

export async function putRule(current: ProvRule, next: ProvRule, by: string, action: Parameters<typeof updateRule>[4], summary: string): Promise<RunResult<ProvRule>> {
  const uid = current.uid
  const clean = (r: ProvRule) => { const x = structuredClone(r); delete x.updated; delete x.provenance; delete x.id; return x }
  // Grafana 13's single-rule PUT leaves out the paused flag when it compares old and new: a
  // write that only pauses or resumes a rule is answered 200 and changes nothing. Writing the
  // rule's group does apply it, so those go through the group, with every other rule in the
  // group sent back exactly as just read.
  if (Boolean(next.isPaused) !== Boolean(current.isPaused) && next.folderUID === current.folderUID && next.ruleGroup === current.ruleGroup) {
    const path = groupPath(current.folderUID, current.ruleGroup)
    const writeInGroup = async (rule: ProvRule) => {
      const group = await aRead<RuleGroupBody>(path)
      if (!group.rules?.some((r) => r.uid === uid)) throw new Error('This rule is no longer in its group. Reload and try again.')
      await aWrite('PUT', path, { ...group, rules: group.rules.map((r) => (r.uid === uid ? clean(rule) : r)) })
    }
    return runChange<ProvRule>({
      by, kind: 'rule', action: action ?? 'update', key: `rule:${uid}`, title: next.title, summary,
      before: current,
      apply: () => writeInGroup(next),
      readBack: () => getRule(uid),
      check: (got) => sameRule(next, got),
      restore: () => writeInGroup(current),
    })
  }
  return runChange<ProvRule>({
    by, kind: 'rule', action: action ?? 'update', key: `rule:${uid}`, title: next.title, summary,
    before: current,
    apply: async () => { await aWrite('PUT', rulePath(uid), clean(next)) },
    readBack: () => getRule(uid),
    check: (got) => sameRule(next, got),
    restore: async () => { await aWrite('PUT', rulePath(uid), clean(current)) },
  })
}

export async function deleteRule(uid: string, by: string, baseHash: string | undefined): Promise<RunResult<ProvRule>> {
  const current = await getRule(uid)
  if (!current) return { ok: false, id: '', error: 'This rule no longer exists in Grafana.', restored: false }
  if (baseHash && ruleHash(current) !== baseHash) {
    return { ok: false, id: '', error: 'Someone changed this rule since you opened it. Reload before deleting.', restored: false }
  }
  const restoreBody = structuredClone(current)
  delete restoreBody.updated; delete restoreBody.provenance; delete restoreBody.id
  return runChange<ProvRule>({
    by, kind: 'rule', action: 'delete', key: `rule:${uid}`, title: current.title, summary: 'Deleted.',
    before: current,
    apply: async () => { await aWrite('DELETE', rulePath(uid)) },
    readBack: () => getRule(uid),
    check: (got) => (got ? 'Grafana still has the rule.' : null),
    restore: async () => { await aWrite('POST', '/api/v1/provisioning/alert-rules', restoreBody) },
  })
}

export async function setPaused(uid: string, paused: boolean, by: string): Promise<RunResult<ProvRule>> {
  const current = await getRule(uid)
  if (!current) return { ok: false, id: '', error: 'This rule no longer exists in Grafana.', restored: false }
  if (Boolean(current.isPaused) === paused) return { ok: true, id: '', after: current }
  const next = { ...structuredClone(current), isPaused: paused }
  return putRule(current, next, by, paused ? 'pause' : 'resume', paused ? 'Paused: it evaluates nothing until resumed.' : 'Resumed.')
}

export async function restoreVersion(uid: string, version: number, by: string): Promise<RunResult<ProvRule>> {
  const [current, versions] = await Promise.all([getRule(uid), ruleVersions(uid)])
  const v = versions.find((x) => x.version === version)
  if (!current || !v) return { ok: false, id: '', error: 'That version is no longer available.', restored: false }
  return putRule(current, { ...v.rule, uid }, by, 'restore', `Restored version ${version} (saved ${v.updated} by ${v.updatedBy}).`)
}

interface RuleGroupBody { title: string; folderUid: string; interval: number; rules: ProvRule[] }

export async function setGroupInterval(folderUID: string, group: string, interval: number, by: string): Promise<RunResult<RuleGroupBody>> {
  const path = groupPath(folderUID, group)
  const current = await aRead<RuleGroupBody>(path)
  if (current.interval === interval) return { ok: true, id: '', after: current }
  return runChange<RuleGroupBody>({
    by, kind: 'group', action: 'update', key: `group:${folderUID}/${group}`, title: `Group ${group}`,
    summary: `Evaluates every ${interval} s (was ${current.interval} s).`, before: { interval: current.interval },
    apply: async () => { await aWrite('PUT', path, { ...current, interval }) },
    readBack: () => aRead<RuleGroupBody>(path),
    check: (got) => (got?.interval === interval ? null : 'Grafana kept a different interval.'),
    restore: async () => { await aWrite('PUT', path, current) },
    track: false,
  })
}

/** "threshold 80 -> 85; for 5m -> 10m" from two versions of a rule. */
export function describeChange(a: ProvRule, b: ProvRule): string {
  const pa = projection(a)!
  const pb = projection(b)!
  const parts: string[] = []
  const say = (label: string, x: unknown, y: unknown) => {
    const sx = typeof x === 'string' ? x : JSON.stringify(x)
    const sy = typeof y === 'string' ? y : JSON.stringify(y)
    if (sx !== sy) parts.push(`${label} ${short(sx)} → ${short(sy)}`)
  }
  say('name', pa.title, pb.title)
  say('query', pa.expr, pb.expr)
  say('condition', pa.evaluator, pb.evaluator)
  say('reducer', pa.reducer, pb.reducer)
  say('pending', pa.for, pb.for)
  say('keep firing', pa.keep_firing_for, pb.keep_firing_for)
  say('no data', pa.noDataState, pb.noDataState)
  say('on error', pa.execErrState, pb.execErrState)
  say('labels', pa.labels, pb.labels)
  say('annotations', pa.annotations, pb.annotations)
  say('contact point', pa.receiver ?? 'routing tree', pb.receiver ?? 'routing tree')
  say('folder', pa.folderUID, pb.folderUID)
  say('group', pa.ruleGroup, pb.ruleGroup)
  say('paused', pa.isPaused, pb.isPaused)
  return parts.length ? parts.join('; ') : 'No change.'
}
const short = (s: string) => (s.length > 80 ? s.slice(0, 77) + '…' : s)

/** Contact point name -> titles of the rules that send to it directly. */
export async function rulesByReceiver(): Promise<Map<string, string[]>> {
  const { rules } = await listRules()
  const m = new Map<string, string[]>()
  for (const r of rules) {
    const n = r.rule.notification_settings?.receiver
    if (n) m.set(n, [...(m.get(n) ?? []), r.rule.title])
  }
  return m
}

const noisy: { at: number; rows: Array<{ uid: string; title: string; changes: number; fired: number }> } = { at: 0, rows: [] }

/** State changes per rule over the last 24 h, most often fired first; cached for 10 minutes. */
export async function noisiestRules(rules: RuleView[]) {
  if (Date.now() - noisy.at < 600_000) return noisy.rows
  const out: typeof noisy.rows = []
  const queue = rules.filter((r) => !r.rule.isPaused)
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let r = queue.shift(); r; r = queue.shift()) {
      try {
        const h = await ruleHistory(r.rule.uid, 1)
        out.push({ uid: r.rule.uid, title: r.rule.title, changes: h.length, fired: h.filter((x) => /alerting/i.test(x.to)).length })
      } catch { /* skip a rule whose history cannot be read */ }
    }
  }))
  noisy.rows = out.sort((a, b) => b.fired - a.fired || b.changes - a.changes)
  noisy.at = Date.now()
  return noisy.rows
}

export { toForm }
