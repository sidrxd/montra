// Run: node --test src/lib/security/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cloudMessage, decideCloud, EMPTY_CLOUD, sentence, toAsk, type CloudReading, type CloudState } from './cloud.ts'
import { viewDroplets, type DoDroplet, type DoFirewall, type DropletView } from './firewall.ts'

const M = 60_000, H = 60 * M, D = 24 * H
const drop = (id: number, o: Partial<DropletView> = {}): DropletView => ({ id, name: `d${id}`, region: 'blr1', ips: [`10.0.0.${id}`], ips6: [], on: true, firewalls: ['web'], node: false, open: [[443, 443]], ...o })
const bare = { firewalls: [], open: [[1, 65535]] as [number, number][] }
const mysql = { open: [[443, 443], [3306, 3306]] as [number, number][] }
const read = (droplets: DropletView[], o: Partial<CloudReading> = {}): CloudReading => ({ droplets, ...o })
/** One look: what is remembered, and what would be sent. */
const look = (s: CloudState, r: CloudReading, now: number) => { const next = decideCloud(s, r, now); return { next: { ...next, untold: [] }, said: cloudMessage(next.untold), kinds: next.changes.slice(0, next.changes.length - s.changes.length).map((c) => c.kind) } }
const begin = (...d: DropletView[]) => look(EMPTY_CLOUD, read(d), M).next

test('cloud: the first reading is the starting point and says nothing', () => {
  const a = look(EMPTY_CLOUD, read([drop(1, bare), drop(2, mysql)]), M)
  assert.equal(a.said, null)
  assert.equal(a.next.since, M)
  assert.equal(look(a.next, read([drop(1, bare), drop(2, mysql)]), 2 * M).said, null)
})

test('cloud: a new droplet is told once; without a firewall it is urgent', () => {
  const s = begin(drop(1))
  const a = look(s, read([drop(1), drop(2, bare)]), 2 * M)
  assert.equal(a.said!.urgent, true)
  assert.equal(a.said!.summary, 'New droplet: d2, without a firewall')
  assert.match(a.said!.lines[0], /d2 \(10\.0\.0\.2\).*every port is open/)
  assert.equal(look(a.next, read([drop(1), drop(2, bare)]), 3 * M).said, null)
  const calm = look(s, read([drop(1), drop(2)]), 2 * M)
  assert.equal(calm.said!.urgent, false)
  assert.equal(look(s, read([drop(1), drop(2, mysql)]), 2 * M).said!.urgent, true)
})

test('cloud: the Kubernetes cluster growing and shrinking is kept, not sent, unless a machine has no firewall', () => {
  const s = begin(drop(1))
  const up = look(s, read([drop(1), drop(2, { node: true })]), 2 * M)
  assert.deepEqual([up.said, up.kinds], [null, ['new']])
  const down = look(up.next, read([drop(1)]), 3 * M)
  assert.deepEqual([down.said, down.kinds], [null, ['gone']])
  assert.ok(look(s, read([drop(1), drop(2, { node: true, ...bare })]), 2 * M).said!.urgent)
})

test('cloud: losing the firewall is urgent, getting one is only kept', () => {
  const a = look(begin(drop(1), drop(2)), read([drop(1, bare), drop(2)]), 2 * M)
  assert.equal(a.said!.summary, 'd1 lost its firewall')
  assert.equal(a.said!.urgent, true)
  const b = look(a.next, read([drop(1), drop(2)]), 3 * M)
  assert.deepEqual([b.said, b.kinds], [null, ['guarded']])
})

test('cloud: one rule on three droplets is one line; closing it is kept', () => {
  const three = [1, 2, 3].map((i) => drop(i)), open = [1, 2, 3].map((i) => drop(i, mysql))
  const a = look(begin(...three), read(open), 2 * M)
  assert.deepEqual(a.said!.lines, ['The firewall now lets everyone through to MySQL (3306) on d1, d2 and d3.'])
  const b = look(a.next, read(three), 3 * M)
  assert.deepEqual([b.said, b.kinds], [null, ['closed']])
})

test('cloud: a port MONTRA newly calls risky is not a change in DigitalOcean', () => {
  const s = begin(drop(1, mysql))
  const older: CloudState = { ...s, ports: s.ports.filter((p) => p !== 3306), droplets: { 1: { ...s.droplets[1], risky: [] } } }
  assert.equal(look(older, read([drop(1, mysql)]), 2 * M).said, null)
})

test('cloud: everything gone at once needs a second look', () => {
  const all = [1, 2, 3, 4, 5, 6].map((i) => drop(i))
  const s = begin(...all)
  const one = look(s, read([]), 2 * M)
  assert.equal(one.said, null)
  assert.equal(look(one.next, read(all), 3 * M).said, null)
  assert.equal(look(one.next, read([]), 3 * M).said!.lines.length, 6)
  const none = look(look(s, read(all.map((d) => ({ ...d, ...bare }))), 2 * M).next, read(all.map((d) => ({ ...d, ...bare }))), 3 * M)
  assert.equal(none.said!.lines.length, 1)
})

test('cloud: not readable is told once after an hour, and nothing is lost meanwhile', () => {
  const bad = { droplets: null, error: 'DigitalOcean did not answer.' }
  const a = look(begin(drop(1)), bad, 2 * M)
  assert.equal(a.said, null)
  const b = look(a.next, bad, 63 * M)
  assert.equal(b.said!.summary, 'MONTRA cannot read DigitalOcean')
  const c = look(b.next, bad, 3 * H)
  assert.equal(c.said, null)
  const back = look(c.next, read([drop(1), drop(2)]), 4 * H)
  assert.equal(back.said!.summary, 'New droplet: d2')
  assert.equal(back.next.failingSince, undefined)
})

test('cloud: a message that could not be sent stays due for a day', () => {
  const s = decideCloud(begin(drop(1)), read([drop(1), drop(2)]), 2 * M)
  assert.equal(s.untold.length, 1)
  assert.equal(decideCloud(s, read([drop(1), drop(2)]), 3 * M).untold.length, 1)
  assert.equal(decideCloud(s, read([drop(1), drop(2)]), 2 * D).untold.length, 0)
})

test('cloud: a day later MONTRA asks once whether anyone watches the new droplet', () => {
  const both = [drop(1), drop(2)]
  const s = look(begin(drop(1)), read(both), 2 * M).next
  assert.equal(toAsk(s, 3 * H), false)
  assert.equal(toAsk(s, 25 * H), true)
  const unread = look(s, read(both, { watched: () => null }), 25 * H)
  assert.equal(unread.said, null)
  assert.equal(toAsk(unread.next, 26 * H), true)
  const no = look(s, read(both, { watched: () => ({ teleport: false, wazuh: false }) }), 25 * H)
  assert.deepEqual(no.said!.lines, ['d2 was created a day ago and still is not in Teleport and has no Wazuh agent.'])
  assert.equal(toAsk(no.next, 26 * H), false)
  assert.equal(look(s, read(both, { watched: () => ({ teleport: true, wazuh: null }) }), 25 * H).said, null)
})

test('cloud: the end of the key is told 14 and 3 days before, once each, and a new key starts over', () => {
  const end = 30 * D
  const at = (s: CloudState, day: number, endsAt = end) => look(s, read([drop(1)], { keyEndsAt: endsAt + day * 1000 }), day * D)
  let r = at(begin(drop(1)), 10)
  assert.equal(r.said, null)
  r = at(r.next, 17)
  assert.match(r.said!.lines[0], /ends on/)
  r = at(r.next, 18)
  assert.equal(r.said, null)
  r = at(r.next, 28)
  assert.ok(r.said)
  assert.equal(at(r.next, 29).said, null)
  const renewed = at(r.next, 29, 120 * D)
  assert.equal(renewed.said, null)
  assert.ok(at(renewed.next, 107, 120 * D).said)
})

test('cloud: Kubernetes machines are known by their tag', () => {
  const d = (tags: string[]): DoDroplet => ({ id: 1, name: 'x', status: 'active', tags })
  assert.equal(viewDroplets([d(['k8s', 'k8s:worker'])], [] as DoFirewall[])[0].node, true)
  assert.equal(viewDroplets([d(['web'])], [])[0].node, false)
})

test('cloud: long lists stay short', () => {
  const names = Array.from({ length: 9 }, (_, i) => `s${i}`)
  assert.equal(sentence({ at: 0, kind: 'bare', names }), 's0, s1, s2, s3, s4 and 4 more have no firewall any more, so every port is open to the internet.')
})
