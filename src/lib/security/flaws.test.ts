// Run: node --test src/lib/security/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ServerScan, Snapshot } from './assess.ts'
import { decideFlaws, EMPTY_FLAWS, flawMessage, withFlaws, type FlawFile, type FlawState } from './flaws.ts'

const D = 86_400_000, T = Date.parse('2026-12-26T03:30:00+05:30')
const scan = (...ids: string[]): ServerScan => ({ flaws: { system: { critical: 0, high: ids.length }, app: { critical: 0, high: 0 }, container: { critical: 0, high: 0 } }, exploited: ids.map((id) => ({ id, title: `About ${id}`, ransom: id.endsWith('R'), area: 'system', packages: ['nginx'], fixed: '2', places: 1 })) })
const file = (day: number, servers: Record<string, ServerScan>): FlawFile => ({ version: 1, builtAt: new Date(T + day * D).toISOString(), flawsKnownTo: '', usedByAttackersKnownTo: '', unreadable: [], servers })
const look = (s: FlawState, f: FlawFile | null, day: number) => { const next = decideFlaws(s, f, T + day * D + 60_000); return { next: { ...next, untold: [] }, said: flawMessage(next.untold), kinds: next.changes.slice(0, next.changes.length - s.changes.length).map((c) => c.kind) } }

test('flaws: the first scan is the starting point; a new flaw is told once, one line for all its servers', () => {
  const s = look(EMPTY_FLAWS, file(0, { a: scan('X'), b: scan() }), 0)
  assert.equal(s.said, null)
  const n = look(s.next, file(1, { a: scan('X', 'Y'), b: scan('Y') }), 1)
  assert.deepEqual(n.said!.lines, ['Attackers use Y in nginx. Found on a and b. About Y.'])
  assert.equal(n.said!.summary, 'A new flaw that attackers use, on 2 servers')
  assert.equal(n.said!.urgent, false)
  assert.equal(look(n.next, file(2, { a: scan('X', 'Y'), b: scan('Y') }), 2).said, null)
  assert.equal(look(s.next, file(1, { a: scan('X', 'ZR'), b: scan() }), 1).said!.urgent, true)
})

test('flaws: fixed ones and a first scan are kept, not sent; a server without a list keeps what was known', () => {
  const s = look(EMPTY_FLAWS, file(0, { a: scan('X', 'Y'), b: scan('X') }), 0).next
  const n = look(s, file(1, { a: scan('X'), c: scan('X') }), 1)
  assert.equal(n.said, null)
  assert.deepEqual(n.kinds, ['fixed', 'first'])
  assert.equal(look(n.next, file(2, { a: scan('X'), b: scan('X'), c: scan('X') }), 2).said, null)
})

test('flaws: the same result read again says nothing, and a scan that stands still is told once', () => {
  const f = file(0, { a: scan('X') })
  const s = look(EMPTY_FLAWS, f, 0).next
  assert.equal(look(s, f, 2).said, null)
  const old = look(s, f, 4)
  assert.equal(old.said!.summary, 'The flaw scan stands still')
  assert.equal(look(old.next, f, 5).said, null)
  assert.equal(look(old.next, null, 5).said, null)
})

test('flaws: a scan that runs every day on an old list of flaws is just as blind, and says so once', () => {
  const on = (day: number, feeds: number) => ({ ...file(day, { a: scan('X') }), feedsAt: new Date(T + feeds * D).toISOString() })
  let s = look(EMPTY_FLAWS, on(0, 0), 0).next
  s = look(s, on(3, 0), 2.9).next
  const old = look(s, on(4, 0), 4)
  assert.equal(old.said!.summary, 'The flaw scan stands still')
  assert.equal(look(old.next, on(5, 0), 5).said, null)
  const well = look(old.next, on(6, 6), 6)
  assert.equal(well.said, null)
  assert.equal(look(well.next, on(10, 6), 10).said!.summary, 'The flaw scan stands still')
})

test('flaws: the daily scan joins the other checks, an older one never replaces a newer', () => {
  const base: Snapshot = { version: 1, builtAt: '', at: { intrusion: 'i', settings: 's', flaws: '2026-12-24T19:35:00+05:30' }, servers: { a: { ips: ['1.2.3.4'], ...scan('X') }, z: { ips: ['5.6.7.8'] } } }
  const m = withFlaws(base, file(0, { a: scan('Y') }))!
  assert.deepEqual([m.servers.a.ips, m.servers.a.exploited!.map((f) => f.id), m.servers.z.ips], [['1.2.3.4'], ['Y'], ['5.6.7.8']])
  assert.equal(m.at.intrusion, 'i')
  assert.notEqual(m.at.flaws, base.at.flaws)
  assert.equal(withFlaws(base, file(-9, { a: scan('Y') })), base)
  assert.equal(withFlaws(base, null), base)
})
