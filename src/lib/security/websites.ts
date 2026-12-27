import type { Accepted } from './outside'
import type { Message } from './warnings'

/** The weekly test of our own websites: what its result means, what changed, and what is worth saying. Pure, so it can be tested. */

export type WebKind = 'settings' | 'key' | 'backup' | 'code' | 'people' | 'log' | 'file' | 'setup' | 'open' | 'api' | 'login' | 'takeover' | 'cert' | 'plain' | 'elsewhere'
export type BadCert = 'expired' | 'name' | 'untrusted'
export interface WebFinding { site: string; server: string; rule: string; title: string; severity: string; kind: WebKind; paths: string[] }
export interface WebSite {
  server: string; ip: string; scheme: 'https' | 'http'; code: number
  cert?: BadCert; certEnds?: string
  /** Other names that lead to the very same site. */
  alsoAs?: string[]; alsoCert?: Record<string, BadCert>
}
/** Written by a weekly Nuclei run. That script is not part of this copy. */
export interface WebFile {
  version: 1; startedAt: string; finishedAt: string; rules: string; rulesUsed: number; requests: number
  sites: Record<string, WebSite>
  /** `to`: whose server gets the requests of a site that only hands them on. */
  notTested: Record<string, { why: string; ips?: string[]; server?: string; to?: string }>
  findings: WebFinding[]
}
/** The last test, or the one that is running: no `endedAt` yet. `agent` is the browser name it shows. */
export interface WebRun { startedAt: string; endedAt?: string; agent: string; earlier?: Omit<WebRun, 'earlier'>[] }

/** What the script says of a name whose address is nobody's we know. */
export const ELSEWHERE = 'not on one of our servers'
/** The script gives up after five hours. */
const LONGEST = 5.5 * 3_600_000
const MIN = 60_000, DAY = 86_400_000

export const webRunning = (r: WebRun | null, now: number) => Boolean(r && !r.endedAt && now - Date.parse(r.startedAt) < LONGEST)
/** From when to when our own test was asking. A run that was cut off counts as long as it could have lasted. */
export const testWindow = (r: WebRun, now: number): [number, number] => {
  const from = Date.parse(r.startedAt)
  return [from - MIN, (r.endedAt ? Date.parse(r.endedAt) : Math.min(now, from + LONGEST)) + MIN]
}

/* ------------------------------------------------------------------ meaning */

const KIND: Record<WebKind, { what: string; why: string }> = {
  settings: { what: 'Settings anyone can read', why: 'They often hold passwords. Take the file off the website, then change every password in it.' },
  key: { what: 'A key anyone can read', why: 'It has to count as stolen: make a new one and delete this one.' },
  backup: { what: 'A backup anyone can download', why: 'Take it off the website, and treat what is in it as leaked.' },
  code: { what: 'Program code anyone can read', why: 'It shows strangers how the program works. Only finished pages belong on a website.' },
  people: { what: 'People’s files anyone can open', why: 'If people sent them in, this is personal data: the app has to check who asks.' },
  log: { what: 'A log anyone can read', why: 'Logs name users, addresses and errors. Block the folder in the web server.' },
  file: { what: 'Files anyone can list or open', why: 'Check that nothing private is among them, or switch the listing off.' },
  setup: { what: 'A setup page left open', why: 'Whoever finishes it first owns the tool. Finish it, or remove it.' },
  open: { what: 'Answers without a sign-in', why: 'Anyone can read or use it. Ask for a sign-in, or close it to the outside.' },
  api: { what: 'The plan of an API, open to everyone', why: 'It lists every address of the API. Fine if the API is meant for the public.' },
  login: { what: 'A sign-in page open to everyone', why: 'Strangers can guess passwords there day and night. Safer with two-step sign-in, or behind Teleport.' },
  takeover: { what: 'The name leads to a service nobody holds', why: 'Someone else can claim it and run a site under our name. Remove the DNS entry.' },
  cert: { what: 'A problem with the certificate', why: 'Browsers warn every visitor, and apps may refuse to connect.' },
  plain: { what: 'Works only without encryption', why: 'Anyone on the way can read along, passwords too. Add a certificate.' },
  elsewhere: { what: 'Points to an address we do not know', why: 'If it is not ours any more, whoever has it now can run a site under our name. Check the DNS entry.' },
}
const FIGURES = { what: 'Internal figures, open to everyone', why: 'They show version, load and names of databases, but no passwords. Close this address in the web server.' }
/** Where the general words for a kind would mislead. */
const RULE: Record<string, { what: string; why: string }> = {
  'google-api-key': { what: 'A Google key in the page', why: 'Normal for maps, but anyone can copy it. In Google Cloud, allow it only for our own websites, or strangers use it at our cost.' },
  'traccar-settings-disclosure': { what: 'A tracking server that shows its settings', why: 'Open the address: where it says "registration":true, strangers may open an account there. Switch that off in Traccar’s server settings.' },
  'graphiql-exposure': { what: 'The test console of an API, open to everyone', why: 'It lists everything the API can do and lets anybody try it. Switch it off where real data is.' },
  'dir-listing': { what: 'A folder that lists its files', why: 'Follow its folders and see where they lead: on one of our video servers such a list led to the recordings of every camera. Switch the listing off.' },
  'keycloak-admin-console-config': { what: 'The administrators’ sign-in of Keycloak, open to everyone', why: 'Whoever gets in there controls every sign-in. Let only our own addresses reach /auth/admin.' },
  'grafana-metrics-exposure': FIGURES, 'kubernetes-metrics': FIGURES, 'postgres-exporter-metrics': FIGURES,
}
export const KIND_NAME: Record<WebKind, string> = {
  settings: 'Settings', key: 'Keys', backup: 'Backups', code: 'Program code', people: 'People’s files', log: 'Logs', file: 'Files', setup: 'Setup pages', open: 'No sign-in', api: 'API plans', login: 'Sign-in pages',
  takeover: 'Unclaimed names', cert: 'Certificates', plain: 'No encryption', elsewhere: 'Unknown address',
}
const CERT: Record<BadCert, string> = { expired: 'The certificate has expired', name: 'The certificate belongs to another name', untrusted: 'Browsers do not trust the certificate' }

/** `act`: fix it now. `look`: a person has to judge. `public`: a page meant for people, worth knowing about. */
export type WebVerdict = 'act' | 'look' | 'public'
export const WEB_LED: Record<WebVerdict | 'expected', string> = { act: 'alarm', look: 'warn', public: 'locate', expected: 'live' }
export function verdictOf(f: Pick<WebFinding, 'kind' | 'severity'>): WebVerdict {
  if (f.severity === 'high' || f.severity === 'critical') return 'act'
  if (f.severity === 'medium' && ['settings', 'key', 'backup'].includes(f.kind)) return 'act'
  return f.severity === 'info' && (f.kind === 'login' || f.kind === 'api') ? 'public' : 'look'
}

const CERT_SOON = 14 * DAY
const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })

const RANK = ['critical', 'high', 'medium', 'low']
const rank = (severity: string) => { const i = RANK.indexOf(severity); return i < 0 ? RANK.length : i }
/** Several rules may recognise the same open address. It is one weak point: the worst name for it stays. */
function once(list: WebFinding[]): WebFinding[] {
  const by = new Map<string, WebFinding>()
  for (const x of list) {
    const k = `${x.site}|${x.paths[0] === '/' ? x.rule : [...x.paths].sort().join(' ')}`, had = by.get(k)
    if (!had || rank(x.severity) < rank(had.severity)) by.set(k, x)
  }
  return [...by.values()]
}

/** What Nuclei found, and what follows from how each site answered. */
function findings(f: WebFile): WebFinding[] {
  const out = once(f.findings)
  const add = (site: string, server: string, rule: string, kind: WebKind, title: string, severity = 'medium') => out.push({ site, server, rule: `montra-${rule}`, title, severity, kind, paths: ['/'] })
  for (const [name, s] of Object.entries(f.sites)) {
    if (s.scheme === 'http') add(name, s.server, 'no-encryption', 'plain', 'No certificate')
    for (const [n, c] of [...(s.cert ? [[name, s.cert] as const] : []), ...Object.entries(s.alsoCert ?? {})]) add(n, s.server, `cert-${c}`, 'cert', CERT[c])
    const ends = Date.parse(s.certEnds ?? '')
    if (ends - Date.parse(f.finishedAt) < CERT_SOON) add(name, s.server, 'cert-ends', 'cert', `The certificate ends on ${day.format(ends)} and has not been renewed`)
  }
  for (const [name, x] of Object.entries(f.notTested)) if (x.why === ELSEWHERE) add(name, 'Not known', `address-${(x.ips ?? []).join('+')}`, 'elsewhere', (x.ips ?? []).join(', '), 'low')
  return out
}

export const webKey = (f: Pick<WebFinding, 'site' | 'rule'>) => `${f.site}|${f.rule}`

export interface WebRow {
  key: string; site: string; alsoAs: string[]; server: string; rule: string; kind: WebKind; verdict: WebVerdict
  what: string; title: string; why: string
  /** Full addresses, to look for yourself. */
  links: { text: string; href: string }[]
  since: number
  accepted?: Accepted
}

const short = (title: string) => title.replace(/\s*-\s*(Detect(ion|ed)?|Exposed?|Exposure|Disclosure)$/i, '')

export function webRows(f: WebFile | null, s: WebState): WebRow[] {
  if (!f) return []
  return findings(f).map((x): WebRow => {
    const site = f.sites[x.site], own = x.rule.startsWith('montra-'), says = RULE[x.rule] ?? KIND[x.kind]
    return {
      key: webKey(x), site: x.site, alsoAs: site?.alsoAs ?? [], server: x.server, rule: x.rule, kind: x.kind, verdict: verdictOf(x),
      what: x.kind === 'cert' ? x.title : says.what, title: x.kind === 'cert' || x.kind === 'plain' || RULE[x.rule] ? '' : short(x.title), why: says.why,
      links: own ? [] : x.paths.map((p) => ({ text: p, href: `${site?.scheme ?? 'https'}://${x.site}${p}` })),
      since: s.since[webKey(x)] ?? Date.parse(f.finishedAt), accepted: s.accepted[webKey(x)],
    }
  })
}

/* ------------------------------------------------------------------ changes */

export interface WebNews { at: number; kind: 'found' | 'gone' | 'stale'; site?: string; server?: string; what?: string; detail?: string; verdict?: WebVerdict }
export interface WebState {
  version: 1
  finishedAt?: string
  /** Finding -> when it was first seen. */
  since: Record<string, number>
  accepted: Record<string, Accepted>
  changes: WebNews[]
  untold: WebNews[]
  staleTold?: boolean
  lastTellError?: string
}
export const EMPTY_WEB: WebState = { version: 1, since: {}, accepted: {}, changes: [], untold: [] }

const tellIt = (c: WebNews) => c.kind === 'stale' || (c.kind === 'found' && c.verdict !== 'public')
const record = (s: WebState, news: WebNews[], now: number): WebState => ({
  ...s, changes: [...news, ...s.changes].slice(0, 200), untold: [...s.untold.filter((c) => now - c.at < DAY), ...news.filter(tellIt)],
})

export function decideWeb(s: WebState, f: WebFile | null, now: number): WebState {
  if (!f || f.version !== 1) return s
  const old = now - Date.parse(f.finishedAt) > 9 * DAY
  const age = (x: WebState): WebState => old === Boolean(x.staleTold) ? x : old ? record({ ...x, staleTold: true }, [{ at: now, kind: 'stale' }], now) : { ...x, staleTold: undefined }
  if (f.finishedAt === s.finishedAt) return age(s)

  const seen = Date.parse(f.finishedAt)
  const rows = webRows(f, s)
  const looked = new Set([...Object.entries(f.sites).flatMap(([n, x]) => [n, ...(x.alsoAs ?? [])]), ...Object.entries(f.notTested).filter(([, x]) => x.why === ELSEWHERE).map(([n]) => n)])
  const since: WebState['since'] = {}
  for (const r of rows) since[r.key] = s.since[r.key] ?? seen
  const gone: string[] = []
  for (const [k, t] of Object.entries(s.since)) {
    if (since[k]) continue
    // A site that did not answer this time is not repaired: its findings wait for the next test.
    if (looked.has(k.split('|')[0])) gone.push(k)
    else if (now - t < 90 * DAY) since[k] = t
  }
  // "Expected" is about what was found then. If it comes back later, someone has to look again.
  const accepted = Object.fromEntries(Object.entries(s.accepted).filter(([k]) => since[k]))
  const next = age({ ...s, finishedAt: f.finishedAt, since, accepted })
  // The first test is the starting point: the page shows it, no message repeats it.
  if (!s.finishedAt) return next
  return record(next, [
    ...rows.filter((r) => !s.since[r.key]).map((r): WebNews => ({ at: now, kind: 'found', site: r.site, server: r.server, what: r.what, detail: detail(r), verdict: r.verdict })),
    ...gone.map((k): WebNews => ({ at: now, kind: 'gone', site: k.split('|')[0], detail: ruleName(k.split('|')[1]) })),
  ], now)
}

/** The address is written without "https://", so no chat program opens it to show a preview. */
const detail = (r: WebRow) => [r.title, r.links[0] && r.links[0].text !== '/' ? `at ${r.links[0].text}` : ''].filter(Boolean).join(', ')
const ruleName = (rule: string) => rule.replace(/^montra-/, '').replace(/^address-.*/, 'unknown address').replace(/-/g, ' ')

export const webTone = (c: WebNews) => (c.kind === 'gone' ? 'live' : c.kind === 'stale' ? 'warn' : c.verdict === 'act' ? 'alarm' : c.verdict === 'look' ? 'warn' : 'locate')
export function webSentence(c: WebNews): string {
  switch (c.kind) {
    case 'found': return `${c.site}: ${c.what!.charAt(0).toLowerCase()}${c.what!.slice(1)}${c.detail ? ` (${c.detail})` : ''}.`
    case 'gone': return `${c.site}: solved, no longer found (${c.detail}).`
    case 'stale': return 'For more than a week the test of our websites has not finished. Until it does, new weak points go unnoticed.'
  }
}

const MOST = 10
export function webMessage(list: WebNews[]): Message | null {
  const found = list.filter((c) => c.kind === 'found').sort((a, b) => Number(b.verdict === 'act') - Number(a.verdict === 'act'))
  if (!found.length) return list.length ? { urgent: false, summary: 'The website test stands still', lines: [webSentence(list[0])] } : null
  const sites = new Set(found.map((c) => c.site))
  return {
    urgent: found.some((c) => c.verdict === 'act'),
    summary: `${found.length === 1 ? 'A new weak point' : `${found.length} new weak points`} on ${sites.size === 1 ? [...sites][0] : `${sites.size} websites`}`,
    lines: [...found.slice(0, MOST).map(webSentence), ...(found.length > MOST ? [`and ${found.length - MOST} more, in MONTRA under Security, Websites`] : [])],
  }
}
