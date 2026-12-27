'use server'

import { refresh } from 'next/cache'
import { rateLimited } from '@/lib/alerting/changes'
import { forgetFields, forgetSection, getConfig, saveSection, type Section } from '@/lib/config'
import { adminOrReason } from '@/lib/auth/dal'
import { SESSION_FIELDS, signIn, testSession, type SessionInfo } from '@/lib/kuma/write'
import { appendLine } from '@/lib/store'
import { readCloud, cloudPowers } from '@/lib/security/digitalocean'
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
  /** Uptime Kuma only: it also wants the code from an authenticator app. */
  needCode?: boolean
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

/**
 * What a token can do, from Grafana's own permission list. The dashboards need Viewer;
 * alert editing needs Editor; nothing in MONTRA needs Admin. A token that can do more
 * than its job is flagged, because a leaked one can do all of it.
 */
async function tokenPowers(base: string, token: string, label: string, want: 'read' | 'alerts'): Promise<Check> {
  const res = await timed(`${base}/api/access-control/user/permissions`, { headers: { Authorization: `Bearer ${token}` } })
  if (!res || !res.ok) return { label, lamp: 'warn', text: 'Grafana did not say what this token may do.' }
  const p = (await res.json().catch(() => ({}))) as Record<string, unknown>
  const has = (k: string) => k in p
  const admin = has('datasources:delete') || has('serviceaccounts:create') || has('org.users:write')
  const writesAlerts = has('alert.rules:write') || has('alert.provisioning:write')
  if (want === 'read') {
    if (admin) return { label, lamp: 'alarm', text: 'This token is an org Admin: it can delete data sources, create service accounts and rewrite every alert. MONTRA only reads with it; use a Viewer token.' }
    if (writesAlerts) return { label, lamp: 'warn', text: 'This token can change alerts. The dashboards only need Viewer.' }
    return { label, lamp: 'live', text: 'Read-only, as it should be.' }
  }
  if (!writesAlerts) return { label, lamp: 'alarm', text: 'This token cannot change alerts. It needs the Editor role.' }
  if (admin) return { label, lamp: 'warn', text: 'This token is an org Admin. Editor is enough for every alert change MONTRA makes.' }
  return { label, lamp: 'live', text: 'Can change alerts, and nothing beyond what Editor allows.' }
}

async function testGrafana(url: string, token: string, metricsUid: string, logsUid: string, alertsToken = '') {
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
  checks.push(await tokenPowers(base, token, 'Token’s powers', 'read'))
  if (alertsToken) checks.push(await tokenPowers(base, alertsToken, 'Alert-editing token', 'alerts'))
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
  // A browser can drop a saved password into these fields; never store that as a token.
  for (const [k, what] of [['token', 'service account token'], ['alertsToken', 'alert-editing token']] as const) {
    const v = s(fd, k)
    if (v && !/^glsa_[A-Za-z0-9_]{20,}$|^eyJ[A-Za-z0-9_-]{20,}/.test(v)) return { error: `That is not a Grafana ${what}: they start with glsa_. Check the field holds only the token (a browser may have filled in a saved password).` }
  }
  const saved = (await getConfig()).grafana
  const token = s(fd, 'token') || saved.token.value
  const alertsToken = s(fd, 'alertsToken') || saved.alertsToken.value
  let metricsUid = s(fd, 'metricsDatasourceUid')
  const logsUid = s(fd, 'logsDatasourceUid')

  let first = await testGrafana(url, token, metricsUid, logsUid, alertsToken)
  // Saving with no metrics datasource chosen and exactly one on offer: take it.
  if (intent === 'save' && !metricsUid) {
    const metrics = first.datasources?.filter((d) => METRICS_TYPES.has(d.type)) ?? []
    if (metrics.length === 1) {
      metricsUid = metrics[0].uid
      first = await testGrafana(url, token, metricsUid, logsUid, alertsToken)
    }
  }
  if (intent !== 'save') return done(first.checks, { datasources: first.datasources })

  saveSection('grafana', { url, token: s(fd, 'token'), alertsToken: s(fd, 'alertsToken'), metricsDatasourceUid: metricsUid, logsDatasourceUid: logsUid }, auth.user.username)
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
  if (intent === 'forget') {
    // The sign-in is saved beside the address, so it goes with it.
    const signedIn = Boolean((await getConfig()).uptimeKuma.session.value)
    const gone = forget('uptimeKuma', auth.user.username)
    if (!signedIn) return gone
    kumaLog('signout', auth.user.username)
    return { ok: `${gone.ok} The sign-in for adding monitors is gone too.` }
  }

  const url = s(fd, 'url')
  const publicUrl = s(fd, 'publicUrl')
  const problem = urlProblem(url, 'Uptime Kuma') ?? (publicUrl ? urlProblem(publicUrl, 'Uptime Kuma') : null)
  if (problem) return { error: problem }
  if (s(fd, 'apiKey') && !/^uk\d+_\S{10,}$/.test(s(fd, 'apiKey'))) return { error: 'That is not an Uptime Kuma API key: they start with uk1_ (or uk2_, …). Check the field holds only the key (a browser may have filled in a saved password).' }
  const saved = (await getConfig()).uptimeKuma
  const key = s(fd, 'apiKey') || saved.apiKey.value
  const checks = await testKuma(url, key)
  if (intent !== 'save') return done(checks)
  // A sign-in belongs to the Uptime Kuma it was made at. Never offer it to another address.
  const moved = saved.session.value && url.replace(/\/+$/, '') !== saved.url.value.replace(/\/+$/, '')
  if (moved) { forgetFields('uptimeKuma', SESSION_FIELDS, auth.user.username); kumaLog('signout', auth.user.username) }
  saveSection('uptimeKuma', { url, publicUrl, apiKey: s(fd, 'apiKey') }, auth.user.username)
  refresh()
  return done(checks, {}, moved ? 'Saved, and signed out of the old address' : 'Saved')
}

const kumaLog = (event: string, user: string) => appendLine('audit.log', JSON.stringify({ t: new Date().toISOString(), event: `kuma.${event}`, user }))

function sessionWords(what: string, r: SessionInfo): string {
  const to = r.notify.length ? `New monitors will alert through ${r.notify.join(' and ')}.` : 'It has no default notification, so new monitors would tell nobody until one is set there.'
  return `${what} Uptime Kuma has ${r.monitors} monitor${r.monitors === 1 ? '' : 's'}. ${to}`
}

/**
 * Sign MONTRA in to Uptime Kuma so it can add monitors, check that sign-in, or
 * forget it. The password is passed on once and never stored or logged.
 */
export async function kumaSignInAction(_: ConnState, fd: FormData): Promise<ConnState> {
  const auth = await adminOrReason()
  if ('error' in auth) return { error: auth.error }
  const by = auth.user.username
  const intent = s(fd, 'intent')

  if (intent === 'forget') {
    forgetFields('uptimeKuma', SESSION_FIELDS, by)
    kumaLog('signout', by)
    refresh()
    return { ok: 'Signed out. MONTRA can only read Uptime Kuma again.' }
  }
  if (intent === 'test') {
    const r = await testSession(by)
    if (!('error' in r)) return { ok: sessionWords('Still signed in.', r) }
    if (r.signedOut) refresh()
    return { error: r.error }
  }

  if (rateLimited(by)) return { error: 'Too many changes in a minute. Wait a moment.' }
  const username = s(fd, 'username')
  const password = String(fd.get('password') ?? '') // not trimmed: a space can be part of it
  if (!username || !password) return { error: 'Enter the username and password you use for Uptime Kuma.' }
  const { url } = (await getConfig()).uptimeKuma
  const r = await signIn(url.value, { username, password, code: s(fd, 'code').replace(/\s/g, '') })
  if ('needCode' in r) return { needCode: true, error: r.error ?? 'Uptime Kuma also wants the 6-digit code from your authenticator app. Enter it and sign in again.' }
  if ('error' in r) { kumaLog('signin.failed', by); return { error: r.error } }
  saveSection('uptimeKuma', { session: r.token, sessionUser: username, sessionSince: new Date().toISOString(), sessionBy: by }, by)
  kumaLog('signin', by)
  refresh()
  return { ok: sessionWords('Signed in.', r) }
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

/* ----------------------------------------------------------- DigitalOcean */

export async function digitaloceanAction(_: ConnState, fd: FormData): Promise<ConnState> {
  const auth = await adminOrReason()
  if ('error' in auth) return { error: auth.error }
  const intent = s(fd, 'intent')
  if (intent === 'forget') return forget('digitalocean', auth.user.username)
  const typed = s(fd, 'token')
  if (typed && !/^dop_v1_[a-f0-9]{64}$/.test(typed)) return { error: 'That is not a DigitalOcean personal access token: they start with dop_v1_. Check the field holds only the token.' }
  const token = typed || (await getConfig()).digitalocean.token.value
  if (!token) return { error: 'Paste a token first.' }
  const checks: Check[] = []
  try {
    const { droplets: d } = await readCloud(token)
    const bare = d.filter((x) => !x.firewalls.length).length
    checks.push({ label: 'Droplets', lamp: 'live', text: `Found ${d.length}.` }, { label: 'Firewalls', lamp: bare ? 'warn' : 'live', text: bare ? `${bare} of ${d.length} droplets have no firewall. See Security, Cloud firewalls.` : 'Every droplet has one.' })
  } catch (e) {
    return done([{ label: 'Read DigitalOcean', lamp: 'alarm', text: e instanceof Error ? e.message : 'DigitalOcean could not be read.' }])
  }
  // A token able to change servers has no place on a site anyone can reach, so it is refused, not just flagged.
  const powers = await cloudPowers(token)
  if (powers.readOnly === false) return done([...checks, { label: 'Powers', lamp: 'alarm', text: `This token can change things (${powers.beyond.slice(0, 3).join(', ')}${powers.beyond.length > 3 ? ` and ${powers.beyond.length - 3} more` : ''}). It was not saved. Make a read-only one as shown below, and delete this one.` }])
  if (powers.readOnly === null) return done([...checks, { label: 'Powers', lamp: 'alarm', text: 'DigitalOcean did not say what this token may do, so it was not saved. Try again in a minute.' }])
  checks.push({ label: 'Powers', lamp: 'live', text: `Can only read.${powers.endsAt ? ` Stops working on ${new Date(powers.endsAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })}.` : ''}` })
  if (intent !== 'save') return done(checks)
  if (typed) saveSection('digitalocean', { token: typed }, auth.user.username)
  refresh()
  return done(checks, {}, 'Saved')
}
