import 'server-only'
import { connect } from 'node:tls'
import { resolve as dnsResolve } from 'node:dns/promises'
import { addressProblem, pick } from '../http'
import { byError, daysUntil, passOrSlow } from '../judge'
import { COMMON_FIELDS, unexpected, type Template } from '../template'
import type { Outcome } from '../types'

const HTTP_STATUS = /^[1-5]\d\d$/

export const GENERIC: Template[] = [
  {
    id: 'generic-http', name: 'HTTP endpoint', provider: 'Any', category: 'generic',
    what: 'One request to an address you give; passes on the status you expect and, optionally, a JSON field value.',
    docs: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Status', verified: 'live', tier: 'free',
    defaultSchedule: { kind: 'every', minutes: 15 },
    fields: [
      { key: 'url', label: 'Address', required: true, placeholder: 'https://api.example.com/health' },
      { key: 'method', label: 'Method', options: ['GET', 'HEAD', 'POST'], placeholder: 'GET' },
      { key: 'headerName', label: 'Header name (for a key)', placeholder: 'Authorization' },
      { key: 'headerValue', label: 'Header value', secret: true, placeholder: 'Bearer …' },
      { key: 'body', label: 'Body (POST)', multiline: true },
      { key: 'expectStatus', label: 'Expected status', placeholder: '200', pattern: { re: HTTP_STATUS, says: 'A three-digit HTTP status.' } },
      { key: 'jsonPath', label: 'JSON field to test', placeholder: 'status', hint: 'Dotted path, e.g. data.status or items.0.id.' },
      { key: 'jsonEquals', label: 'It must equal', placeholder: 'ok', hint: 'Leave blank to only require that the field exists.' },
      ...COMMON_FIELDS,
    ],
    async run(ctx) {
      const url = ctx.v('url')
      const a = await addressProblem(url)
      if (a.problem) return { status: 'fail', kind: 'config', reason: a.problem, ms: 0 }
      const method = (ctx.v('method') || 'GET').toUpperCase()
      const expect = Number(ctx.v('expectStatus') || 200)
      const headers: Record<string, string> = {}
      if (ctx.v('headerName') && ctx.v('headerValue')) headers[ctx.v('headerName')] = ctx.v('headerValue')
      if (method === 'POST' && ctx.v('body')) headers['Content-Type'] ??= 'application/json'
      const t0 = performance.now()
      let r
      try {
        r = await ctx.call({ method, url, headers, body: method === 'POST' ? ctx.v('body') : undefined })
      } catch (e) {
        return byError(e, Math.round(performance.now() - t0))
      }
      if (r.http !== expect) {
        const kind = r.http === 401 || r.http === 403 ? 'key' : r.http === 402 ? 'billing' : r.http === 429 ? 'quota' : r.http >= 500 ? 'provider' : 'unexpected'
        return { status: 'fail', kind, reason: `Answered ${r.http}, expected ${expect}.`, http: r.http, ms: r.ms, excerpt: r.text.slice(0, 400) }
      }
      const path = ctx.v('jsonPath')
      if (path) {
        const got = pick(r.json, path)
        if (got === undefined) return { ...unexpected(`The answer has no field ${path}.`), http: r.http, ms: r.ms, excerpt: r.text.slice(0, 400) }
        const want = ctx.v('jsonEquals')
        if (want && String(got) !== want) return { ...unexpected(`${path} is "${String(got).slice(0, 60)}", expected "${want}".`), http: r.http, ms: r.ms, excerpt: r.text.slice(0, 400) }
      }
      const note = a.private ? ' (a private address)' : ''
      return passOrSlow(`Answered ${r.http}${path ? `, ${path} as expected` : ''}${note}.`, r.http, r.ms, ctx.warnMs)
    },
  },
  {
    id: 'generic-tls', name: 'TLS certificate', provider: 'Any', category: 'generic',
    what: 'Opens a TLS connection and reads the certificate: the chain must be trusted and it must not expire soon.',
    docs: 'https://nodejs.org/api/tls.html#tlsconnectoptions-callback', verified: 'live', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [
      { key: 'host', label: 'Host name', required: true, placeholder: 'montra.example.com', pattern: { re: /^[a-z0-9.-]+$/i, says: 'Only the host name, without https:// or a path.' } },
      { key: 'port', label: 'Port', placeholder: '443', pattern: { re: /^\d{1,5}$/, says: 'A port number.' } },
      { key: 'warnDays', label: 'Warn when fewer days left than', placeholder: '14', pattern: { re: /^\d{1,3}$/, says: 'A number of days.' } },
      ...COMMON_FIELDS,
    ],
    async run(ctx) {
      const host = ctx.v('host')
      const port = Number(ctx.v('port') || 443)
      const warnDays = ctx.n('warnDays') ?? 14
      const t0 = performance.now()
      const got = await new Promise<{ ok: boolean; error?: string; validTo?: number; issuer?: string } | Error>((done) => {
        const s = connect({ host, port, servername: host, timeout: 10_000, rejectUnauthorized: false }, () => {
          const c = s.getPeerCertificate()
          const out = { ok: s.authorized, error: s.authorizationError ? String(s.authorizationError) : undefined, validTo: c?.valid_to ? Date.parse(c.valid_to) : undefined, issuer: (c?.issuer as { O?: string; CN?: string } | undefined)?.O ?? (c?.issuer as { CN?: string } | undefined)?.CN }
          s.end()
          done(out)
        })
        s.on('timeout', () => { s.destroy(); const e = new Error('timeout'); e.name = 'TimeoutError'; done(e) })
        s.on('error', (e) => done(e))
      })
      const ms = Math.round(performance.now() - t0)
      if (got instanceof Error) return byError(got, ms)
      if (!got.validTo) return { status: 'fail', kind: 'tls', reason: 'No certificate was presented.', ms }
      const days = daysUntil(got.validTo, ctx.now)
      const value = { label: 'Days to expiry', n: days, unit: 'days' }
      if (days < 0) return { status: 'fail', kind: 'tls', reason: `The certificate expired ${-days} day(s) ago.`, ms, value }
      if (!got.ok) return { status: 'fail', kind: 'tls', reason: `The certificate is not trusted: ${got.error ?? 'unknown reason'}.`, ms, value }
      const until = new Date(got.validTo).toISOString().slice(0, 10)
      if (days < warnDays) return { status: 'warn', kind: 'expiring', reason: `The certificate expires in ${days} day(s), on ${until}.`, ms, value }
      return { ...passOrSlow(`Trusted certificate${got.issuer ? ` from ${got.issuer}` : ''}, valid until ${until} (${days} days).`, undefined, ms, ctx.warnMs), value }
    },
  },
  {
    id: 'generic-dns', name: 'DNS name', provider: 'Any', category: 'generic',
    what: 'Resolves a name; passes when it has records of the type you choose, optionally containing a value.',
    docs: 'https://nodejs.org/api/dns.html#dnspromisesresolvehostname-rrtype', verified: 'live', tier: 'free',
    defaultSchedule: { kind: 'every', minutes: 60 },
    fields: [
      { key: 'name', label: 'Name', required: true, placeholder: 'api.example.net.in', pattern: { re: /^[a-z0-9._-]+$/i, says: 'A DNS name.' } },
      { key: 'type', label: 'Record type', options: ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS'], placeholder: 'A' },
      { key: 'contains', label: 'An answer must contain', placeholder: '159.89.' },
      ...COMMON_FIELDS,
    ],
    async run(ctx): Promise<Outcome> {
      const type = ctx.v('type') || 'A'
      const t0 = performance.now()
      let answers: string[]
      try {
        const raw = await dnsResolve(ctx.v('name'), type) as unknown[]
        answers = raw.map((x) => (typeof x === 'string' ? x : Array.isArray(x) ? x.join('') : (x as { exchange?: string }).exchange ?? JSON.stringify(x)))
      } catch (e) {
        const ms = Math.round(performance.now() - t0)
        const code = (e as { code?: string }).code
        if (code === 'ENODATA' || code === 'ENOTFOUND') return { status: 'fail', kind: 'unexpected', reason: `${ctx.v('name')} has no ${type} records.`, ms }
        return byError(e, ms)
      }
      const ms = Math.round(performance.now() - t0)
      const want = ctx.v('contains')
      if (want && !answers.some((a) => a.includes(want))) return { status: 'fail', kind: 'unexpected', reason: `No ${type} answer contains "${want}" (got ${answers.slice(0, 3).join(', ')}).`, ms }
      return passOrSlow(`${answers.length} ${type} record(s): ${answers.slice(0, 3).join(', ')}.`, undefined, ms, ctx.warnMs)
    },
  },
]
