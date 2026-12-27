import type { Accepted } from './outside'
import type { Message } from './warnings'
import type { WebKind, WebNews, WebRow, WebVerdict } from './websites'

/**
 * What each server says its own websites hand to anybody, once a day. The weekly test
 * from outside can only guess names; a server knows them. Pure, so it can be tested.
 */

export type OpenKind = 'home' | 'key' | 'settings' | 'code' | 'backup' | 'docs' | 'list' | 'log' | 'listing' | 'index'
export interface OpenFiles {
  kind: OpenKind
  /** `https://name`, with a port when it is an unusual one. */
  site: string
  /** On the website, with a slash at both ends. */
  folder: string
  /** One of the files. Empty for people's documents, whose names may name them. */
  example: string
  count: number
  /** Day of the newest file, `2026-12-26`. */
  newest: string
  /** How many websites show this folder. */
  names: number
}
export interface OpenReport { found: OpenFiles[]; folders: number; complete: boolean }
export interface OpenFinding extends OpenFiles { server: string; since: number }
export interface OpenState {
  version: 1
  /** When each server last looked, and at how many folders. `complete`: every website answered. */
  heard: Record<string, { at: number; folders: number; complete: boolean }>
  found: Record<string, OpenFinding>
  accepted: Record<string, Accepted>
  changes: WebNews[]
  untold: string[]
  lastTellError?: string
}
export const EMPTY_OPEN: OpenState = { version: 1, heard: {}, found: {}, accepted: {}, changes: [], untold: [] }

/** So its questions can be told from a stranger's in Wazuh's warnings. The script shows this name. */
export const OPEN_AGENT = 'montra-open-files'
const DAY = 86_400_000

const FIX = 'Take it off the website, then change every password in it.'
const WORDS: Record<OpenKind, { kind: WebKind; verdict: WebVerdict; what: string; why: string }> = {
  home: { kind: 'settings', verdict: 'act', what: 'A whole home folder, open to everyone', why: 'Whoever guesses a name gets the file: settings, keys, program code. Let the website show only its own folder, then change the passwords that lay there.' },
  key: { kind: 'key', verdict: 'act', what: 'A secret key anyone can download', why: 'It has to count as stolen: make a new one and delete this one.' },
  settings: { kind: 'settings', verdict: 'act', what: 'Settings anyone can download', why: `They often hold passwords. ${FIX}` },
  code: { kind: 'code', verdict: 'look', what: 'Program code anyone can download', why: 'It shows strangers how the program works, and sometimes a password. Only finished pages belong on a website.' },
  backup: { kind: 'backup', verdict: 'look', what: 'An archive or an old copy anyone can download', why: 'If it holds data or passwords, treat them as leaked. Take it off the website.' },
  docs: { kind: 'people', verdict: 'look', what: 'Pictures and documents anyone can open', why: 'Whoever knows or guesses a name gets the file without signing in. If people sent them in, this is personal data: the app has to check who asks.' },
  list: { kind: 'people', verdict: 'look', what: 'Excel or CSV lists anyone can download', why: 'Such lists often hold names, phone or identity numbers. If only the app needs them, close the folder.' },
  log: { kind: 'log', verdict: 'look', what: 'A log anyone can download', why: 'Logs name users, addresses and errors. Close the folder in the web server.' },
  listing: { kind: 'people', verdict: 'act', what: 'A list of people’s files, open to everyone', why: 'Nobody even has to guess the names: every file can be copied in a few minutes. Switch the listing off today, then see in the web server’s log who used it.' },
  index: { kind: 'file', verdict: 'look', what: 'A folder that lists its files', why: 'Check that nothing private is among them, or switch the listing off.' },
}
/** A copy of a database, and code with its whole history, are never harmless. */
const WORSE = /\.git\/config$|\.(sql|dump|bson|rdb|mdb|sqlite3?|db|hprof)(\.\w+)?$/i

/** So many of people's files are no oversight any more: their whole collection is open. */
const CROWD = 100

const SITE = /^https?:\/\/[a-z0-9.-]{1,200}(:\d{1,5})?$/
const MOST = 60

/** Null when this is no report, or only a part of one. A hacked server may write anything here, so it is kept short and only ever shown as text. */
export function readOpen(text: string): OpenReport | null {
  const lines = text.replace(/\n+$/, '').split('\n')
  const end = /^END (\d{1,6}) \d+ ?(yes)?$/.exec(lines.at(-1) ?? '')
  if (lines[0].trim() !== 'OPEN 1' || !end) return null
  const clean = (v = '', most = 200) => v.replace(/[^\x20-\x7e]/g, '').slice(0, most)
  const found = lines.slice(1, -1).slice(0, MOST).flatMap((l): OpenFiles[] => {
    const [kind, site, folder, example, count, newest, names] = l.split('\t')
    if (!Object.hasOwn(WORDS, kind) || !SITE.test(site ?? '') || !folder?.startsWith('/')) return []
    return [{ kind: kind as OpenKind, site, folder: clean(folder), example: clean(example), count: Math.max(1, Number.parseInt(count, 10) || 1), newest: /^\d{4}-\d\d-\d\d$/.test(newest ?? '') ? newest : '', names: Math.max(1, Number.parseInt(names, 10) || 1) }]
  })
  // Cut off at the script's own limit: there may be more, so nothing missing here counts as solved.
  return { found, folders: Number(end[1]), complete: !end[2] && lines.length - 2 <= MOST }
}

/** A folder that a hundred websites share is one finding, whichever of them answered today. */
export const openKey = (server: string, f: OpenFiles) => ['open', server, f.kind, f.names > 1 ? '' : f.site.replace(/^https?:\/\//, ''), f.folder].join('|')

const name = (f: OpenFiles) => f.site.replace(/^https?:\/\//, '')
const verdict = (f: OpenFiles): WebVerdict => (WORSE.test(f.example) || (f.kind === 'docs' && f.count >= CROWD) ? 'act' : WORDS[f.kind].verdict)
const news = (kind: 'found' | 'gone', f: OpenFinding, at: number): WebNews => ({ at, kind, site: name(f), server: f.server, what: WORDS[f.kind].what, detail: `${f.folder}${f.example}`, verdict: verdict(f) })

export function hearOpen(s: OpenState, server: string, r: OpenReport, now: number): OpenState {
  // The first look on a server is the starting point: the page shows it, no message repeats it.
  const first = !s.heard[server]
  const found = { ...s.found }, accepted = { ...s.accepted }, untold = [...s.untold], changes: WebNews[] = []
  const today = new Set<string>()
  for (const f of r.found) {
    const key = openKey(server, f), had = found[key]
    today.add(key)
    found[key] = { ...f, server, since: had?.since ?? now }
    if (had || first) continue
    changes.push(news('found', found[key], now))
    if (!untold.includes(key)) untold.push(key)
  }
  if (r.complete) {
    for (const [key, f] of Object.entries(found)) {
      if (f.server !== server || today.has(key)) continue
      changes.push(news('gone', f, now))
      delete found[key]
      // "Expected" is about what was found then. If it comes back later, someone has to look again.
      delete accepted[key]
    }
  }
  return {
    ...s, found, accepted, untold: untold.filter((k) => found[k] && !accepted[k]), changes: [...changes, ...s.changes].slice(0, 200),
    heard: { ...s.heard, [server]: { at: now, folders: r.folders, complete: r.complete } },
  }
}

const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' })
const many = (n: number) => n.toLocaleString('en-IN')

export function openRows(s: OpenState): WebRow[] {
  return Object.entries(s.found).map(([key, f]): WebRow => {
    const w = WORDS[f.kind], path = `${f.folder}${f.example}`
    return {
      key, site: name(f), alsoAs: [], server: f.server, rule: `open-${f.kind}`, kind: w.kind, verdict: verdict(f), what: w.what, why: w.why,
      title: [
        !f.example && `in ${f.folder}`, f.count > 1 && `${many(f.count)} files`, f.newest && `${f.count > 1 ? 'the newest' : 'written'} on ${day.format(Date.parse(f.newest))}`,
        f.names > 1 && `the same folder on ${many(f.names)} websites`,
      ].filter(Boolean).join(', '),
      // People's documents get no link: MONTRA is not the place to open them from.
      links: f.kind === 'docs' ? [] : [{ text: path, href: f.site + path.split('/').map(encodeURIComponent).join('/') }],
      since: f.since, accepted: s.accepted[key],
    }
  })
}

/** Servers whose daily look has not arrived for two days: the server is down, or somebody stopped it. */
export const quietLooks = (s: OpenState, now: number) => Object.entries(s.heard).filter(([, h]) => now - h.at > 2 * DAY).map(([n]) => n).sort()

const SAY = 10
export function openMessage(list: OpenFinding[]): Message | null {
  if (!list.length) return null
  const sorted = [...list].sort((a, b) => Number(verdict(b) === 'act') - Number(verdict(a) === 'act'))
  const sites = [...new Set(sorted.map(name))]
  return {
    urgent: verdict(sorted[0]) === 'act',
    summary: `${sites.length === 1 ? sites[0] : `${sites.length} websites`} ${sites.length === 1 ? 'hands' : 'hand'} out files that are nobody’s business`,
    // Without "https://", so no chat program fetches the file to show a preview.
    lines: [...sorted.slice(0, SAY).map((f) => `${name(f)}${f.folder}${f.example} (${f.server}): ${WORDS[f.kind].what.charAt(0).toLowerCase()}${WORDS[f.kind].what.slice(1)}${f.count > 1 ? `, ${many(f.count)} files` : ''}.`), ...(sorted.length > SAY ? [`and ${sorted.length - SAY} more, in MONTRA under Security, Websites`] : [])],
  }
}
