import 'server-only'
import net from 'node:net'
import { addressProblem } from '@/lib/checks/http'
import { byError, TIMEOUT_MS } from '@/lib/checks/judge'
import { codesFor, type Settled, type Target } from './plan'

/**
 * Look at an address once, judging it the way Uptime Kuma will: redirects are
 * followed and the last answer counts. A monitor on something that is already
 * failing alerts within three minutes, so this runs before anything is added.
 *
 * It looks from MONTRA's server, not Uptime Kuma's. The two almost always agree;
 * Uptime Kuma's own first check, shown after adding, is the one that settles it.
 */

export interface Look {
  /** It would be up, accepting `codes`. */
  ok: boolean
  /** Not a thing to check at all, whatever it answers. Never added, not even "anyway". */
  refused?: boolean
  /** Something is there, only not what was wanted: looking from another server would not help. */
  answered?: boolean
  text: string
  /** What to save: the web address with its scheme decided, or the host and port. */
  settled: Settled
  codes: string[]
}

const HOPS = 10

const OWN_MACHINE = 'That name points back at the machine asking (127.0.0.1), so Uptime Kuma would only be checking itself.'

const CERTIFICATE: Record<string, string> = {
  CERT_HAS_EXPIRED: 'Its certificate has expired.',
  ERR_TLS_CERT_ALTNAME_INVALID: 'Its certificate is for a different name.',
  DEPTH_ZERO_SELF_SIGNED_CERT: 'Its certificate is self-signed, so it is not trusted.',
  SELF_SIGNED_CERT_IN_CHAIN: 'Its certificate is self-signed, so it is not trusted.',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'Its certificate is missing a link in the chain, so it is not trusted.',
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY: 'Its certificate comes from an issuer that is not trusted.',
}

type Trouble = Pick<Look, 'refused' | 'answered'> & { problem: string }

function why(e: unknown): Trouble {
  const code = String((e as { cause?: { code?: string } })?.cause?.code ?? '')
  return CERTIFICATE[code] ? { problem: CERTIFICATE[code], answered: true } : { problem: byError(e, 0).reason }
}

/** Somewhere a check must not go. A name that does not resolve is only failing: tomorrow it may. */
async function offLimits(url: string): Promise<Trouble | null> {
  const where = await addressProblem(url)
  if (where.loopback) return { problem: OWN_MACHINE, refused: true }
  return where.problem ? { problem: where.problem, refused: !where.unresolved } : null
}

/** The address was fine, but it sends visitors on to one that is not. */
function onward(to: string, t: Trouble): string {
  const u = new URL(to)
  if (!/^https?:$/.test(u.protocol)) return `It redirects to a ${u.protocol} address, which is not a web page.`
  return `It redirects to ${u.host}, which ${t.refused ? 'only works on its own server' : 'does not resolve'}.`
}

/** An error of the server's own, in words: which part is there and which is not. */
function broken(status: number): string {
  if (status === 500) return 'It answers 500, an error of its own.'
  // 520 to 527 are Cloudflare's own codes for not getting through to the server.
  if (status >= 520 && status <= 527) return `It answers ${status}: Cloudflare is there, but cannot get through to the server behind it.`
  return `It answers ${status}: the web server is there, but the app behind it is not.`
}

type Visit = { status: number; at: string; ms: number } | Trouble

async function visit(first: string): Promise<Visit> {
  const started = performance.now()
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  let at = first
  try {
    for (let hop = 0; hop <= HOPS; hop++) {
      // Every hop, not only the first: a public name can redirect somewhere private.
      const trouble = await offLimits(at)
      if (trouble) return hop ? { problem: onward(at, trouble), answered: true } : trouble
      const res = await fetch(at, {
        redirect: 'manual', cache: 'no-store', signal,
        headers: { 'User-Agent': 'MONTRA-checks/1 (+https://montra.example.com)', Accept: '*/*' },
      })
      res.body?.cancel().catch(() => {})
      const to = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null
      if (!to) return { status: res.status, at, ms: Math.round(performance.now() - started) }
      at = new URL(to, at).href
    }
    return { problem: `It redirects more than ${HOPS} times.`, answered: true }
  } catch (e) {
    if (at === first) return why(e)
    const there = new URL(at).host
    return { problem: `${there === new URL(first).host ? '' : `It redirects to ${there}, and that is where it fails. `}${why(e).problem}`, answered: true }
  }
}

function judge(url: string, v: Visit): Look {
  const settled: Settled = { kind: 'web', url }
  if ('problem' in v) return { ok: false, refused: v.refused, answered: v.answered, text: v.problem, settled, codes: ['200-299'] }
  const codes = codesFor(v.status)
  if (!codes) return { ok: false, answered: true, text: broken(v.status), settled, codes: ['200-299'] }
  const moved = v.at.replace(/\/$/, '') !== url
  return {
    ok: true,
    text: `Answers ${v.status} in ${v.ms} ms${moved ? `, after a redirect to ${v.at.replace(/^https?:\/\//, '').split('?')[0].slice(0, 80)}` : ''}${v.status >= 300 ? `. ${v.status} will count as up` : ''}.`,
    settled,
    codes,
  }
}

function openPort(host: string, port: number): Promise<{ ms: number } | Trouble> {
  return new Promise((resolve) => {
    const started = performance.now()
    const socket = net.connect({ host, port })
    const end = (r: { ms: number } | Trouble) => { socket.destroy(); resolve(r) }
    socket.setTimeout(TIMEOUT_MS, () => end({ problem: byError({ code: 'ETIMEDOUT' }, 0).reason }))
    socket.once('connect', () => end({ ms: Math.round(performance.now() - started) }))
    socket.once('error', (e) => end({ problem: byError(e, 0).reason }))
  })
}

async function lookAtPort(t: Extract<Target, { kind: 'port' }>): Promise<Look> {
  const settled: Settled = { kind: 'port', host: t.host, port: t.port }
  const r = (await offLimits(`http://${t.host}:${t.port}`)) ?? (await openPort(t.host, t.port))
  return 'problem' in r
    ? { ok: false, refused: r.refused, text: r.problem, settled, codes: [] }
    : { ok: true, text: `The port opens, in ${r.ms} ms.`, settled, codes: [] }
}

async function lookAtWeb(t: Extract<Target, { kind: 'web' }>): Promise<Look> {
  const first = await visit(t.url)
  if (t.open && 'problem' in first && !first.refused && first.problem !== CERTIFICATE.CERT_HAS_EXPIRED) {
    // Some names answer over http only. Take that, unless it just sends people on to https,
    // and say so. An expired certificate is a fault to see to, not a site without https.
    const plain = t.url.replace(/^https:/, 'http:')
    const second = await visit(plain)
    if ('status' in second && second.at.startsWith('http:')) {
      const seen = judge(plain, second)
      return seen.ok ? { ...seen, text: `${seen.text} Checked over http://, because https:// fails: ${first.problem[0].toLowerCase()}${first.problem.slice(1)}` } : seen
    }
  }
  return judge(t.url, first)
}

export async function look(t: Target): Promise<Look> {
  const seen = t.kind === 'port' ? await lookAtPort(t) : await lookAtWeb(t)
  if (seen.ok || seen.refused || seen.answered) return seen
  // The two servers sit on different private networks, so here MONTRA's "no" proves little.
  const where = await addressProblem(t.kind === 'port' ? `http://${t.host}:${t.port}` : t.url)
  if (!where.private) return seen
  return { ...seen, text: `${seen.text} It is a private address, so Uptime Kuma may still reach it from its own server.` }
}
