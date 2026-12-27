// Run: node --test src/lib/security/*.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decideWeb, ELSEWHERE, EMPTY_WEB, testWindow, webMessage, webRows, webRunning, type WebFile, type WebFinding, type WebSite, type WebState } from './websites.ts'

const D = 86_400_000, T = Date.parse('2026-12-27T04:30:00+05:30')
const site = (x: Partial<WebSite> = {}): WebSite => ({ server: 's1', ip: '1.2.3.4', scheme: 'https', code: 200, certEnds: new Date(T + 80 * D).toISOString(), ...x })
const env = (name: string, x: Partial<WebFinding> = {}): WebFinding => ({ site: name, server: 's1', rule: 'laravel-env', title: 'Laravel - Sensitive Information Disclosure', severity: 'high', kind: 'settings', paths: ['/.env'], ...x })
const panel = (name: string) => env(name, { rule: 'grafana-detect', title: 'Grafana Login Panel - Detect', severity: 'info', kind: 'login', paths: ['/login'] })
const file = (week: number, sites: Record<string, WebSite>, findings: WebFinding[] = [], notTested: WebFile['notTested'] = {}): WebFile =>
  ({ version: 1, startedAt: new Date(T + week * 7 * D - 2 * 3_600_000).toISOString(), finishedAt: new Date(T + week * 7 * D).toISOString(), rules: 'v1', rulesUsed: 1, requests: 1, sites, notTested, findings })
const look = (s: WebState, f: WebFile | null, week: number, days = 0) => {
  const next = decideWeb(s, f, T + week * 7 * D + days * D + 60_000)
  return { next: { ...next, untold: [] }, said: webMessage(next.untold), kinds: next.changes.slice(0, next.changes.length - s.changes.length).map((c) => c.kind) }
}

test('websites: the first test is the starting point; later only what is new is said, the worst first', () => {
  const first = look(EMPTY_WEB, file(0, { a: site(), b: site() }, [env('a')]), 0)
  assert.equal(first.said, null)
  const n = look(first.next, file(1, { a: site(), b: site() }, [env('a'), panel('a'), env('b', { severity: 'low', kind: 'log', rule: 'access-log', title: 'Access log', paths: ['/logs/access.log'] }), env('b')]), 1)
  assert.equal(n.said!.summary, '2 new weak points on b')
  assert.equal(n.said!.urgent, true)
  assert.deepEqual(n.said!.lines, ['b: settings anyone can read (Laravel - Sensitive Information Disclosure, at /.env).', 'b: a log anyone can read (Access log, at /logs/access.log).'])
  assert.ok(!n.said!.lines.join().includes('://'))
  assert.deepEqual(n.kinds, ['found', 'found', 'found'])
  assert.equal(look(n.next, file(2, { a: site(), b: site() }, [env('a'), env('b')]), 2).said, null)
})

test('websites: one open address found by several rules is one weak point, under its worst name', () => {
  const metrics = (rule: string, severity: string) => env('a', { rule, severity, kind: 'open', paths: ['/metrics'] })
  const front = (rule: string) => env('a', { rule, severity: 'info', kind: 'login', paths: ['/'] })
  const rows = webRows(file(0, { a: site() }, [metrics('grafana-metrics', 'low'), metrics('kubernetes-metrics', 'medium'), metrics('postgres-metrics', 'low'), front('x-login'), front('y-login')]), EMPTY_WEB)
  assert.deepEqual(rows.map((r) => r.rule), ['kubernetes-metrics', 'x-login', 'y-login'])
})

test('websites: solved ones are kept, a site that was silent is not called solved', () => {
  const s = look(EMPTY_WEB, file(0, { a: site(), b: site({ alsoAs: ['c'] }) }, [env('a'), env('b')]), 0).next
  const n = look(s, file(1, { b: site() }, [], { a: { why: 'does not answer' } }), 1)
  assert.deepEqual(n.next.changes.map((c) => [c.kind, c.site]), [['gone', 'b']])
  assert.equal(n.said, null)
  assert.equal(look(n.next, file(2, { a: site(), b: site() }, [env('a')]), 2).said, null)
})

test('websites: "expected" ends when the finding goes away', () => {
  const s = look(EMPTY_WEB, file(0, { a: site() }, [env('a')]), 0).next
  const marked = { ...s, accepted: { 'a|laravel-env': { reason: 'A test file', by: 'x', at: T } } }
  assert.ok(webRows(file(0, { a: site() }, [env('a')]), marked)[0].accepted)
  const n = look(marked, file(1, { a: site() }), 1).next
  assert.deepEqual(n.accepted, {})
  assert.equal(look(n, file(2, { a: site() }, [env('a')]), 2).said!.lines.length, 1)
})

test('websites: certificates, no encryption and unknown addresses become findings of their own', () => {
  const f = file(0, { a: site({ cert: 'expired', certEnds: undefined, alsoAs: ['b'], alsoCert: { b: 'name' } }), c: site({ scheme: 'http', certEnds: undefined }), d: site({ certEnds: new Date(T + 5 * D).toISOString() }) }, [],
    { e: { why: ELSEWHERE, ips: ['9.9.9.9'] }, f: { why: 'behind Cloudflare', ips: ['104.16.0.1'] } })
  const rows = webRows(f, EMPTY_WEB)
  assert.deepEqual(rows.map((r) => [r.site, r.kind, r.verdict]), [['a', 'cert', 'look'], ['b', 'cert', 'look'], ['c', 'plain', 'look'], ['d', 'cert', 'look'], ['e', 'elsewhere', 'look']])
  assert.equal(rows[3].what, 'The certificate ends on 1 Jan and has not been renewed')
  assert.equal(rows[4].title, '9.9.9.9')
  // Another address is another question, even for the same name.
  const s = look(EMPTY_WEB, f, 0).next
  assert.deepEqual(look(s, { ...f, finishedAt: new Date(T + 7 * D).toISOString(), notTested: { e: { why: ELSEWHERE, ips: ['8.8.8.8'] } } }, 1).kinds, ['found', 'gone'])
})

test('websites: links lead to the page that was found, sign-in pages are only noted', () => {
  const r = webRows(file(0, { a: site() }, [panel('a')]), EMPTY_WEB)[0]
  assert.deepEqual(r.links, [{ text: '/login', href: 'https://a/login' }])
  assert.equal(r.verdict, 'public')
  assert.equal(r.title, 'Grafana Login Panel')
})

test('websites: a test that stopped coming is said once', () => {
  const s = look(EMPTY_WEB, file(0, { a: site() }), 0).next
  const n = look(s, file(0, { a: site() }), 0, 10)
  assert.equal(n.said!.summary, 'The website test stands still')
  assert.equal(look(n.next, file(0, { a: site() }), 0, 11).said, null)
  assert.equal(look(n.next, file(2, { a: site() }), 2).next.staleTold, undefined)
})

test('websites: the time our own test was asking', () => {
  const run = { startedAt: new Date(T).toISOString(), agent: 'x' }
  assert.equal(webRunning(run, T + 60_000), true)
  assert.deepEqual(testWindow(run, T + 3_600_000), [T - 60_000, T + 3_660_000])
  assert.equal(webRunning(run, T + D), false)
  assert.ok(testWindow(run, T + D)[1] < T + 6 * 3_600_000)
  assert.deepEqual(testWindow({ ...run, endedAt: new Date(T + 7_200_000).toISOString() }, T + D), [T - 60_000, T + 7_260_000])
  assert.equal(webRunning({ ...run, endedAt: run.startedAt }, T + 1), false)
})
