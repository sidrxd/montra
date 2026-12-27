// Run: node --test src/lib/security/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assess } from './assess.ts'
import { decide, isSerious, lookFrom, startWatch, together, viewAgents, type Agent, type Serious } from './warnings.ts'

const M = 60_000
const ev = (id: string, at: number, o: Partial<Serious> = {}): Serious => ({ id, server: 's1', rule: 'r1', title: 'File created', level: 'low', path: '/var/lib/postgresql/.x', at, ...o })
const on = (name: string, lastSeen: number): Agent => ({ name, state: 'watching', lastSeen })
const off = (name: string, lastSeen: number): Agent => ({ name, state: 'silent', lastSeen })
const read = (serious: Serious[], agents: Agent[] = []) => ({ agents, serious, errors: [] })

test('serious: high ones, and files where intruders hide, but not ordinary histories', () => {
  assert.ok(isSerious('high'))
  assert.ok(isSerious('low', '/var/lib/postgresql/.wog'))
  assert.ok(isSerious('low', '/home/ops/.ssh/authorized_keys'))
  assert.ok(isSerious('medium', '/var/spool/cron/crontabs/root'))
  assert.ok(!isSerious('low', '/var/lib/postgresql/.psql_history'))
  assert.ok(!isSerious('low', '/root/.ssh/known_hosts'))
  assert.ok(!isSerious('medium', '/etc/hosts'))
  assert.ok(!isSerious('low'))
})

test('watch: what happened before it started is not news, new things are told once', () => {
  const s = startWatch(100 * M)
  const a = decide(s, read([ev('old', 99 * M), ev('new', 101 * M)]), 103 * M)
  assert.deepEqual(a.message!.lines, ['s1: File created'])
  assert.equal(a.message!.urgent, true)
  const b = decide(a.next, read([ev('new', 101 * M)]), 105 * M)
  assert.equal(b.message, null)
  // The same thing again the same day is not told; another file is.
  assert.equal(decide(b.next, read([ev('n2', 106 * M)]), 107 * M).message, null)
  assert.ok(decide(b.next, read([ev('n3', 106 * M, { path: '/root/.ssh/authorized_keys' })]), 107 * M).message)
})

test('watch: an event that Wazuh judged late is still told', () => {
  let s = startWatch(0)
  s = decide(s, read([]), 100 * M).next
  assert.equal(lookFrom(s), 70 * M)
  assert.ok(decide(s, read([ev('late', 95 * M)]), 102 * M).message)
})

test('watch: a silent agent is told once, after ten minutes, and again after it came back', () => {
  const s = startWatch(0)
  const early = decide(s, read([], [off('a', 95 * M)]), 100 * M)
  assert.equal(early.message, null)
  const late = decide(early.next, read([], [off('a', 95 * M)]), 106 * M)
  assert.match(late.message!.lines[0], /^a: .*silent/)
  assert.equal(late.message!.urgent, false)
  assert.equal(decide(late.next, read([], [off('a', 95 * M)]), 108 * M).message, null)
  const back = decide(late.next, read([], [on('a', 110 * M)]), 110 * M)
  assert.ok(decide(back.next, read([], [off('a', 111 * M)]), 130 * M).message)
})

test('watch: Wazuh not answering is told once after 15 minutes, and nothing is lost meanwhile', () => {
  const bad = { agents: null, serious: null, errors: ['Wazuh did not answer.'] }
  const one = decide(startWatch(0), bad, 10 * M)
  assert.equal(one.message, null)
  const two = decide(one.next, bad, 26 * M)
  assert.equal(two.message!.summary, 'MONTRA cannot read Wazuh')
  const three = decide(two.next, bad, 40 * M)
  assert.equal(three.message, null)
  const back = decide(three.next, read([ev('during', 20 * M)]), 60 * M)
  assert.ok(back.message)
  assert.equal(back.next.failingSince, undefined)
})

test('agents: three states, and an unread Wazuh is unknown, not "not installed"', () => {
  const v = viewAgents([{ name: 'b', status: 'active', lastKeepAlive: '2026-12-24T19:40:26+00:00' }, { name: 'a', status: 'disconnected' }, { name: 'c', status: 'never_connected' }, {}])
  assert.deepEqual(v.map((a) => [a.name, a.state]), [['a', 'silent'], ['b', 'watching'], ['c', 'never']])
  const base = { open: null, cloudFirewalls: null, reporting: null }
  assert.equal(assess({ ...base }).layers.agent.text, 'Not installed')
  assert.deepEqual(assess({ ...base, wazuhRead: false }).layers.agent, { state: null, text: 'Wazuh could not be read' })
  assert.equal(assess({ ...base, agent: v[1] }).layers.agent.state, 'good')
  assert.equal(assess({ ...base, agent: v[0] }).level, 'soon')
  assert.equal(assess({ ...base, agent: v[1], serious: 2 }).issues.length, 1)
})

test('serious: the same rule on one server is one line, with the newest time', () => {
  const e = (id: string, server: string, title: string, at: number, path?: string): Serious => ({ id, server, title, at, path, rule: 'r', level: 'high' })
  const t = together([e('5', 'a', 'Shellshock - 1.2.3.4', 50), e('4', 'b', 'Shellshock - 1.2.3.4', 40), e('3', 'a', 'Shellshock - 1.2.3.4', 30), e('2', 'a', 'File', 20, '/root/.ssh/x'), e('1', 'a', 'File', 10, '/root/.ssh/y')])
  assert.deepEqual(t.map((x) => [x.server, x.count, x.at]), [['a', 2, 50], ['b', 1, 40], ['a', 1, 20], ['a', 1, 10]])
  // The same rule with another command in its title is the same thing; a very long one is cut.
  const two = together([e('2', 'a', `Sudo - ${'x'.repeat(400)}`, 20), e('1', 'a', 'Sudo - crontab', 10)])
  assert.deepEqual([two.length, two[0].count, two[0].title.length], [1, 2, 171])
})
