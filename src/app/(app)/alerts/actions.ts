'use server'

import { redirect } from 'next/navigation'
import { refresh } from 'next/cache'
import { adminOrReason, operatorOrReason } from '@/lib/auth/dal'
import { getConfig, saveSection } from '@/lib/config'
import { writesConfigured, aRead, aWrite, stable } from '@/lib/alerting/http'
import { getChange, rateLimited, type RunResult } from '@/lib/alerting/changes'
import {
  createRule, deleteRule, getRule, listRules, putRule, restoreVersion, setGroupInterval, setPaused, updateRule,
} from '@/lib/alerting/rules'
import { previewRule, STORM_CONFIRM, STORM_REFUSE, type Preview } from '@/lib/alerting/preview'
import { promote, startTrial } from '@/lib/alerting/trial'
import { createSilence, expireSilence, listSilences, silenceProblems, type SilenceInput } from '@/lib/alerting/am'
import { severityMatchers } from '@/lib/alerting/route-sim'
import {
  contactProblems, deleteContactPoint, deleteMuteTiming, deleteTemplate, getRoutes, listMuteTimings, listTemplates,
  muteProblems, routeProblems, saveContactPoint, saveMuteTiming, saveRoutes, saveTemplate, templateProblems, testContactPoint, TYPE_FIELDS,
} from '@/lib/alerting/notify'
import { adoptBaseline, readBundle, unlocked, writeExport } from '@/lib/alerting/inventory'
import {
  normalizeSeverity, OPS, REDUCERS, ruleProblems, ruleWarnings, type MuteTiming, type NoDataState, type ExecErrState,
  type Op, type Reducer, type Route, type RuleForm, type ProvRule,
} from '@/lib/alerting/model'

export interface ActState {
  ok?: string
  error?: string
  problems?: string[]
  warnings?: string[]
  preview?: Preview
  needsConfirm?: string
  changeId?: string
}

const s = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim()
const all = (fd: FormData, k: string) => fd.getAll(k).map((v) => String(v))

type Who = { user: { username: string } }
async function gate(level: 'admin' | 'operator'): Promise<Who | ActState> {
  const who = level === 'admin' ? await adminOrReason() : await operatorOrReason()
  if ('error' in who) return { error: who.error }
  const w = await writesConfigured()
  if (!w.ok) return { error: w.reason }
  if (rateLimited(who.user.username)) return { error: 'Too many changes in a minute. Wait a moment.' }
  return who
}

const many = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

function result<T>(r: RunResult<T>, okText: string): ActState {
  return r.ok ? { ok: okText, changeId: r.id } : { error: r.error }
}

/* ================================================================== rules */

function pairs(fd: FormData, k: string, v: string): Record<string, string> {
  const ks = all(fd, k)
  const vs = all(fd, v)
  return Object.fromEntries(ks.map((key, i) => [key.trim(), (vs[i] ?? '').trim()]).filter(([key, val]) => key && val))
}

async function formFrom(fd: FormData): Promise<RuleForm> {
  const ds = s(fd, 'datasourceUid') || (await getConfig()).grafana.metricsDatasourceUid.value
  const op = s(fd, 'op') as Op
  const reducer = s(fd, 'reducer') as Reducer
  const labels = pairs(fd, 'labelKey', 'labelValue')
  const sev = s(fd, 'severity')
  if (sev) labels.severity = sev
  const annotations = pairs(fd, 'annKey', 'annValue')
  for (const k of ['summary', 'description', 'runbook_url']) { const v = s(fd, k); if (v) annotations[k] = v; else delete annotations[k] }
  const mode = s(fd, 'routeMode') === 'contact' ? 'contact' : 'tree'
  return {
    uid: s(fd, 'uid') || undefined,
    title: s(fd, 'title'),
    folderUID: s(fd, 'folderUID'),
    ruleGroup: s(fd, 'ruleGroup') === '__new__' ? s(fd, 'newGroup') : s(fd, 'ruleGroup'),
    datasourceUid: ds,
    expr: String(fd.get('expr') ?? '').trim(),
    window: Math.round(Number(s(fd, 'windowMinutes') || '10') * 60),
    instant: s(fd, 'instant') !== 'range',
    reducer: (REDUCERS as readonly string[]).includes(reducer) ? reducer : 'last',
    op: (OPS as readonly string[]).includes(op) ? op : 'gt',
    threshold: Number(s(fd, 'threshold')),
    threshold2: s(fd, 'threshold2') ? Number(s(fd, 'threshold2')) : undefined,
    for: s(fd, 'for') || '5m',
    keepFiringFor: s(fd, 'keepFiringFor') || '0s',
    noDataState: (s(fd, 'noDataState') || 'NoData') as NoDataState,
    execErrState: (s(fd, 'execErrState') || 'Error') as ExecErrState,
    labels,
    annotations,
    route: mode === 'contact' ? { mode, receiver: s(fd, 'receiver'), repeatInterval: s(fd, 'repeatInterval') || undefined } : { mode: 'tree' },
    paused: s(fd, 'paused') === '1',
  }
}

export async function previewRuleAction(_: ActState, fd: FormData): Promise<ActState> {
  const who = await adminOrReason()
  if ('error' in who) return { error: who.error }
  const form = await formFrom(fd)
  const preview = await previewRule(form)
  return { preview, problems: ruleProblems(form), warnings: ruleWarnings(form) }
}

export async function saveRuleAction(_: ActState, fd: FormData): Promise<ActState> {
  const who = await gate('admin')
  if (!('user' in who)) return who
  const form = await formFrom(fd)
  const problems = ruleProblems(form)
  if (problems.length) return { error: 'Fix these first.', problems, warnings: ruleWarnings(form) }
  const { folders } = await listRules()
  if (!folders.some((f) => f.uid === form.folderUID)) return { error: 'That folder does not exist in Grafana. Reload the page and choose again.' }

  // The storm guard runs on the server, whatever the page showed.
  const preview = await previewRule(form)
  if (!preview.ok) return { error: preview.error, preview }
  const startTrialAfter = s(fd, 'trialHours') ? Number(s(fd, 'trialHours')) : 0
  if (preview.firing > STORM_REFUSE && !startTrialAfter && !form.paused) {
    return { error: `It would fire for ${preview.firing} series right now. Over ${STORM_REFUSE} is refused unless the rule starts in trial mode or paused.`, preview }
  }
  if (preview.firing > STORM_CONFIRM && s(fd, 'stormOk') !== '1') {
    return { needsConfirm: `It would fire for ${preview.firing} series right now, which is ${preview.firing} messages in the first minutes. Tick "I expect this many" to save anyway.`, preview }
  }

  const by = who.user.username
  let r: RunResult<ProvRule>
  if (form.uid) {
    r = await updateRule(form.uid, form, by, s(fd, 'baseHash') || undefined)
  } else {
    const interval = s(fd, 'ruleGroup') === '__new__' ? Number(s(fd, 'newGroupInterval') || '60') : undefined
    r = await createRule(form, by, interval)
  }
  if (!r.ok) return { error: r.error, preview }
  const uid = r.after?.uid ?? form.uid!
  if (startTrialAfter > 0) {
    const t = await startTrial(uid, startTrialAfter, by)
    if (!t.ok) return { error: `Saved, but trial mode could not start: ${t.error}` }
  }
  refresh()
  redirect(`/alerts/rules/${encodeURIComponent(uid)}?saved=${r.id}`)
}

export async function deleteRuleAction(_: ActState, fd: FormData): Promise<ActState> {
  const who = await gate('admin')
  if (!('user' in who)) return who
  const uid = s(fd, 'uid')
  const cur = await getRule(uid)
  if (!cur) return { error: 'This rule no longer exists.' }
  if (s(fd, 'confirm') !== cur.title) return { error: 'Type the rule’s exact name to delete it.' }
  const r = await deleteRule(uid, who.user.username, s(fd, 'baseHash') || undefined)
  if (!r.ok) return { error: r.error }
  refresh()
  redirect(`/alerts/rules?deleted=${encodeURIComponent(cur.title)}`)
}

export async function pauseRuleAction(_: ActState, fd: FormData): Promise<ActState> {
  const who = await gate('operator')
  if (!('user' in who)) return who
  const paused = s(fd, 'paused') === '1'
  const r = await setPaused(s(fd, 'uid'), paused, who.user.username)
  refresh()
  return result(r, paused ? 'Paused. It evaluates nothing until resumed.' : 'Resumed.')
}

export async function restoreVersionAction(_: ActState, fd: FormData): Promise<ActState> {
  const who = await gate('admin')
  if (!('user' in who)) return who
  const r = await restoreVersion(s(fd, 'uid'), Number(s(fd, 'version')), who.user.username)
  refresh()
  return result(r, `Version ${s(fd, 'version')} restored.`)
}

export async function trialAction(_: ActState, fd: FormData): Promise<ActState> {
  const who = await gate('admin')
  if (!('user' in who)) return who
  const uid = s(fd, 'uid')
  const r = s(fd, 'do') === 'promote' ? await promote(uid, who.user.username) : await startTrial(uid, Number(s(fd, 'hours') || '24'), who.user.username)
  refresh()
  return result(r, s(fd, 'do') === 'promote' ? 'Live: it sends to its real destination again.' : 'In trial: it sends only to MONTRA until promoted.')
}

export async function groupIntervalAction(_: ActState, fd: FormData): Promise<ActState> {
  const who = await gate('admin')
  if (!('user' in who)) return who
  const interval = Number(s(fd, 'interval'))
  if (!(interval >= 10 && interval <= 3600)) return { error: 'Choose an interval between 10 seconds and 1 hour.' }
  const r = await setGroupInterval(s(fd, 'folderUID'), s(fd, 'group'), interval, who.user.username)
  refresh()
  return result(r, `The group now evaluates every ${interval} s.`)
}

export async function bulkAction(_: ActState, fd: FormData): Promise<ActState> {
  const op = s(fd, 'op')
  const who = await gate(op === 'pause' || op === 'resume' ? 'operator' : 'admin')
  if (!('user' in who)) return who
  const uids = all(fd, 'uid').filter(Boolean)
  if (!uids.length) return { error: 'Select at least one rule.' }
  if (uids.length > 100) return { error: 'At most 100 rules at once.' }
  if (s(fd, 'confirm') !== String(uids.length)) return { error: `Type ${uids.length} to confirm changing ${uids.length} rules.` }
  const by = who.user.username
  if (op === 'severity') {
    const uses = severityMatchers(await getRoutes(), await listSilences())
    if (uses.length) {
      return { error: 'Some routing or silences pick alerts by severity, so renaming severities would change where alerts go. Make those accept the new names first (for example severity =~ "Major|major").', problems: uses }
    }
  }
  let done = 0
  const skipped: string[] = []
  const failed: string[] = []
  for (const uid of uids) {
    const cur = await getRule(uid)
    if (!cur) { failed.push(uid); continue }
    let r: RunResult<ProvRule>
    if (op === 'pause' || op === 'resume') r = await setPaused(uid, op === 'pause', by)
    else if (op === 'severity') {
      const was = cur.labels?.severity
      const want = s(fd, 'value') === 'normalize' ? normalizeSeverity(was) : normalizeSeverity(s(fd, 'value'))
      if (!want) { skipped.push(`${cur.title}: severity "${was ?? 'none'}" has no standard name; set it by hand.`); continue }
      if (want === was) continue
      r = await putRule(cur, { ...structuredClone(cur), labels: { ...(cur.labels ?? {}), severity: want } }, by, 'update', `Severity ${cur.labels?.severity ?? 'none'} → ${want}.`)
    } else if (op === 'receiver') {
      const v = s(fd, 'value')
      r = await putRule(cur, { ...structuredClone(cur), notification_settings: v ? { receiver: v } : null }, by, 'update', `Contact point → ${v || 'routing tree'}.`)
    } else return { error: 'Unknown bulk change.' }
    if (r.ok) done++
    else failed.push(`${cur.title}: ${r.error}`)
  }
  refresh()
  const same = uids.length - done - failed.length - skipped.length
  const tail = same > 0 ? ` ${same} already as asked.` : ''
  if (failed.length) return { error: `${done} changed, ${failed.length} not.${tail}`, problems: [...failed, ...skipped] }
  if (skipped.length) return { ok: `${done} rule(s) changed.${tail} ${skipped.length} left alone:`, problems: skipped }
  return { ok: `${done} rule(s) changed.${tail}` }
}

/* ================================================================== silences */

export async function silenceAction(_: ActState, fd: FormData): Promise<ActState> {
  const who = await gate('operator')
  if (!('user' in who)) return who
  const names = all(fd, 'mName'), values = all(fd, 'mValue'), ops = all(fd, 'mOp')
  const matchers = names.map((name, i) => {
    const op = ops[i] ?? '='
    return { name: name.trim(), value: (values[i] ?? '').trim(), isRegex: op.includes('~'), isEqual: !op.startsWith('!') }
  }).filter((m) => m.name)
  const input: SilenceInput = { matchers, hours: Number(s(fd, 'hours')), comment: s(fd, 'comment') }
  const problems = silenceProblems(input)
  if (problems.length) return { error: 'Fix these first.', problems }
  const r = await createSilence(input, who.user.username)
  refresh()
  return result(r, `Silenced for ${input.hours} h.`)
}

export async function expireSilenceAction(_: ActState, fd: FormData): Promise<ActState> {
  const who = await gate('operator')
  if (!('user' in who)) return who
  const r = await expireSilence(s(fd, 'id'), who.user.username)
  refresh()
  return result(r, 'Silence ended.')
}

/* ================================================================== contact points */

export async function saveContactAction(_: ActState, fd: FormData): Promise<ActState> {
  const who = await gate('admin')
  if (!('user' in who)) return who
  const type = s(fd, 'type')
  const settings = Object.fromEntries((TYPE_FIELDS[type] ?? []).map(([k]) => [k, String(fd.get(`set_${k}`) ?? '')]))
  const input = { uid: s(fd, 'uid') || undefined, name: s(fd, 'name'), type, settings, disableResolveMessage: s(fd, 'disableResolve') === '1' }
  const problems = contactProblems(input, !input.uid)
  if (problems.length) return { error: 'Fix these first.', problems }
  const r = await saveContactPoint(input, who.user.username, s(fd, 'baseHash') || null)
  if (!r.ok) return { error: r.error }
  refresh()
  redirect(`/alerts/contact-points?saved=${encodeURIComponent(input.name)}`)
}

export async function deleteContactAction(_: ActState, fd: FormData): Promise<ActState> {
  const who = await gate('admin')
  if (!('user' in who)) return who
  if (s(fd, 'confirm') !== s(fd, 'name')) return { error: 'Type the contact point’s exact name to delete it.' }
  const r = await deleteContactPoint(s(fd, 'uid'), who.user.username)
  if (!r.ok) return { error: r.error }
  refresh()
  redirect(`/alerts/contact-points?deleted=${encodeURIComponent(s(fd, 'name'))}`)
}

export async function testContactAction(_: ActState, fd: FormData): Promise<ActState> {
  const who = await gate('admin')
  if (!('user' in who)) return who
  try {
    await testContactPoint(s(fd, 'name'), {
      labels: { alertname: 'MONTRA test', instance: 'montra', severity: 'info' },
      annotations: { summary: `Test from MONTRA, sent by ${who.user.username}. If you can read this, ${s(fd, 'name')} works.` },
    })
    return { ok: 'Sent. Check that it arrived where you expect.' }
  } catch (e) {
    return { error: `It did not send: ${e instanceof Error ? e.message : String(e)}` }
  }
}

/* ================================================================== routing tree */

export async function saveRoutesAction(_: ActState, fd: FormData): Promise<ActState> {
  const who = await gate('admin')
  if (!('user' in who)) return who
  if (s(fd, 'confirm') !== 'ROUTES') return { error: 'Type ROUTES to confirm. The tree decides where every alert goes.' }
  let tree: Route
  try { tree = JSON.parse(String(fd.get('tree') ?? '')) as Route } catch { return { error: 'The tree could not be read.' } }
  const [b, timings] = await Promise.all([readBundle(), listMuteTimings()])
  const problems = routeProblems(tree, new Set(b.contactPoints.map((c) => c.name)), new Set(timings.map((t) => t.name)))
  if (problems.length) return { error: 'Fix these first.', problems }
  const r = await saveRoutes(tree, who.user.username, s(fd, 'baseHash'), s(fd, 'summary') || 'Routing tree edited.')
  refresh()
  return result(r, 'Routing tree saved.')
}

/* ================================================================== mute timings & templates */

function muteFrom(fd: FormData): MuteTiming {
  const starts = all(fd, 'start'), ends = all(fd, 'end'), days = all(fd, 'weekdays'), dom = all(fd, 'daysOfMonth'), months = all(fd, 'months'), years = all(fd, 'years'), loc = all(fd, 'location')
  return {
    name: s(fd, 'name'),
    version: s(fd, 'version') || undefined,
    time_intervals: starts.map((st, i) => {
      const ti: MuteTiming['time_intervals'][number] = {}
      if (st && ends[i]) ti.times = [{ start_time: st, end_time: ends[i] }]
      const split = (x?: string) => (x ?? '').split(',').map((v) => v.trim()).filter(Boolean)
      if (split(days[i]).length) ti.weekdays = split(days[i])
      if (split(dom[i]).length) ti.days_of_month = split(dom[i])
      if (split(months[i]).length) ti.months = split(months[i])
      if (split(years[i]).length) ti.years = split(years[i])
      if (loc[i]) ti.location = loc[i]
      return ti
    }),
  }
}

export async function saveMuteAction(_: ActState, fd: FormData): Promise<ActState> {
  const who = await gate('admin')
  if (!('user' in who)) return who
  const m = muteFrom(fd)
  const problems = muteProblems(m)
  if (problems.length) return { error: 'Fix these first.', problems }
  const r = await saveMuteTiming(m, who.user.username, s(fd, 'isNew') === '1')
  if (!r.ok) return { error: r.error }
  refresh()
  redirect(`/alerts/mute-timings?saved=${encodeURIComponent(m.name)}`)
}

export async function deleteMuteAction(_: ActState, fd: FormData): Promise<ActState> {
  const who = await gate('admin')
  if (!('user' in who)) return who
  const r = await deleteMuteTiming(s(fd, 'name'), who.user.username)
  refresh()
  return result(r, 'Deleted.')
}

export async function saveTemplateAction(_: ActState, fd: FormData): Promise<ActState> {
  const who = await gate('admin')
  if (!('user' in who)) return who
  const t = { name: s(fd, 'name'), template: String(fd.get('template') ?? ''), version: s(fd, 'version') || undefined }
  const problems = templateProblems(t)
  if (problems.length) return { error: 'Fix these first.', problems }
  const r = await saveTemplate(t, who.user.username, s(fd, 'isNew') === '1')
  if (!r.ok) return { error: r.error }
  refresh()
  redirect(`/alerts/templates?saved=${encodeURIComponent(t.name)}`)
}

export async function deleteTemplateAction(_: ActState, fd: FormData): Promise<ActState> {
  const who = await gate('admin')
  if (!('user' in who)) return who
  if (s(fd, 'confirm') !== s(fd, 'name')) return { error: 'Type the template’s exact name to delete it.' }
  const r = await deleteTemplate(s(fd, 'name'), who.user.username)
  if (!r.ok) return { error: r.error }
  refresh()
  redirect('/alerts/templates')
}

/* ================================================================== changes, drift, export, settings, lock */

/** Put back the "before" of a recorded change (rules, contact points, routes, mute timings, templates). */
export async function undoChangeAction(_: ActState, fd: FormData): Promise<ActState> {
  const who = await gate('admin')
  if (!('user' in who)) return who
  const c = getChange(s(fd, 'id'))
  if (!c || c.outcome !== 'applied') return { error: 'Only an applied change can be undone.' }
  const by = who.user.username
  if (c.kind === 'rule') {
    const uid = c.key.slice(5)
    const cur = await getRule(uid)
    if (c.action === 'create') {
      if (!cur) return { error: 'The rule is already gone.' }
      const r = await deleteRule(uid, by, undefined)
      refresh(); return result(r, 'Undone: the rule was deleted again.')
    }
    const before = c.before as ProvRule | null
    if (!before) return { error: 'Nothing recorded to put back.' }
    if (!cur) {
      const body = structuredClone(before); delete body.updated; delete body.provenance; delete body.id
      try { await aWrite('POST', '/api/v1/provisioning/alert-rules', body) } catch (e) { return { error: e instanceof Error ? e.message : String(e) } }
      refresh(); return { ok: 'Undone: the rule was re-created as it was.' }
    }
    const r = await putRule(cur, before, by, 'restore', `Undid change ${c.id}.`)
    refresh(); return result(r, 'Undone.')
  }
  if (c.kind === 'routes') {
    const r = await saveRoutes(c.before as Route, by, stable(await getRoutes()), `Undid change ${c.id}.`)
    refresh(); return result(r, 'Undone: the routing tree is back as it was.')
  }
  if (c.kind === 'mute' && c.before) {
    const m = c.before as MuteTiming
    const cur = (await listMuteTimings()).find((x) => x.name === m.name)
    const r = await saveMuteTiming({ ...m, version: cur?.version }, by, !cur)
    refresh(); return result(r, 'Undone.')
  }
  if (c.kind === 'template' && c.before) {
    const t = c.before as { name: string; template: string }
    const cur = (await listTemplates()).find((x) => x.name === t.name)
    const r = await saveTemplate({ ...t, version: cur?.version }, by, !cur)
    refresh(); return result(r, 'Undone.')
  }
  return { error: 'This kind of change cannot be undone from here. Its before-state is shown, to re-create by hand.' }
}

export async function adoptBaselineAction(_: ActState, fd: FormData): Promise<ActState> {
  const who = await gate('admin')
  if (!('user' in who)) return who
  if (s(fd, 'confirm') !== 'ADOPT') return { error: 'Type ADOPT to take Grafana’s current state as known.' }
  const n = await adoptBaseline()
  refresh()
  return { ok: `${n} resources recorded as known. Changes made outside MONTRA from now on will show here.` }
}

export async function exportNowAction(): Promise<ActState> {
  const who = await adminOrReason()
  if ('error' in who) return { error: who.error }
  const name = await writeExport()
  refresh()
  return { ok: `Exported as ${name}.` }
}

export async function alertingSettingsAction(_: ActState, fd: FormData): Promise<ActState> {
  const who = await adminOrReason()
  if ('error' in who) return { error: who.error }
  const publicUrl = s(fd, 'publicUrl')
  if (publicUrl) { try { const u = new URL(publicUrl); if (!/^https?:$/.test(u.protocol)) throw new Error() } catch { return { error: 'MONTRA’s address must be a full http(s) URL.' } } }
  saveSection('alerting', { publicUrl, announceTo: s(fd, 'announceTo') }, who.user.username)
  refresh()
  return { ok: 'Saved.' }
}

/**
 * Phase 5: make MONTRA the only place to edit alerting. Every resource is rewritten as
 * it is, but without X-Disable-Provenance, so Grafana marks it as provisioned and its
 * own UI shows it read-only. One-way.
 */
export async function lockAction(_: ActState, fd: FormData): Promise<ActState> {
  const who = await gate('admin')
  if (!('user' in who)) return who
  if (s(fd, 'confirm') !== 'LOCK') return { error: 'Type LOCK to confirm. This cannot be undone from MONTRA.' }
  const b = await readBundle()
  const failed: string[] = []
  const clean = <T extends object>(x: T) => { const y = structuredClone(x) as Record<string, unknown>; delete y.provenance; delete y.updated; delete y.id; return y }
  for (const t of b.templates) await aWrite('PUT', `/api/v1/provisioning/templates/${encodeURIComponent(t.name)}`, { template: t.template, version: t.version }, { forceProvenance: true }).catch((e) => failed.push(`template ${t.name}: ${e.message}`))
  for (const m of b.muteTimings) await aWrite('PUT', `/api/v1/provisioning/mute-timings/${encodeURIComponent(m.name)}`, clean(m), { forceProvenance: true }).catch((e) => failed.push(`mute timing ${m.name}: ${e.message}`))
  for (const c of b.contactPoints) await aWrite('PUT', `/api/v1/provisioning/contact-points/${c.uid}`, clean(c), { forceProvenance: true }).catch((e) => failed.push(`contact point ${c.name}: ${e.message}`))
  await aWrite('PUT', '/api/v1/provisioning/policies', clean(b.routes), { forceProvenance: true }).catch((e) => failed.push(`routing tree: ${e.message}`))
  // Rules go a whole group at a time: Grafana skips a single-rule write whose content is
  // unchanged, and the provisioned mark with it, while a group write always applies it.
  const groups = new Map<string, { folderUID: string; group: string }>()
  for (const r of b.rules) groups.set(`${r.folderUID}\u0000${r.ruleGroup}`, { folderUID: r.folderUID, group: r.ruleGroup })
  for (const g of groups.values()) {
    const path = `/api/v1/provisioning/folder/${encodeURIComponent(g.folderUID)}/rule-groups/${encodeURIComponent(g.group)}`
    try {
      await aWrite('PUT', path, await aRead<object>(path), { forceProvenance: true })
    } catch (e) {
      failed.push(`rule group ${g.group}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  // Check rather than trust a 200: everything must now carry the provisioned mark.
  const after = await readBundle()
  const problems = [...failed, ...unlocked(after).map((x) => `${x}: still editable in Grafana`)]
  if (!problems.length) saveSection('alerting', { lockGrafanaUI: '1' }, who.user.username)
  await adoptBaseline()
  refresh()
  return problems.length
    ? { error: `${problems.length} resource(s) are not locked, so the lock is not switched on. The rest are now locked and stay that way (Grafana cannot unmark them); fix these and lock again to finish.`, problems }
    : { ok: `Locked: ${many(after.rules.length, 'rule')}, ${many(after.contactPoints.length, 'contact point')}, the routing tree, ${many(after.muteTimings.length, 'mute timing')} and ${many(after.templates.length, 'template')}. Grafana’s UI now shows them read-only.` }
}
