/**
 * The shapes of Grafana's alerting resources, and MONTRA's structured rule form.
 *
 * Every rule in this estate is the same three steps: a query, a reduce, a threshold.
 * The form edits exactly those parts and leaves every other field of the stored rule
 * as it was, so opening and saving a rule unchanged changes nothing in Grafana.
 * No server-only imports: the editor (a client component) uses these too.
 */

export type NoDataState = 'OK' | 'NoData' | 'Alerting' | 'KeepLast'
export type ExecErrState = 'OK' | 'Error' | 'Alerting' | 'KeepLast'

export interface NotificationSettings {
  receiver: string
  group_by?: string[]
  group_wait?: string
  group_interval?: string
  repeat_interval?: string
  mute_time_intervals?: string[]
}

export interface ProvQuery {
  refId: string
  queryType?: string
  relativeTimeRange: { from: number; to: number }
  datasourceUid: string
  model: Record<string, unknown> & { refId?: string }
}

/** A rule as Grafana's provisioning API returns and accepts it. */
export interface ProvRule {
  uid: string
  title: string
  folderUID: string
  ruleGroup: string
  condition: string
  data: ProvQuery[]
  noDataState: NoDataState
  execErrState: ExecErrState
  for: string
  keep_firing_for?: string
  isPaused?: boolean
  labels?: Record<string, string> | null
  annotations?: Record<string, string> | null
  notification_settings?: NotificationSettings | null
  updated?: string
  provenance?: string
  orgID?: number
  id?: number
  [k: string]: unknown
}

export const REDUCERS = ['last', 'mean', 'max', 'min', 'sum', 'count'] as const
export type Reducer = (typeof REDUCERS)[number]

export const OPS = ['gt', 'gte', 'lt', 'lte', 'eq', 'ne', 'within_range', 'outside_range'] as const
export type Op = (typeof OPS)[number]

export const OP_WORDS: Record<Op, string> = {
  gt: 'is above', gte: 'is at or above', lt: 'is below', lte: 'is at or below',
  eq: 'equals', ne: 'is not', within_range: 'is between', outside_range: 'is outside',
}

export type RouteChoice = { mode: 'tree' } | { mode: 'contact'; receiver: string; repeatInterval?: string }

/** What the editor shows. */
export interface RuleForm {
  uid?: string
  title: string
  folderUID: string
  ruleGroup: string
  datasourceUid: string
  expr: string
  /** Seconds of history the query looks at (relativeTimeRange.from). */
  window: number
  instant: boolean
  reducer: Reducer
  op: Op
  threshold: number
  threshold2?: number
  for: string
  keepFiringFor: string
  noDataState: NoDataState
  execErrState: ExecErrState
  labels: Record<string, string>
  annotations: Record<string, string>
  route: RouteChoice
  paused: boolean
}

/** One severity scale (decision D6), and how today's seven spellings map onto it. */
export const SEVERITIES = ['critical', 'major', 'minor', 'info'] as const
export type SeverityName = (typeof SEVERITIES)[number]
export const SEVERITY_MAP: Record<string, SeverityName> = {
  critical: 'critical', disaster: 'critical', crit: 'critical',
  major: 'major', high: 'major',
  minor: 'minor', warning: 'minor', warn: 'minor',
  info: 'info', cleanups: 'info', low: 'info',
}
export const normalizeSeverity = (s: string | undefined): SeverityName | null => (s ? SEVERITY_MAP[s.toLowerCase()] ?? null : null)

/** Label keys MONTRA offers. Others need a reason (they are allowed, but flagged). */
export const LABEL_KEYS = ['severity', 'product', 'area', 'type', 'service', 'host'] as const
/** Labels and annotations MONTRA uses internally and never shows as editable. */
export const INTERNAL_LABELS = new Set(['montra_trial'])
export const TRIAL_RESTORE = 'montra_trial_restore'

/** A rule in trial keeps its real routing here; the editor edits that, not the trial receiver. */
function trialRoute(r: ProvRule): RouteChoice | null {
  if (!r.labels?.montra_trial) return null
  try {
    const x = JSON.parse(r.annotations?.[TRIAL_RESTORE] ?? '{}') as { receiver?: string | null; repeat?: string }
    return x.receiver ? { mode: 'contact', receiver: x.receiver, repeatInterval: x.repeat } : { mode: 'tree' }
  } catch {
    return { mode: 'tree' }
  }
}

/** True when a rule is query -> reduce -> threshold, the shape the builder edits. */
export function fitsBuilder(r: ProvRule): boolean {
  if (r.data.length !== 3 || r.condition !== r.data[2].refId) return false
  const [a, b, c] = r.data
  return a.datasourceUid !== '__expr__'
    && b.datasourceUid === '__expr__' && b.model.type === 'reduce' && b.model.expression === a.refId
    && c.datasourceUid === '__expr__' && c.model.type === 'threshold' && c.model.expression === b.refId
}

interface Evaluator { type: string; params: number[] }
const evaluatorOf = (c: ProvQuery): Evaluator =>
  ((c.model.conditions as Array<{ evaluator: Evaluator }> | undefined)?.[0]?.evaluator) ?? { type: 'gt', params: [0] }

export function toForm(r: ProvRule): RuleForm {
  const [a, b, c] = r.data
  const ev = evaluatorOf(c)
  const ns = r.notification_settings
  return {
    uid: r.uid,
    title: r.title,
    folderUID: r.folderUID,
    ruleGroup: r.ruleGroup,
    datasourceUid: a.datasourceUid,
    expr: String(a.model.expr ?? ''),
    window: a.relativeTimeRange?.from ?? 600,
    instant: a.model.instant !== false && a.model.range !== true,
    reducer: (REDUCERS as readonly string[]).includes(String(b.model.reducer)) ? (b.model.reducer as Reducer) : 'last',
    op: (OPS as readonly string[]).includes(ev.type) ? (ev.type as Op) : 'gt',
    threshold: Number(ev.params[0] ?? 0),
    threshold2: ev.params.length > 1 ? Number(ev.params[1]) : undefined,
    for: r.for || '0s',
    keepFiringFor: r.keep_firing_for || '0s',
    noDataState: r.noDataState,
    execErrState: r.execErrState,
    labels: Object.fromEntries(Object.entries(r.labels ?? {}).filter(([k]) => !INTERNAL_LABELS.has(k))),
    annotations: Object.fromEntries(Object.entries(r.annotations ?? {}).filter(([k]) => k !== TRIAL_RESTORE)),
    route: trialRoute(r) ?? (ns?.receiver ? { mode: 'contact', receiver: ns.receiver, repeatInterval: ns.repeat_interval } : { mode: 'tree' }),
    paused: Boolean(r.isPaused),
  }
}

/** A brand-new rule's three queries, in the exact shape the existing rules use. */
function freshData(datasourceUid: string): ProvQuery[] {
  return [
    { refId: 'A', queryType: '', relativeTimeRange: { from: 600, to: 0 }, datasourceUid,
      model: { editorMode: 'code', expr: '', instant: true, range: false, intervalMs: 1000, maxDataPoints: 43200, refId: 'A' } },
    { refId: 'B', queryType: 'expression', relativeTimeRange: { from: 0, to: 0 }, datasourceUid: '__expr__',
      model: { conditions: [{ evaluator: { params: [], type: 'gt' }, operator: { type: 'and' }, query: { params: [] }, reducer: { params: [], type: 'last' }, type: 'query' }],
        datasource: { type: '__expr__', uid: '__expr__' }, expression: 'A', intervalMs: 1000, maxDataPoints: 43200, reducer: 'last', refId: 'B', type: 'reduce' } },
    { refId: 'C', queryType: 'expression', relativeTimeRange: { from: 0, to: 0 }, datasourceUid: '__expr__',
      model: { conditions: [{ evaluator: { params: [0], type: 'gt' }, operator: { type: 'and' }, query: { params: ['C'] }, reducer: { params: [], type: 'last' }, type: 'query' }],
        datasource: { type: '__expr__', uid: '__expr__' }, expression: 'B', intervalMs: 1000, maxDataPoints: 43200, refId: 'C', type: 'threshold' } },
  ]
}

/**
 * Apply the form to a stored rule (or to a fresh skeleton). Only the fields the form
 * shows are written; unknown fields and model extras (legendFormat, editorMode...) stay.
 */
export function applyForm(form: RuleForm, base: ProvRule | null, uid: string): ProvRule {
  const r: ProvRule = base ? structuredClone(base) : {
    uid, title: '', folderUID: '', ruleGroup: '', condition: 'C', data: freshData(form.datasourceUid),
    noDataState: 'NoData', execErrState: 'Error', for: '5m', keep_firing_for: '0s',
  }
  delete r.updated; delete r.provenance; delete r.id
  const [a, b, c] = r.data
  a.datasourceUid = form.datasourceUid
  a.relativeTimeRange = { from: form.window, to: 0 }
  a.model.expr = form.expr
  a.model.instant = form.instant
  a.model.range = !form.instant
  b.model.reducer = form.reducer
  const params = form.op === 'within_range' || form.op === 'outside_range'
    ? [form.threshold, form.threshold2 ?? form.threshold] : [form.threshold]
  const conds = (c.model.conditions as Array<{ evaluator: Evaluator }> | undefined) ?? []
  if (conds[0]) conds[0].evaluator = { type: form.op, params }
  c.model.conditions = conds.length ? conds : [{ evaluator: { type: form.op, params } }]

  const trial = base?.labels?.montra_trial
  r.uid = base?.uid ?? uid
  r.title = form.title.trim()
  r.folderUID = form.folderUID
  r.ruleGroup = form.ruleGroup.trim()
  r.for = form.for
  r.keep_firing_for = form.keepFiringFor
  r.noDataState = form.noDataState
  r.execErrState = form.execErrState
  r.labels = { ...cleanMap(form.labels), ...(trial ? { montra_trial: trial } : {}) }
  r.annotations = cleanMap(form.annotations)
  r.isPaused = form.paused
  if (trial) {
    // In trial the rule keeps sending to MONTRA; the routing chosen here applies on promotion.
    r.annotations[TRIAL_RESTORE] = JSON.stringify(form.route.mode === 'contact'
      ? { receiver: form.route.receiver, repeat: form.route.repeatInterval }
      : { receiver: null })
  } else {
    r.notification_settings = form.route.mode === 'contact'
      ? { ...(base?.notification_settings ?? {}), receiver: form.route.receiver, ...(form.route.repeatInterval ? { repeat_interval: form.route.repeatInterval } : {}) }
      : null
  }
  return r
}

function cleanMap(m: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(m).map(([k, v]) => [k.trim(), v.trim()]).filter(([k, v]) => k && v))
}

const DURATION = /^(\d+(ms|s|m|h|d|w))+$/
export const durationOk = (s: string) => s === '0' || DURATION.test(s)
export function durationSeconds(s: string): number {
  let t = 0
  for (const m of s.matchAll(/(\d+)(ms|s|m|h|d|w)/g)) t += Number(m[1]) * { ms: 0.001, s: 1, m: 60, h: 3600, d: 86400, w: 604800 }[m[2] as 'ms']
  return t
}

/** Problems that stop a save. Warnings (allowed, but said) come from `ruleWarnings`. */
export function ruleProblems(f: RuleForm): string[] {
  const p: string[] = []
  if (!f.title.trim()) p.push('Give the rule a name.')
  if (f.title.length > 190) p.push('The name is too long.')
  if (!f.folderUID) p.push('Choose a folder.')
  if (!f.ruleGroup.trim()) p.push('Choose or name an evaluation group.')
  if (!f.expr.trim()) p.push('Write the query.')
  if (!Number.isFinite(f.threshold)) p.push('The threshold must be a number.')
  if ((f.op === 'within_range' || f.op === 'outside_range') && !Number.isFinite(f.threshold2 ?? NaN)) p.push('A range needs a second number.')
  if (!durationOk(f.for)) p.push('Pending time must look like 5m, 30s or 1h.')
  if (!durationOk(f.keepFiringFor)) p.push('Keep-firing time must look like 0s, 5m or 1h.')
  if (!(f.window >= 60 && f.window <= 7 * 86400)) p.push('The query window must be between 1 minute and 7 days.')
  const sev = f.labels.severity
  if (!sev) p.push('Choose a severity.')
  else if (!(SEVERITIES as readonly string[]).includes(sev)) p.push(`Severity must be one of ${SEVERITIES.join(', ')}.`)
  if (!f.annotations.summary?.trim()) p.push('Write a one-line summary: it is the first line of the message.')
  if (f.route.mode === 'contact' && !f.route.receiver) p.push('Choose the contact point, or send through the routing tree.')
  for (const k of Object.keys(f.labels)) if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(k)) p.push(`Label name "${k}" may only use letters, digits and underscore.`)
  return p
}

export function ruleWarnings(f: RuleForm): string[] {
  const w: string[] = []
  if (durationSeconds(f.for) < 60) w.push('A pending time under 1 minute alerts on a single bad evaluation. Most rules here use 2 to 10 minutes.')
  for (const k of Object.keys(f.labels)) if (!(LABEL_KEYS as readonly string[]).includes(k)) w.push(`"${k}" is not one of the usual labels (${LABEL_KEYS.join(', ')}). Routing and silences match on labels, so a new one is worth a moment's thought.`)
  if (f.route.mode === 'tree' && !/instance/.test(f.expr) && !/by\s*\([^)]*instance/.test(f.expr)) {
    w.push('The routing tree matches on the instance label. If this query drops it (for example with sum without a by), the alert goes to the default contact point.')
  }
  if (f.noDataState === 'Alerting') w.push('No data is set to fire. That alerts whenever the data stops, including when a host is simply removed.')
  return w
}

/** The rule in one sentence, for lists and confirmations. */
export function describeRule(f: RuleForm): string {
  const range = f.op === 'within_range' || f.op === 'outside_range' ? `${f.threshold} and ${f.threshold2}` : String(f.threshold)
  const reduce = f.reducer === 'last' ? 'the latest value' : `the ${f.reducer} over ${Math.round(f.window / 60)} min`
  return `Fires when ${reduce} ${OP_WORDS[f.op]} ${range}${durationSeconds(f.for) > 0 ? ` for ${f.for}` : ''}.`
}

export interface ContactPoint {
  uid: string
  name: string
  type: string
  settings: Record<string, unknown>
  disableResolveMessage?: boolean
  provenance?: string
}

export interface Matcher { name: string; op: '=' | '!=' | '=~' | '!~'; value: string }

export interface Route {
  receiver?: string
  group_by?: string[]
  object_matchers?: Array<[string, string, string]>
  matchers?: string[]
  continue?: boolean
  group_wait?: string
  group_interval?: string
  repeat_interval?: string
  mute_time_intervals?: string[]
  active_time_intervals?: string[]
  routes?: Route[]
  provenance?: string
  [k: string]: unknown
}

export interface MuteTiming {
  name: string
  time_intervals: Array<{
    times?: Array<{ start_time: string; end_time: string }>
    weekdays?: string[]
    days_of_month?: string[]
    months?: string[]
    years?: string[]
    location?: string
  }>
  version?: string
  provenance?: string
}

export interface Template { name: string; template: string; version?: string; provenance?: string }

export interface AlertInstance {
  fingerprint: string
  labels: Record<string, string>
  annotations: Record<string, string>
  startsAt: string
  status: { state: 'active' | 'suppressed' | 'unprocessed'; silencedBy: string[]; inhibitedBy: string[] }
  receivers: Array<{ name: string }>
  generatorURL?: string
}

export interface Silence {
  id: string
  matchers: Array<{ name: string; value: string; isRegex: boolean; isEqual?: boolean }>
  startsAt: string
  endsAt: string
  createdBy: string
  comment: string
  status: { state: 'active' | 'pending' | 'expired' }
}

/** Rule uid from a Grafana generatorURL (/alerting/grafana/<uid>/view). */
export function ruleUidFromUrl(u?: string): string | null {
  const m = u ? /\/alerting\/grafana\/([^/?#]+)\/view/.exec(u) : null
  return m ? decodeURIComponent(m[1]) : null
}

/** A mute-timing window in words. */
export function describeWindow(w: MuteTiming['time_intervals'][number]): string {
  const parts = [
    w.weekdays?.length ? w.weekdays.join(', ') : '',
    w.days_of_month?.length ? `days ${w.days_of_month.join(', ')}` : '',
    w.months?.length ? w.months.join(', ') : '',
    w.years?.length ? w.years.join(', ') : '',
    w.times?.length ? w.times.map((t) => `${t.start_time}–${t.end_time}`).join(', ') : 'all day',
    w.location ? `(${w.location})` : '(UTC)',
  ]
  return parts.filter(Boolean).join(' ')
}
