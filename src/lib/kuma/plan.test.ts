// Run: node --test src/lib/kuma/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alreadyThere, checkableName, codesFor, defaultNotifications, firstCheck, missingNames, monitorPayload, monitorsOf, parseTarget, type KumaMonitor, type Target } from './plan.ts'

const target = (raw: string): Target => {
  const r = parseTarget(raw)
  assert.ok('target' in r, `${raw}: ${'problem' in r ? r.problem : ''}`)
  return r.target
}
const problem = (raw: string): string => {
  const r = parseTarget(raw)
  assert.ok('problem' in r, `${raw} should have been refused`)
  return r.problem
}

test('host:port is a port check', () => {
  assert.deepEqual(target('203.0.113.21:7114'), { kind: 'port', host: '203.0.113.21', port: 7114 })
  assert.deepEqual(target(' TCP://Ingest.Example.com:5000/ '), { kind: 'port', host: 'ingest.example.com', port: 5000 })
  assert.deepEqual(target('api.example.com:443'), { kind: 'port', host: 'api.example.com', port: 443 })
})

test('a bare name is a web check with the scheme still open', () => {
  assert.deepEqual(target('API.Example.com'), { kind: 'web', url: 'https://api.example.com', host: 'api.example.com', open: true, bare: true })
  assert.deepEqual(target('push_logs.example.net'), { kind: 'web', url: 'https://push_logs.example.net', host: 'push_logs.example.net', open: true, bare: true })
  assert.deepEqual(target('api.example.com/health'), { kind: 'web', url: 'https://api.example.com/health', host: 'api.example.com', open: true, bare: false })
})

test('a full web address is kept as given, without a last slash of its own', () => {
  assert.deepEqual(target('http://metrics.example.com:8428/health?x=1'), { kind: 'web', url: 'http://metrics.example.com:8428/health?x=1', host: 'metrics.example.com:8428', open: false, bare: false })
  assert.deepEqual(target('https://api.example.com/'), { kind: 'web', url: 'https://api.example.com', host: 'api.example.com', open: false, bare: false })
})

test('what cannot be checked is refused with a reason', () => {
  assert.match(problem(''), /Enter an address/)
  for (const own of ['localhost', 'localhost:3001', '127.0.0.1:80', 'http://127.0.0.1:3001/', '0.0.0.0:80', 'app.localhost']) assert.match(problem(own), /Uptime Kuma itself/)
  for (const partial of ['foo', 'a..b.com', '-a.example.com', '*.example.com', 'foo:80']) assert.match(problem(partial), /not a full address/)
  for (const ip of ['300.1.1.1:80', '1.2.3', '128:80']) assert.match(problem(ip), /not a valid IP|not a full address/)
  assert.match(problem('api.example.com:99999'), /1 to 65535/)
  assert.match(problem('api.example.com:0'), /1 to 65535/)
  assert.match(problem('ftp://example.com'), /http:\/\/, https:\/\/ or host:port/)
  assert.match(problem('javascript://example.com/%0aalert(1)'), /http:\/\//)
  assert.match(problem('tcp://example.com'), /needs a port/)
  assert.match(problem('https://user:secret@example.com'), /sign-in out/)
  assert.match(problem('a.example.com b.example.com'), /one at a time/)
})

test('the missing list leaves out what is not a public name', () => {
  for (const yes of ['a.example.com', 'push_logs.example.com', 'x.example.net.in', 'shop.example.xn--p1ai']) assert.ok(checkableName(yes), yes)
  for (const no of ['localhost', '203.0.113.22', '128', 'server_names_hash_bucket_size', '*.example.com', '_', '', '~^www', 'db.internal', 'printer.local']) assert.ok(!checkableName(no), no)
})

test('missing names: once each, with every host, watched ones gone', () => {
  const urls = [
    { host: 'db1', serverName: 'B.example.com' }, { host: 'web2', serverName: 'b.example.com' }, { host: 'db1', serverName: 'b.example.com' },
    { host: 'db1', serverName: 'a.example.com' }, { host: 'db1', serverName: 'seen.example.com' },
    { host: 'db1', serverName: 'localhost' }, { host: 'web2', serverName: 'localhost' }, { host: 'web2', serverName: '203.0.113.22' },
  ]
  assert.deepEqual(missingNames(urls, new Set(['seen.example.com'])), {
    missing: [{ name: 'a.example.com', hosts: ['db1'] }, { name: 'b.example.com', hosts: ['db1', 'web2'] }],
    leftOut: ['203.0.113.22', 'localhost'],
  })
})

const m = (over: Partial<KumaMonitor>): KumaMonitor => ({ id: 1, name: 'x', type: 'http', url: '', hostname: '', port: null, active: true, ...over })

test('an existing monitor is recognised, paused or not', () => {
  const list = [
    m({ id: 1, url: 'https://be-prod.example.com' }),
    m({ id: 2, type: 'keyword', url: 'http://metrics.example.com:8428/health', active: false }),
    m({ id: 3, type: 'port', url: 'https://', hostname: '203.0.113.21', port: 7114 }),
    m({ id: 4, type: 'ping', url: 'https://', hostname: 'ping.example.com' }),
    m({ id: 5, url: 'https://site.example.com/health' }),
  ]
  const found = (raw: string) => alreadyThere(list, target(raw))?.id
  assert.equal(found('be-prod.example.com'), 1)
  assert.equal(found('http://be-prod.example.com/'), 1) // only the scheme and a slash differ
  assert.equal(found('https://be-prod.example.com/other'), undefined)
  assert.equal(found('http://metrics.example.com:8428/health/'), 2)
  assert.equal(found('http://metrics.example.com:9428/health'), undefined) // another port is another service
  assert.equal(found('203.0.113.21:7114'), 3)
  assert.equal(found('203.0.113.21:7115'), undefined)
  assert.equal(found('ping.example.com'), undefined) // a ping says nothing about its website
  assert.equal(found('site.example.com'), 5) // a bare name is covered by any monitor on it
  assert.equal(found('https://site.example.com'), undefined) // the front page, asked for by address, is not
})

test('status codes follow what the address answers today', () => {
  assert.deepEqual(codesFor(200), ['200-299'])
  assert.deepEqual(codesFor(204), ['200-299'])
  assert.deepEqual(codesFor(302), ['200-299', '302'])
  assert.deepEqual(codesFor(404), ['200-299', '404'])
  assert.equal(codesFor(502), null)
  assert.equal(codesFor(521), null)
})

test('the payload matches the monitors already there', () => {
  const web = monitorPayload({ name: 'A', target: { kind: 'web', url: 'https://a.example.com' }, every: 300, codes: ['200-299', '404'], notify: [1], description: 'd' })
  assert.deepEqual(
    [web.type, web.url, web.interval, web.retryInterval, web.maxretries, web.timeout, web.expiryNotification, web.accepted_statuscodes, web.notificationIDList],
    ['http', 'https://a.example.com', 300, 60, 2, 30, true, ['200-299', '404'], { 1: true }],
  )
  assert.equal(monitorPayload({ name: 'A', target: { kind: 'web', url: 'http://a.example.com' }, every: 60, codes: ['200-299'], notify: [], description: '' }).expiryNotification, false)
  const port = monitorPayload({ name: 'P', target: { kind: 'port', host: '203.0.113.21', port: 7114 }, every: 60, codes: [], notify: [1, 4], description: '' })
  assert.deepEqual([port.type, port.hostname, port.port, port.interval, port.notificationIDList, port.accepted_statuscodes], ['port', '203.0.113.21', 7114, 60, { 1: true, 4: true }, ['200-299']])
})

test("Uptime Kuma's lists are read defensively, and no notification secret is kept", () => {
  assert.deepEqual(monitorsOf(null), [])
  assert.deepEqual(monitorsOf({ 3: { id: 3, name: 'P', type: 'port', url: 'https://', hostname: 'h', port: 7114, active: 0 } }), [{ id: 3, name: 'P', type: 'port', url: 'https://', hostname: 'h', port: 7114, active: false }])
  const list = [{ id: 1, name: 'Telegram', isDefault: true, active: true, config: '{"telegramBotToken":"secret"}' }, { id: 2, name: 'Mail', isDefault: false, active: true }, { id: 3, name: 'Old', isDefault: true, active: false }]
  assert.deepEqual(defaultNotifications(list), [{ id: 1, name: 'Telegram' }])
  assert.deepEqual(defaultNotifications('x'), [])
})

test('the first check in words', () => {
  assert.deepEqual(firstCheck({ status: 1, msg: '200 - OK', ping: 120.4 }), { lamp: 'live', text: 'Up in 120 ms' })
  assert.equal(firstCheck({ status: 2, msg: 'connect ECONNREFUSED' }).lamp, 'alarm')
  assert.match(firstCheck({ status: 2, msg: 'connect ECONNREFUSED' }).text, /tries twice more/)
  assert.match(firstCheck({ status: 0, msg: '' }).text, /^Down$/)
})
