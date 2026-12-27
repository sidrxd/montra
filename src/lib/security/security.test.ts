// Run: node --test src/lib/security/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assess, weaknesses, type ServerScan } from './assess.ts'
import { allows, guestsOf, powersOf, rangeText, strangers, viewDroplets, type DoDroplet, type DoFirewall, type DoRule } from './firewall.ts'
import { clocks, leftText, parseIst, type Incident } from './incident.ts'
import { EMPTY_OUTSIDE, merge, openPorts, type Found, type OpenPort, type OutsideFile } from './outside.ts'
import { PORTS } from './ports.ts'

const found = (o: Record<string, number[]>): Found => new Map(Object.entries(o).map(([ip, open]) => [ip, { name: `n${ip}`, open }]))
const run = (prev: OutsideFile, o: Record<string, number[]>, at: number) => merge(prev, found(o), at - 5, at)

test('outside: the first run is the starting point and announces nothing', () => {
  const r = run(EMPTY_OUTSIDE, { a: [22, 6379], b: [] }, 100)
  assert.equal(r.opened.length, 0)
  assert.deepEqual(r.next.results.a.open, { 22: 100, 6379: 100 })
  assert.equal(r.next.baselineAt, 100)
})

test('outside: a new opening is told once and keeps its first date; closing is recorded', () => {
  const one = run(EMPTY_OUTSIDE, { a: [22], b: [22] }, 100).next
  const two = run(one, { a: [22, 6379], b: [22] }, 200)
  assert.deepEqual(two.opened.map((c) => [c.ip, c.port]), [['a', 6379]])
  const three = run(two.next, { a: [22, 6379], b: [] }, 300)
  assert.equal(three.opened.length, 0)
  assert.equal(three.next.results.a.open[6379], 200)
  assert.deepEqual(three.next.changes.map((c) => [c.kind, c.ip, c.port]), [['closed', 'b', 22], ['opened', 'a', 6379]])
  assert.equal(three.next.untold.length, 1)
})

test('outside: a new address announces only what should never be open', () => {
  const one = run(EMPTY_OUTSIDE, { a: [22] }, 100).next
  assert.deepEqual(run(one, { a: [22], c: [22, 5432] }, 200).opened.map((c) => c.port), [5432])
})

test('outside: a run that saw nothing never erases the last good one', () => {
  const one = run(EMPTY_OUTSIDE, { a: [22], b: [6379] }, 100).next
  const bad = run(one, { a: [], b: [] }, 200)
  assert.deepEqual(bad.next.results, one.results)
  assert.match(bad.next.lastRun!.error!, /could not get out/)
  const many = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`h${i}`, [22]]))
  const base = run(EMPTY_OUTSIDE, many, 100).next
  const half = Object.fromEntries(Object.keys(many).map((k, i) => [k, i < 4 ? [22] : []]))
  assert.match(run(base, half, 200).next.lastRun!.error!, /8 of 12/)
})

test('outside: "expected" ends when the port closes', () => {
  const one = { ...run(EMPTY_OUTSIDE, { a: [22, 8080] }, 100).next, accepted: { 'a:8080': { reason: 'public site', by: 'x', at: 1 } } }
  assert.equal(openPorts(one).find((p) => p.port === 8080)?.accepted?.reason, 'public site')
  assert.deepEqual(run(one, { a: [22] }, 200).next.accepted, {})
})

const droplet = (id: number, tags: string[] = []): DoDroplet => ({ id, name: `d${id}`, status: 'active', tags, networks: { v4: [{ ip_address: '10.0.0.1', type: 'private' }, { ip_address: '1.2.3.4', type: 'public' }], v6: [{ ip_address: '2400:6180::1', type: 'public' }] } })
const fw = (over: Partial<DoFirewall>, rules: DoRule[]): DoFirewall => ({ id: 'f', name: 'f', status: 'succeeded', droplet_ids: [], tags: [], inbound_rules: rules, ...over })
const any = (ports: string, action?: 'allow' | 'deny'): DoRule => ({ protocol: 'tcp', ports, action, sources: { addresses: ['0.0.0.0/0', '::/0'] } })

test('firewall: none means every port; tags attach; a deny beats every allow', () => {
  const [bare, tagged] = viewDroplets([droplet(1), droplet(2, ['web'])], [fw({ tags: ['web'] }, [any('5000-5010'), any('443'), any('5005', 'deny')])])
  assert.equal(rangeText(bare.open), 'every port')
  assert.deepEqual([bare.ips, bare.ips6], [['1.2.3.4'], ['2400:6180::1']])
  assert.equal(rangeText(tagged.open), '443, 5000–5004, 5006–5010')
  assert.equal(allows(tagged, 5005), false)
  assert.equal(allows(tagged, 5006), true)
})

test('firewall: outside addresses with rules of their own', () => {
  const from = (ports: string, ...addresses: string[]): DoRule => ({ protocol: 'tcp', ports, sources: { addresses } })
  const list = guestsOf([droplet(1), droplet(2, ['web'])], [
    fw({ name: 'a', tags: ['web'] }, [from('3306', '9.9.9.9', '10.0.0.0/8', '0.0.0.0/0'), from('5432', '9.9.9.9/32', '7.7.7.7'), from('0', '8.8.8.8')]),
    fw({ name: 'b', droplet_ids: [1] }, [from('22', '8.8.8.8/32'), { ...from('0', '6.6.6.6'), action: 'deny' }]),
    fw({ name: 'unused' }, [from('0', '5.5.5.5')])])
  assert.deepEqual(list, [
    // Every port on the one, only SSH on the other.
    { address: '8.8.8.8', firewalls: ['a', 'b'], wide: ['d2'], narrow: ['d1'], ports: ['22'] },
    { address: '7.7.7.7', firewalls: ['a'], wide: [], narrow: ['d2'], ports: ['5432'] },
    { address: '9.9.9.9', firewalls: ['a'], wide: [], narrow: ['d2'], ports: ['3306', '5432'] }])
  const seen = strangers(list, { servers: { '7.7.7.7': 'ours' }, customers: ['9.9.9.9'] }, { '8.8.8.8': { reason: 'monitoring', by: 'x', at: 1 } })
  assert.deepEqual(seen.map((g) => [g.address, g.customer, Boolean(g.accepted)]), [['9.9.9.9', true, false], ['8.8.8.8', false, true]])
})

test('firewall: limited sources and other protocols do not count as open; "0" is all ports', () => {
  const rules: DoRule[] = [{ protocol: 'tcp', ports: '22', sources: { addresses: ['9.9.9.9'] } }, { ...any('0'), protocol: 'icmp' }, { protocol: 'tcp', ports: '80', sources: {} }]
  assert.deepEqual(viewDroplets([droplet(1)], [fw({ droplet_ids: [1] }, rules)])[0].open, [])
  assert.equal(rangeText(viewDroplets([droplet(1)], [fw({ droplet_ids: [1] }, [any('0')])])[0].open), 'every port')
  assert.deepEqual(viewDroplets([droplet(1)], [fw({ droplet_ids: null, tags: null }, [])])[0].firewalls, [])
})

test('incident clocks: 6 h and 72 h from noticing, stopped by an answer', () => {
  const now = Date.parse('2026-12-24T14:00:00Z')
  const i: Incident = { id: 'x', title: 't', severity: 'critical', servers: [], noticedAt: parseIst('2026-12-24T12:31', now)!, personalData: 'unknown', certIn: 'undecided', board: 'undecided', status: 'open', notes: [], createdAt: 0, createdBy: 'x' }
  const [c, b] = clocks(i, now)
  assert.equal(new Date(c.due).toISOString(), '2026-12-24T13:01:00.000Z')
  assert.equal(c.overdue, true)
  assert.equal(leftText(c.left), '59 min ago')
  assert.equal(b.overdue, false)
  assert.equal(clocks({ ...i, certIn: 'reported', personalData: 'no' }, now).length, 1)
  assert.equal(clocks({ ...i, certIn: 'reported' }, now)[0].overdue, false)
  for (const bad of ['', '2026-13-01T00:00', '2027-01-01T00:00', 'yesterday']) assert.equal(parseIst(bad, now), null)
})

test('ports: each listed once', () => assert.equal(new Set(PORTS.map((p) => p.port)).size, PORTS.length))

const port = (over: Partial<OpenPort>): OpenPort => ({ ip: 'a', name: 's', port: 6379, service: 'Redis', risk: 'never', why: '', since: 0, ...over })
const clean: ServerScan = { os: 'Debian', intrusion: { state: 'none' }, flaws: { system: { critical: 0, high: 9 }, app: { critical: 0, high: 0 }, container: { critical: 0, high: 0 } }, kernel: { version: '6', high: 0, exploited: [], ransom: [] }, exploited: [], hostFirewall: true }

test('assess: ok only when everything that looks has looked', () => {
  assert.equal(assess({ scan: clean, open: [], cloudFirewalls: null, reporting: true }).level, 'ok')
  assert.equal(assess({ scan: clean, open: null, cloudFirewalls: null, reporting: true }).level, 'unknown')
  assert.equal(assess({ open: [], cloudFirewalls: null, reporting: true }).level, 'unknown')
  assert.equal(assess({ scan: { ...clean, kernel: { version: 'odd' } }, open: [], cloudFirewalls: null, reporting: null }).level, 'unknown')
  const none = assess({ open: null, cloudFirewalls: null, reporting: null })
  assert.ok(Object.values(none.layers).every((l) => l.state === null))
})

test('assess: what needs doing now comes first, and "expected" ports are quiet', () => {
  const v = assess({ scan: { ...clean, openCaches: [6379], osUnsupported: true }, open: [port({}), port({ port: 22, service: 'SSH', risk: 'review' })], cloudFirewalls: [], reporting: true })
  assert.equal(v.level, 'act')
  assert.deepEqual(v.issues.map((i) => i.level), ['act', 'act', 'soon', 'soon'])
  assert.equal(assess({ scan: { ...clean, hostFirewall: false }, open: [], cloudFirewalls: [], reporting: true }).level, 'act')
  assert.equal(assess({ scan: clean, open: [port({ accepted: { reason: 'r', by: 'b', at: 1 } })], cloudFirewalls: null, reporting: true }).level, 'ok')
  assert.equal(assess({ scan: { ...clean, intrusion: { state: 'found' } }, open: [], cloudFirewalls: ['f'], reporting: true }).level, 'act')
})

test('assess: never advises restarting a server that holds evidence', () => {
  const v = assess({ scan: { ...clean, intrusion: { state: 'found' }, kernel: { version: '6', exploited: ['K'] } }, open: [], cloudFirewalls: null, reporting: true })
  assert.ok(v.issues.every((i) => !/plan a restart|Install/.test(i.fix)))
})

test('weaknesses: one row per flaw, ransomware first', () => {
  const f = (id: string, ransom = false) => ({ id, title: id, ransom, area: 'app', packages: ['p'], fixed: '1', places: 1 })
  const w = weaknesses({ a: { exploited: [f('X'), f('X')] }, b: { exploited: [f('X')], kernel: { version: '', exploited: ['K'], ransom: ['K'] } }, c: {} })
  assert.deepEqual(w.map((x) => [x.id, x.servers.length]), [['K', 1], ['X', 2]])
})

test('token powers: only a full list of reads counts as read-only', () => {
  const p = (scopes: unknown, expires_in_seconds?: unknown) => powersOf({ scopes, expires_in_seconds }, 1_000)
  assert.deepEqual(p(['account:read', 'droplet:read'], 60), { readOnly: true, beyond: [], endsAt: 61_000 })
  assert.equal(p(['read']).readOnly, true)
  assert.deepEqual(p(['droplet:read', 'droplet:delete']).beyond, ['droplet:delete'])
  assert.equal(p(['read', 'write']).readOnly, false)
  for (const x of [[], undefined, 'read']) assert.equal(p(x).readOnly, null)
  assert.equal(powersOf(null, 0).readOnly, null)
})
