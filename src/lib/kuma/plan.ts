/**
 * What to add to Uptime Kuma and how, decided without touching the network.
 * Pure, for `node --test`; the page imports the types and `parseTarget` too.
 */

/** What someone wants checked, as typed or picked from the list. */
export type Target =
  | {
      kind: 'web'
      url: string
      /** The name, with its port when it is not the usual one. */
      host: string
      /** No http:// or https:// was given: find out which one answers. */
      open: boolean
      /** Only a name was given, so any monitor on that name already covers it. */
      bare: boolean
    }
  | { kind: 'port'; host: string; port: number }

export const EVERY = [
  { value: 60, label: 'Every minute' },
  { value: 300, label: 'Every 5 minutes' },
] as const

/** How many addresses one request may carry: each is looked at, then added. */
export const BATCH = 10

export type AddMode = 'test' | 'add' | 'anyway'

export interface AddItem { address: string; name?: string }

export interface AddResult {
  address: string
  name: string
  /**
   * added    in Uptime Kuma now
   * answers  a test: it would be added
   * failing  not added, because it would raise an alert straight away
   * exists   already there
   * refused  not an address, not one to check, or Uptime Kuma said no
   */
  state: 'added' | 'answers' | 'failing' | 'exists' | 'refused'
  /** What MONTRA saw when it looked, or why nothing was done. A whole sentence. */
  text: string
  /** Uptime Kuma's own first check of a monitor just added. */
  first?: { lamp: 'live' | 'warn' | 'alarm'; text: string }
}

export interface AddState {
  results?: AddResult[]
  error?: string
  /** Uptime Kuma no longer accepts the saved sign-in. */
  signedOut?: boolean
  /** Added, but Uptime Kuma has no default notification, so nobody will be told. */
  silent?: boolean
}

const LABEL = '[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?'
const NAME = new RegExp(`^(?=.{1,253}$)${LABEL}(?:\\.${LABEL})+$`)
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/

function hostProblem(host: string): string | null {
  if (host === 'localhost' || host.endsWith('.localhost') || /^127\./.test(host) || host === '0.0.0.0') {
    return 'Uptime Kuma runs on its own server, where that address means Uptime Kuma itself. Use the public name or address.'
  }
  if (IPV4.test(host)) return host.split('.').every((n) => Number(n) <= 255) ? null : 'That is not a valid IP address.'
  if (/^[\d.]+$/.test(host)) return 'That is not a valid IP address.'
  return NAME.test(host) ? null : 'That is not a full address. Use a name such as api.example.com, or an IP address.'
}

/** What someone typed, as something Uptime Kuma can check. */
export function parseTarget(raw: string): { target: Target } | { problem: string } {
  const v = raw.trim()
  if (!v) return { problem: 'Enter an address.' }
  if (/\s/.test(v)) return { problem: 'An address has no spaces in it. Add one at a time.' }

  // host:port, or tcp://host:port. With no http:// in front, a port means "does it open?".
  const port = v.match(/^(?:tcp:\/\/)?([^/:@?#]+):(\d+)\/?$/i)
  if (port) {
    const host = port[1].toLowerCase()
    const n = Number(port[2])
    const problem = hostProblem(host)
    if (problem) return { problem }
    if (n < 1 || n > 65_535) return { problem: 'Ports run from 1 to 65535.' }
    return { target: { kind: 'port', host, port: n } }
  }
  if (/^tcp:/i.test(v)) return { problem: 'A port check needs a port, for example 203.0.113.7:7114.' }

  const scheme = v.match(/^([a-z][a-z0-9+.-]*):\/\//i)?.[1].toLowerCase()
  if (scheme && scheme !== 'http' && scheme !== 'https') return { problem: 'Use http://, https:// or host:port.' }
  let u: URL
  try {
    u = new URL(scheme ? v : `https://${v}`)
  } catch {
    return { problem: 'That is not a full address. Use a name such as api.example.com, or host:port for a port.' }
  }
  if (u.username || u.password) return { problem: 'Leave the sign-in out of the address.' }
  // The URL parser reads "1.2.3" as 1.2.0.3 and "128" as 0.0.0.128: a different machine, silently.
  if (IPV4.test(u.hostname) && !v.includes(u.hostname)) return { problem: 'That is not a valid IP address.' }
  const problem = hostProblem(u.hostname)
  if (problem) return { problem }
  const rest = `${u.pathname === '/' ? '' : u.pathname}${u.search}`
  return { target: { kind: 'web', url: `${u.protocol}//${u.host}${rest}`, host: u.host, open: !scheme, bare: !scheme && !rest } }
}

/** A name worth offering: public DNS, so not localhost, a bare address, a wildcard or a stray word. */
export function checkableName(name: string): boolean {
  const n = name.toLowerCase()
  return NAME.test(n) && /\.[a-z][a-z0-9-]*[a-z0-9]$/.test(n) && !/\.(localhost|local|internal|lan)$/.test(n)
}

export interface MissingName { name: string; hosts: string[] }

/** The names nginx answers for that no monitor covers, once each, with the hosts serving them. */
export function missingNames(
  urls: ReadonlyArray<{ host: string; serverName: string }>,
  watched: ReadonlySet<string>,
): { missing: MissingName[]; leftOut: string[] } {
  const found = new Map<string, Set<string>>()
  const leftOut = new Set<string>()
  for (const u of urls) {
    const name = u.serverName.toLowerCase()
    if (watched.has(name)) continue
    if (!checkableName(name)) { leftOut.add(name); continue }
    if (!found.has(name)) found.set(name, new Set())
    found.get(name)!.add(u.host)
  }
  return {
    missing: [...found].map(([name, hosts]) => ({ name, hosts: [...hosts].sort() })).sort((a, b) => a.name.localeCompare(b.name)),
    leftOut: [...leftOut].sort(),
  }
}

/** As much of one of Uptime Kuma's monitors as is needed to recognise it. */
export interface KumaMonitor {
  id: number
  name: string
  type: string
  url: string
  hostname: string
  port: number | null
  active: boolean
}

/** Uptime Kuma's `monitorList`: an object keyed by id, holding far more than this. */
export function monitorsOf(raw: unknown): KumaMonitor[] {
  if (!raw || typeof raw !== 'object') return []
  return Object.values(raw as Record<string, Record<string, unknown>>).map((m) => ({
    id: Number(m.id),
    name: String(m.name ?? ''),
    type: String(m.type ?? ''),
    url: String(m.url ?? ''),
    hostname: String(m.hostname ?? ''),
    port: m.port == null ? null : Number(m.port),
    active: m.active !== false && m.active !== 0,
  }))
}

/** The notifications Uptime Kuma puts on a new monitor by itself: its own defaults. Names and ids only. */
export function defaultNotifications(raw: unknown): Array<{ id: number; name: string }> {
  if (!Array.isArray(raw)) return []
  return (raw as Array<Record<string, unknown>>)
    .filter((n) => (n.isDefault === true || n.isDefault === 1) && n.active !== false && n.active !== 0)
    .map((n) => ({ id: Number(n.id), name: String(n.name ?? '') }))
}

const PORTS_OF: Record<string, string> = { 'http:': '80', 'https:': '443' }

/** Two web addresses are the same check when only http/https or a last slash differs. */
function webKey(url: string): { host: string; name: string; path: string } | null {
  try {
    const u = new URL(url)
    if (!u.hostname) return null
    const port = u.port || PORTS_OF[u.protocol] || ''
    return { host: port === '80' || port === '443' ? u.hostname : `${u.hostname}:${port}`, name: u.hostname, path: u.pathname.replace(/\/+$/, '') + u.search }
  } catch {
    return null
  }
}

/** The monitor that already checks this, paused ones included. */
export function alreadyThere(monitors: readonly KumaMonitor[], t: Target): KumaMonitor | undefined {
  if (t.kind === 'port') {
    return monitors.find((m) => m.type === 'port' && m.port === t.port && m.hostname.trim().toLowerCase() === t.host)
  }
  const want = webKey(t.url)
  if (!want) return undefined
  return monitors.find((m) => {
    if (m.type === 'port' || m.type === 'ping' || m.type === 'dns') return false
    const has = webKey(m.url)
    if (!has) return false
    return t.bare ? has.name === want.name : has.host === want.host && has.path === want.path
  })
}

/**
 * The status codes to accept, set from what the address answers today, as the
 * first 25 monitors were: a service that has always said 404 at "/" is up, and
 * should not alarm on arrival. An error of its own (5xx) is never accepted.
 */
export function codesFor(status: number): string[] | null {
  if (status >= 200 && status < 300) return ['200-299']
  if (status >= 300 && status < 500) return ['200-299', String(status)]
  return null
}

export type Settled = { kind: 'web'; url: string } | { kind: 'port'; host: string; port: number }

export interface NewMonitor {
  name: string
  target: Settled
  every: number
  codes: string[]
  notify: number[]
  description: string
}

/**
 * The monitor as Uptime Kuma's own "add" page would send it: every field that
 * page sends, with the values the first 25 monitors use (3 tries a minute apart
 * before an alert, 30 s to answer, certificate warnings on for https).
 */
export function monitorPayload(m: NewMonitor): Record<string, unknown> {
  const web = m.target.kind === 'web'
  return {
    type: web ? 'http' : 'port',
    name: m.name,
    description: m.description,
    parent: null,
    url: m.target.kind === 'web' ? m.target.url : 'https://',
    ...(m.target.kind === 'port' ? { hostname: m.target.host, port: m.target.port } : {}),
    method: 'GET',
    interval: m.every,
    retryInterval: 60,
    resendInterval: 0,
    maxretries: 2,
    timeout: 30,
    retryOnlyOnStatusCodeFailure: false,
    notificationIDList: Object.fromEntries(m.notify.map((id) => [id, true])),
    ignoreTls: false,
    upsideDown: false,
    expiryNotification: m.target.kind === 'web' && m.target.url.startsWith('https:'),
    domainExpiryNotification: false,
    maxredirects: 10,
    accepted_statuscodes: web ? m.codes : ['200-299'],
    saveResponse: false,
    saveErrorResponse: true,
    responseMaxLength: 1024,
    dns_resolve_type: 'A',
    dns_resolve_server: '',
    docker_container: '',
    docker_host: null,
    proxyId: null,
    mqttUsername: '',
    mqttPassword: '',
    mqttTopic: '',
    mqttSuccessMessage: '',
    mqttCheckType: 'keyword',
    authMethod: null,
    oauth_auth_method: 'client_secret_basic',
    httpBodyEncoding: web ? 'json' : null,
    kafkaProducerBrokers: [],
    kafkaProducerSaslOptions: { mechanism: 'None' },
    kafkaProducerSsl: false,
    kafkaProducerAllowAutoTopicCreation: false,
    cacheBust: false,
    gamedigGivenPortOnly: true,
    remote_browser: null,
    screenshot_delay: 0,
    rabbitmqNodes: [],
    rabbitmqUsername: '',
    rabbitmqPassword: '',
    conditions: [],
  }
}

/** One of Uptime Kuma's check results, said the way the page says it. */
export function firstCheck(beat: { status?: unknown; msg?: unknown; ping?: unknown }): NonNullable<AddResult['first']> {
  const said = String(beat.msg ?? '').replace(/\s+/g, ' ').trim().slice(0, 160)
  if (beat.status === 1) return { lamp: 'live', text: `Up${typeof beat.ping === 'number' ? ` in ${Math.round(beat.ping)} ms` : ''}` }
  if (beat.status === 3) return { lamp: 'warn', text: 'In a maintenance window' }
  // Pending is a failed try with tries left; both are the same news to whoever just added it.
  return {
    lamp: 'alarm',
    text: beat.status === 2
      ? `Its first try failed${said ? `: ${said}` : ''}. It tries twice more, a minute apart, then alerts.`
      : `Down${said ? `: ${said}` : ''}`,
  }
}
