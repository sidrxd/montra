'use server'

import { refresh } from 'next/cache'
import { forgetSection, getConfig, saveSection, type Section } from '@/lib/config'
import { adminOrReason } from '@/lib/auth/dal'
import { tshWith, SourceError } from '@/lib/teleport'

/**
 * Connect, test and forget the three sources. Admins only, checked in every
 * action. A test uses what is on the form, so a mistake shows up as a red lamp
 * before it is saved; a blank secret field means "the one already saved".
 *
 * Responses describe what happened in a sentence. They never echo a token, a
 * key or a response body from the other service.
 */

export interface Check { label: string; lamp: 'live' | 'warn' | 'alarm'; text: string }

export interface ConnState {
  ok?: string
  error?: string
  checks?: Check[]
  /** Grafana only: datasources it reported, to help pick the UIDs. */
  datasources?: { name: string; uid: string; type: string }[]
}

const s = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim()

function urlProblem(raw: string, what: string): string | null {
  if (!raw) return `Enter the ${what} address.`
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return `That is not a full address. Include http:// or https://, for example https://grafana.example.com.`
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'Use an http:// or https:// address.'
  if (u.username || u.password) return 'Leave the sign-in out of the address. Put the token in its own field.'
  return null
}

async function timed(url: string, init?: RequestInit): Promise<Response | null> {
  try {
    return await fetch(url, { ...init, cache: 'no-store', signal: AbortSignal.timeout(8_000) })
  } catch {
    return null
  }
}

function done(checks: Check[], extra: Partial<ConnState> = {}, savedNote?: string): ConnState {
  const failed = checks.some((c) => c.lamp === 'alarm')
  return {
    ...extra,
    checks,
    ...(failed
      ? { error: savedNote ? `${savedNote}, but the test failed. See the lamps below.` : 'The test failed. See the lamps below.' }
      : { ok: savedNote ? `${savedNote}, and the test passed.` : 'The test passed.' }),
  }
}

/* ---------------------------------------------------------------- Grafana */

const METRICS_TYPES = new Set(['prometheus', 'victoriametrics-metrics-datasource'])
const LOGS_TYPES = new Set(['victoriametrics-logs-datasource', 'loki'])

async function testGrafana(url: string, token: string, metricsUid: string, logsUid: string) {
  const base = url.replace(/\/$/, '')
  const checks: Check[] = []
  let datasources: ConnState['datasources'] = []

  const health = await timed(`${base}/api/health`)
  if (!health) {
    checks.push({ label: 'Reach Grafana', lamp: 'alarm', text: `Nothing answered at ${base}. Check the address, and the tunnel if you use one.` })
    return { checks, datasources }
  }
  const version = health.ok ? ((await health.json().catch(() => ({}))) as { version?: string }).version : undefined
  checks.push({ label: 'Reach Grafana', lamp: health.ok ? 'live' : 'warn', text: health.ok ? `Grafana ${version ?? ''} answered.`.replace('  ', ' ') : `Grafana answered with ${health.status}.` })

  if (!token) {
    checks.push({ label: 'Token', lamp: 'alarm', text: 'No token is saved or entered.' })
    return { checks, datasources }
  }
  const boot = await timed(`${base}/api/frontend/settings`, { headers: { Authorization: `Bearer ${token}` } })
  if (!boot || boot.status === 401 || boot.status === 403) {
    checks.push({ label: 'Token', lamp: 'alarm', text: 'Grafana rejected the token. It may be revoked, expired or mistyped.' })
    return { checks, datasources }
  }
  checks.push({ label: 'Token', lamp: 'live', text: 'Grafana accepted the token.' })

  const body = (await boot.json().catch(() => ({}))) as { datasources?: Record<string, { uid?: string; type?: string; name?: string }> }
  datasources = Object.values(body.datasources ?? {})
    .filter((d) => d.uid && d.type && (METRICS_TYPES.has(d.type) || LOGS_TYPES.has(d.type)))
    .map((d) => ({ name: d.name ?? d.uid!, uid: d.uid!, type: d.type! }))

  if (!metricsUid) {
    checks.push({ label: 'Metrics datasource', lamp: 'warn', text: 'None chosen, so URLs, containers and host readings stay empty. Pick one from the list below.' })
  } else {
    const q = await timed(`${base}/api/datasources/proxy/uid/${encodeURIComponent(metricsUid)}/api/v1/query?query=vector(1)`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    const okq = q?.ok && ((await q.json().catch(() => ({}))) as { status?: string }).status === 'success'
    checks.push(okq
      ? { label: 'Metrics datasource', lamp: 'live', text: 'Answered a test query.' }
      : { label: 'Metrics datasource', lamp: 'alarm', text: `No answer to a test query through ${metricsUid}${q ? ` (${q.status})` : ''}. Check the UID.` })
  }
  if (logsUid) {
    const known = datasources.some((d) => d.uid === logsUid)
    checks.push({ label: 'Logs datasource', lamp: known ? 'live' : 'warn', text: known ? 'Found in Grafana.' : `Grafana did not list ${logsUid}. Check the UID.` })
  }
  return { checks, datasources }
}

export async function grafanaAction(_: ConnState, fd: FormData): Promise<ConnState> {
  const auth = await adminOrReason()
  if ('error' in auth) return { error: auth.error }
  const intent = s(fd, 'intent')
  if (intent === 'forget') return forget('grafana', auth.user.username)

  const url = s(fd, 'url')
  const problem = urlProblem(url, 'Grafana')
  if (problem) return { error: problem }
  const saved = (await getConfig()).grafana
  const token = s(fd, 'token') || saved.token.value
  let metricsUid = s(fd, 'metricsDatasourceUid')
  const logsUid = s(fd, 'logsDatasourceUid')

  let first = await testGrafana(url, token, metricsUid, logsUid)
  // Saving with no metrics datasource chosen and exactly one on offer: take it.
  if (intent === 'save' && !metricsUid) {
    const metrics = first.datasources?.filter((d) => METRICS_TYPES.has(d.type)) ?? []
    if (metrics.length === 1) {
      metricsUid = metrics[0].uid
      first = await testGrafana(url, token, metricsUid, logsUid)
    }
  }
  if (intent !== 'save') return done(first.checks, { datasources: first.datasources })

  saveSection('grafana', { url, token: s(fd, 'token'), metricsDatasourceUid: metricsUid, logsDatasourceUid: logsUid }, auth.user.username)
  refresh()
  return done(first.checks, { datasources: first.datasources }, 'Saved')
}

/* ------------------------------------------------------------ Uptime Kuma */

async function testKuma(url: string, key: string): Promise<Check[]> {
  const base = url.replace(/\/$/, '')
  if (!key) return [{ label: 'API key', lamp: 'alarm', text: 'No API key is saved or entered.' }]
  const res = await timed(`${base}/metrics`, { headers: { Authorization: `Basic ${Buffer.from(`:${key}`).toString('base64')}` } })
  if (!res) return [{ label: 'Reach Uptime Kuma', lamp: 'alarm', text: `Nothing answered at ${base}. Check the address, and the tunnel if you use one.` }]
  const reach: Check = { label: 'Reach Uptime Kuma', lamp: 'live', text: 'Uptime Kuma answered.' }
  if (res.status === 401 || res.status === 403) return [reach, { label: 'API key', lamp: 'alarm', text: 'Uptime Kuma rejected the key. It may have been deleted or expired.' }]
  if (!res.ok) return [reach, { label: 'API key', lamp: 'alarm', text: `Uptime Kuma answered ${res.status} for /metrics.` }]
  const text = await res.text()
  const status = [...text.matchAll(/^monitor_status\{[^}]*\}\s+(\d)/gm)].map((m) => m[1])
  const down = status.filter((x) => x === '0').length
  return [
    reach,
    { label: 'API key', lamp: 'live', text: 'Accepted.' },
    status.length
      ? { label: 'Monitors', lamp: down ? 'warn' : 'live', text: `${status.length} monitors, ${status.length - down} up and ${down} down.` }
      : { label: 'Monitors', lamp: 'warn', text: 'The key works but Uptime Kuma reported no monitors.' },
  ]
}

export async function kumaAction(_: ConnState, fd: FormData): Promise<ConnState> {
  const auth = await adminOrReason()
  if ('error' in auth) return { error: auth.error }
  const intent = s(fd, 'intent')
  if (intent === 'forget') return forget('uptimeKuma', auth.user.username)

  const url = s(fd, 'url')
  const problem = urlProblem(url, 'Uptime Kuma')
  if (problem) return { error: problem }
  const key = s(fd, 'apiKey') || (await getConfig()).uptimeKuma.apiKey.value
  const checks = await testKuma(url, key)
  if (intent !== 'save') return done(checks)
  saveSection('uptimeKuma', { url, apiKey: s(fd, 'apiKey') }, auth.user.username)
  refresh()
  return done(checks, {}, 'Saved')
}

/* --------------------------------------------------------------- Teleport */

export async function teleportAction(_: ConnState, fd: FormData): Promise<ConnState> {
  const auth = await adminOrReason()
  if ('error' in auth) return { error: auth.error }
  const intent = s(fd, 'intent')
  if (intent === 'forget') return forget('teleport', auth.user.username)

  const identityFile = s(fd, 'identityFile')
  const proxy = s(fd, 'proxy')
  if (identityFile && !/^(\/|[A-Za-z]:[\\/])/.test(identityFile)) {
    return { error: 'Give the identity file as a full path, for example /opt/machine-id/identity.' }
  }
  if (identityFile && !/^[A-Za-z0-9.-]+(:\d+)?$/.test(proxy)) {
    return { error: 'With an identity file, also give the Teleport proxy as host:port, for example teleport.example.com:443.' }
  }

  const checks: Check[] = []
  try {
    const out = await tshWith({ tshPath: (await getConfig()).teleport.tshPath.value, identityFile, proxy }, ['ls', '--format=json'])
    const n = (JSON.parse(out) as unknown[]).length
    checks.push({ label: 'Teleport inventory', lamp: n ? 'live' : 'warn', text: n ? `tsh listed ${n} servers.` : 'tsh answered but listed no servers. Check the identity’s role.' })
  } catch (e) {
    checks.push({ label: 'Teleport inventory', lamp: 'alarm', text: e instanceof SourceError ? e.message : 'tsh returned something that is not a server list.' })
  }
  if (intent !== 'save') return done(checks)
  saveSection('teleport', { identityFile, proxy }, auth.user.username)
  refresh()
  return done(checks, {}, 'Saved')
}

/* ----------------------------------------------------------------- shared */

function forget(section: Section, by: string): ConnState {
  forgetSection(section, by)
  refresh()
  return { ok: 'Saved settings removed. MONTRA now uses the server’s environment for this, if it sets anything.' }
}
