'use server'

import { randomBytes } from 'node:crypto'
import { redirect } from 'next/navigation'
import { refresh } from 'next/cache'
import { adminOrReason, operatorOrReason } from '@/lib/auth/dal'
import { rateLimited } from '@/lib/alerting/changes'
import { listContactPoints, testContactPoint } from '@/lib/alerting/notify'
import { floorFor, templateFor } from '@/lib/checks/catalog'
import { execute } from '@/lib/checks/run'
import { runNow, isRunning } from '@/lib/checks/scheduler'
import { intervalMinutes, scheduleFrom, scheduleProblems, describeSchedule } from '@/lib/checks/schedule'
import {
  audit, getCheck, listChecks, newCheckId, openSecrets, removeCheck, removeResults, saveCheck, saveSettings, sealSecrets, type CheckDef,
} from '@/lib/checks/store'
import { encrypt } from '@/lib/store'
import { PRODUCTS, type Outcome, type Schedule } from '@/lib/checks/types'
import type { Template } from '@/lib/checks/template'

export interface ChecksActState {
  ok?: string
  error?: string
  problems?: string[]
  outcome?: Outcome
  /** A metrics token, shown once. */
  token?: string
}

const s = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim()

async function gate(level: 'admin' | 'operator') {
  const who = level === 'admin' ? await adminOrReason() : await operatorOrReason()
  if ('error' in who) return { error: who.error } as const
  if (rateLimited(who.user.username)) return { error: 'Too many changes in a minute. Wait a moment.' } as const
  return who
}

interface Parsed { tpl: Template; name: string; products: string[]; values: Record<string, string>; typedSecrets: Record<string, string>; schedule: Schedule; enabled: boolean; notify: boolean; costAccepted: boolean }

/** Read and check the add/edit form. `existing` supplies stored secrets left blank on an edit. */
function parseForm(fd: FormData, existing: CheckDef | undefined): { p?: Parsed; problems: string[] } {
  const problems: string[] = []
  const tpl = templateFor(existing?.template ?? s(fd, 'template'))
  if (!tpl) return { problems: ['Choose a kind of check from the catalog.'] }
  const name = s(fd, 'name')
  if (!name) problems.push('Give the check a name.')
  else if (name.length > 80) problems.push('Keep the name under 80 characters.')
  else if (listChecks().some((c) => c.name.toLowerCase() === name.toLowerCase() && c.id !== existing?.id)) problems.push(`There is already a check called ${name}.`)
  const products = fd.getAll('products').map(String).filter((x) => (PRODUCTS as readonly string[]).includes(x))
  const values: Record<string, string> = {}
  const typedSecrets: Record<string, string> = {}
  for (const f of tpl.fields) {
    const raw = String(fd.get(`set_${f.key}`) ?? '')
    const v = f.multiline ? raw.trim() : raw.trim()
    if (f.secret) {
      if (v) typedSecrets[f.key] = v
      else if (f.required && !existing?.secrets[f.key]) problems.push(`${f.label} is required.`)
    } else {
      if (v) values[f.key] = v
      else if (f.required) problems.push(`${f.label} is required.`)
    }
    if (v && f.pattern && !f.pattern.re.test(v)) problems.push(`${f.label}: ${f.pattern.says}`)
    if (v && f.options && !f.options.includes(v)) problems.push(`${f.label}: choose one of ${f.options.join(', ')}.`)
  }
  const schedule = scheduleFrom(s(fd, 'schedKind'), s(fd, 'schedMinutes'), s(fd, 'schedAt'), s(fd, 'schedDay'))
  if (!schedule) problems.push('Choose a schedule.')
  else problems.push(...scheduleProblems(schedule))
  const costAccepted = fd.get('costAccepted') === '1'
  if (schedule && !scheduleProblems(schedule).length) {
    const every = intervalMinutes(schedule)
    const floor = floorFor(tpl)
    const metered = tpl.tier === 'metered'
    if (every < floor && !(metered && costAccepted && every >= 5 && !tpl.floorMinutes)) {
      problems.push(metered && !tpl.floorMinutes
        ? `This check costs money each run. Running it more often than every ${floor} minutes needs "I accept the cost" ticked.`
        : `This kind of check may run at most every ${floor} minutes (${tpl.tier === 'canary' ? 'it sends or writes something each run' : 'the provider limits it'}).`)
    }
  }
  if (problems.length || !schedule) return { problems }
  return { p: { tpl, name, products, values, typedSecrets, schedule, enabled: fd.getAll('enabled').includes('1'), notify: fd.get('notify') === '1', costAccepted }, problems }
}

/** Add or edit a check; with intent=test, run it once with what was typed and store nothing. */
export async function saveCheckAction(_: ChecksActState, fd: FormData): Promise<ChecksActState> {
  const who = await gate('admin')
  if (!('user' in who)) return { error: who.error }
  const id = s(fd, 'id')
  const existing = id ? getCheck(id) : undefined
  if (id && !existing) return { error: 'This check no longer exists.' }
  const { p, problems } = parseForm(fd, existing)
  if (!p) return { error: 'Fix these first.', problems }

  if (s(fd, 'intent') === 'test') {
    const stored = existing ? openSecrets(existing) : {}
    const plain = { ...p.values, ...stored, ...p.typedSecrets }
    const outcome = await execute(p.tpl, plain, [...Object.values(stored), ...Object.values(p.typedSecrets)])
    return { outcome, ok: outcome.status === 'fail' ? undefined : 'The test passed. Nothing was saved yet.', error: outcome.status === 'fail' ? 'The test failed. Nothing was saved.' : undefined }
  }

  const now = new Date().toISOString()
  const by = who.user.username
  const def: CheckDef = {
    id: existing?.id ?? newCheckId(),
    template: p.tpl.id,
    name: p.name,
    products: p.products,
    values: p.values,
    secrets: sealSecrets(p.typedSecrets, existing?.secrets),
    schedule: p.schedule,
    enabled: p.enabled,
    notify: p.notify,
    costAccepted: p.costAccepted,
    createdAt: existing?.createdAt ?? now,
    createdBy: existing?.createdBy ?? by,
    updatedAt: now,
    updatedBy: by,
  }
  saveCheck(def)
  const changedKeys = Object.keys(p.typedSecrets)
  audit(existing ? 'edit' : 'add', by, def, `${p.tpl.id}; ${describeSchedule(p.schedule)}${changedKeys.length ? `; secrets set: ${changedKeys.join(', ')}` : ''}`)
  // A first result straight away, so the page is not empty; not awaited.
  if (def.enabled) void runNow(def.id).catch(() => {})
  redirect(`/third-parties/${def.id}?saved=${existing ? 'edit' : 'add'}`)
}

export async function deleteCheckAction(_: ChecksActState, fd: FormData): Promise<ChecksActState> {
  const who = await gate('admin')
  if (!('user' in who)) return { error: who.error }
  const c = getCheck(s(fd, 'id'))
  if (!c) return { error: 'This check no longer exists.' }
  if (s(fd, 'confirm') !== c.name) return { error: `Type the check's exact name, ${c.name}, to delete it.` }
  removeCheck(c.id)
  removeResults(c.id)
  audit('delete', who.user.username, c)
  redirect(`/third-parties?deleted=${encodeURIComponent(c.name)}`)
}

export async function runNowAction(_: ChecksActState, fd: FormData): Promise<ChecksActState> {
  const who = await gate('operator')
  if (!('user' in who)) return { error: who.error }
  const c = getCheck(s(fd, 'id'))
  if (!c) return { error: 'This check no longer exists.' }
  if (isRunning(c.id)) return { error: 'It is running already; its result will appear in a moment.' }
  audit('run', who.user.username, c)
  const outcome = await runNow(c.id)
  refresh()
  if (!outcome) return { error: 'It is running already.' }
  return outcome.status === 'fail'
    ? { outcome, error: 'It failed. A second run in 20 s confirms it before anyone is told.' }
    : { outcome, ok: outcome.status === 'warn' ? 'It ran, with a warning.' : 'It passed.' }
}

export async function pauseCheckAction(_: ChecksActState, fd: FormData): Promise<ChecksActState> {
  const who = await gate('operator')
  if (!('user' in who)) return { error: who.error }
  const c = getCheck(s(fd, 'id'))
  if (!c) return { error: 'This check no longer exists.' }
  const enabled = s(fd, 'to') === 'resume'
  saveCheck({ ...c, enabled, updatedAt: new Date().toISOString(), updatedBy: who.user.username })
  audit(enabled ? 'resume' : 'pause', who.user.username, c)
  refresh()
  return { ok: enabled ? 'Resumed: it runs on its schedule again.' : 'Paused: it will not run, and does not appear in the daily summary.' }
}

export async function checksSettingsAction(_: ChecksActState, fd: FormData): Promise<ChecksActState> {
  const who = await gate('admin')
  if (!('user' in who)) return { error: who.error }
  const notifyTo = s(fd, 'notifyTo')
  if (notifyTo) {
    const names = (await listContactPoints().catch(() => [])).map((c) => c.name)
    if (!names.includes(notifyTo)) return { error: `There is no contact point called ${notifyTo} in Grafana.` }
  }
  const summaryAt = s(fd, 'summaryAt')
  if (summaryAt && !/^([01]\d|2[0-3]):[0-5]\d$/.test(summaryAt)) return { error: 'The summary time must be HH:MM, 24-hour, or blank for none.' }
  saveSettings({ notifyTo, summaryAt })
  appendSettingsAudit(who.user.username, `notify ${notifyTo || 'none'}; summary ${summaryAt || 'none'}`)
  refresh()
  return { ok: 'Saved.' }
}

function appendSettingsAudit(user: string, detail: string) {
  audit('settings', user, { id: '-', name: 'third-party settings' }, detail)
}

/** A new metrics token, shown once; the old one stops working. */
export async function metricsTokenAction(): Promise<ChecksActState> {
  const who = await gate('admin')
  if (!('user' in who)) return { error: who.error }
  const token = `mtk_${randomBytes(24).toString('base64url')}`
  saveSettings({ metricsToken: encrypt(token) })
  appendSettingsAudit(who.user.username, 'new metrics token')
  return { ok: 'A new token is below. It is shown this once; the previous token no longer works.', token }
}

export async function testMessageAction(): Promise<ChecksActState> {
  const who = await gate('admin')
  if (!('user' in who)) return { error: who.error }
  const { checksSettings } = await import('@/lib/checks/store')
  const to = checksSettings().notifyTo
  if (!to) return { error: 'Choose a contact point first, and save.' }
  try {
    await testContactPoint(to, { labels: { alertname: 'Third-party checks', severity: 'info', source: 'montra' }, annotations: { summary: 'Test from MONTRA third-party checks', description: `Sent by ${who.user.username}. Failure and recovery messages will look like this.` } })
    return { ok: `Sent to ${to}. Check that it arrived.` }
  } catch (e) {
    return { error: `Grafana could not send it: ${e instanceof Error ? e.message : String(e)}` }
  }
}
