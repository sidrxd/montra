import 'server-only'
import { forgetFields, getConfig } from '@/lib/config'
import { appendLine } from '@/lib/store'
import { KumaLinkError, openLink, type KumaLink } from './link'
import { look } from './look'
import {
  alreadyThere, defaultNotifications, firstCheck, monitorPayload, monitorsOf, parseTarget,
  type AddItem, type AddMode, type AddResult, type AddState, type KumaMonitor, type Target,
} from './plan'

/**
 * The only code that changes anything in Uptime Kuma, and all it can do is add.
 *
 * Uptime Kuma has one account and no smaller permission for adding a monitor, so
 * this needs that account's session. An admin signs in once; the password goes
 * straight to Uptime Kuma and is never kept. What is kept, encrypted, is the
 * session it answers with. Reading (`lib/uptime-kuma.ts`) still uses the
 * read-only API key and never touches this.
 */

export const SESSION_FIELDS = ['session', 'sessionUser', 'sessionSince', 'sessionBy'] as const

interface Answer { ok?: boolean; msg?: string; token?: string; tokenRequired?: boolean; monitorID?: number }

/** Uptime Kuma answers with its own message keys; these are the ones signing in can meet. */
const SAID: Record<string, string> = {
  authIncorrectCreds: 'Uptime Kuma did not accept that username and password.',
  authInvalidToken: 'Uptime Kuma did not accept that code. Codes change every 30 seconds, so try the next one.',
  authUserInactiveOrDeleted: 'That Uptime Kuma account is switched off or gone.',
  'Too frequently, try again later.': 'Uptime Kuma has seen too many sign-in attempts. Wait a minute, then try again.',
}

const linkWords = (e: unknown) =>
  e instanceof KumaLinkError ? e.message : 'The connection to Uptime Kuma failed.'

/** Uptime Kuma sends its lists by itself right after a sign-in, before it answers the sign-in. */
function lists(link: KumaLink) {
  let monitors: KumaMonitor[] = []
  let notify: Array<{ id: number; name: string }> = []
  link.on((event, args) => {
    if (event === 'monitorList') monitors = monitorsOf(args[0])
    else if (event === 'notificationList') notify = defaultNotifications(args[0])
  })
  return { monitors: () => monitors, notify: () => notify }
}

export interface SessionInfo { monitors: number; notify: string[] }

export async function signIn(
  address: string,
  who: { username: string; password: string; code: string },
): Promise<({ token: string } & SessionInfo) | { needCode: true; error?: string } | { error: string }> {
  let link: KumaLink | undefined
  try {
    link = await openLink(address, 20_000)
    const heard = lists(link)
    const a = (await link.ask('login', { username: who.username, password: who.password, token: who.code })) as Answer
    if (a.tokenRequired) return { needCode: true }
    if (a.msg === 'authInvalidToken') return { needCode: true, error: SAID.authInvalidToken }
    if (!a.ok || !a.token) return { error: SAID[a.msg ?? ''] ?? 'Uptime Kuma refused the sign-in.' }
    return { token: a.token, monitors: heard.monitors().length, notify: heard.notify().map((n) => n.name) }
  } catch (e) {
    return { error: linkWords(e) }
  } finally {
    await link?.close()
  }
}

type Session = { link: KumaLink; monitors: KumaMonitor[]; notify: Array<{ id: number; name: string }> }

/** Open a connection with the saved session. Forgets a session Uptime Kuma no longer accepts. */
async function open(by: string, timeoutMs: number): Promise<Session | { error: string; signedOut?: boolean }> {
  const { url, session } = (await getConfig()).uptimeKuma
  if (!session.value) return { error: 'MONTRA is not signed in to Uptime Kuma.', signedOut: true }
  let link: KumaLink | undefined
  try {
    link = await openLink(url.value, timeoutMs)
    const heard = lists(link)
    const a = (await link.ask('loginByToken', session.value)) as Answer
    if (a.ok) return { link, monitors: heard.monitors(), notify: heard.notify() }
    await link.close()
    if (a.msg === 'authInvalidToken' || a.msg === 'authUserInactiveOrDeleted') {
      forgetFields('uptimeKuma', SESSION_FIELDS, by)
      appendLine('audit.log', JSON.stringify({ t: new Date().toISOString(), event: 'kuma.signin.rejected', user: by }))
      return { error: 'Uptime Kuma no longer accepts MONTRA’s sign-in, usually because its password was changed. Sign in again.', signedOut: true }
    }
    return { error: 'Uptime Kuma refused MONTRA’s sign-in. Try again in a minute.' }
  } catch (e) {
    await link?.close()
    return { error: linkWords(e) }
  }
}

/** Is the saved session still good? Reads two lists and hangs up. */
export async function testSession(by: string): Promise<SessionInfo | { error: string; signedOut?: boolean }> {
  const s = await open(by, 20_000)
  if ('error' in s) return s
  await s.link.close()
  return { monitors: s.monitors.length, notify: s.notify.map((n) => n.name) }
}

const FIRST_CHECK_MS = 12_000

// On globalThis because Next can load this module more than once in one process.
const g = globalThis as unknown as { __montraKuma?: { turn: Promise<unknown> } }

/** One batch at a time, so a double click cannot add the same check twice. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const line = (g.__montraKuma ??= { turn: Promise.resolve() })
  const mine = line.turn.then(work)
  line.turn = mine.catch(() => {})
  return mine
}

const bare = (t: Target) => (t.kind === 'port' ? `${t.host}:${t.port}` : t.url.replace(/^https?:\/\//, ''))

const today = () => new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' })

/**
 * Look at each address, then add the ones that answer. `test` stops before
 * adding; `anyway` adds even what does not answer.
 */
export async function addToKuma(items: AddItem[], every: number, mode: AddMode, by: string): Promise<AddState> {
  const wanted = await Promise.all(items.map(async (item) => {
    const p = parseTarget(item.address)
    if ('problem' in p) return { address: item.address, name: item.name || item.address, problem: p.problem }
    return { address: item.address, name: (item.name || bare(p.target)).slice(0, 150), target: p.target, seen: await look(p.target) }
  }))

  return inTurn(async () => {
    const s = await open(by, 30_000)
    if ('error' in s) return { error: s.error, signedOut: s.signedOut }
    const { link, notify } = s
    const known = [...s.monitors]
    const beats = new Map<number, Record<string, unknown>>()
    let heardOne = () => {}
    link.on((event, args) => {
      const beat = args[0] as Record<string, unknown> | undefined
      if (event !== 'heartbeat' || beat?.monitorID == null || beats.has(Number(beat.monitorID))) return
      beats.set(Number(beat.monitorID), beat)
      heardOne()
    })

    const results: AddResult[] = []
    const added = new Map<number, AddResult>()
    try {
      for (const w of wanted) {
        const row = { address: w.address, name: w.name }
        if (!w.target) { results.push({ ...row, state: 'refused', text: w.problem }); continue }
        const there = alreadyThere(known, w.target)
        if (there) {
          results.push({ ...row, state: 'exists', text: `Already in Uptime Kuma as “${there.name}”${there.active ? '' : ', but paused there'}.` })
          continue
        }
        if (w.seen.refused) { results.push({ ...row, state: 'refused', text: w.seen.text }); continue }
        if (!w.seen.ok && mode !== 'anyway') { results.push({ ...row, state: 'failing', text: w.seen.text }); continue }
        if (mode === 'test') { results.push({ ...row, state: 'answers', text: w.seen.text }); continue }

        const a = (await link.ask('add', monitorPayload({
          name: w.name, target: w.seen.settled, every, codes: w.seen.codes, notify: notify.map((n) => n.id),
          description: `Added from MONTRA by ${by}, ${today()}`,
        }))) as Answer
        if (!a.ok || !a.monitorID) {
          results.push({ ...row, state: 'refused', text: `Uptime Kuma did not take it: ${String(a.msg ?? 'no reason given').slice(0, 160)}` })
          continue
        }
        const target = w.seen.settled.kind === 'web' ? w.seen.settled.url : bare(w.target)
        appendLine('audit.log', JSON.stringify({ t: new Date().toISOString(), event: 'kuma.add', user: by, monitor: a.monitorID, name: w.name, target, every, ...(w.seen.ok ? {} : { failing: true }) }))
        const settled = w.seen.settled
        known.push({ id: a.monitorID, name: w.name, active: true, ...(settled.kind === 'web' ? { type: 'http', url: settled.url, hostname: '', port: null } : { type: 'port', url: '', hostname: settled.host, port: settled.port }) })
        const result: AddResult = { ...row, state: 'added', text: w.seen.text }
        results.push(result)
        added.set(a.monitorID, result)
      }

      // Uptime Kuma checks a new monitor at once. Its own first result is the one that counts.
      if (added.size) {
        const missing = () => [...added.keys()].some((id) => !beats.has(id))
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, FIRST_CHECK_MS)
          heardOne = () => { if (!missing()) { clearTimeout(timer); resolve() } }
          heardOne()
        })
        for (const [id, r] of added) { const beat = beats.get(id); if (beat) r.first = firstCheck(beat) }
      }
    } catch (e) {
      // Whatever was added before the connection broke is still reported.
      return { results, error: linkWords(e) }
    } finally {
      await link.close()
    }
    return { results, ...(added.size && !notify.length ? { silent: true } : {}) }
  })
}
