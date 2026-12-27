// Run: node --test src/lib/checks/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { byError, byStatus, lowOr, passOrSlow, scrub } from './judge.ts'

test('HTTP status decides key, billing, quota, provider and request failures', () => {
  assert.equal(byStatus(401, 10)?.kind, 'key')
  assert.equal(byStatus(403, 10)?.kind, 'key')
  assert.equal(byStatus(402, 10)?.kind, 'billing')
  assert.equal(byStatus(429, 10)?.kind, 'quota')
  assert.equal(byStatus(503, 10)?.kind, 'provider')
  assert.equal(byStatus(404, 10)?.kind, 'request')
  assert.equal(byStatus(200, 10), null)
  assert.equal(byStatus(204, 10), null)
  assert.equal(byStatus(401, 10)?.status, 'fail')
})

test('network errors', () => {
  assert.equal(byError(Object.assign(new Error('x'), { name: 'TimeoutError' }), 10_000).kind, 'timeout')
  assert.equal(byError({ cause: { code: 'ENOTFOUND' } }, 5).kind, 'unreachable')
  assert.equal(byError({ cause: { code: 'ECONNREFUSED' } }, 5).reason, 'The connection was refused.')
  assert.equal(byError({ cause: { code: 'CERT_HAS_EXPIRED', message: 'certificate has expired' } }, 5).kind, 'tls')
  assert.equal(byError({ cause: { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' } }, 5).kind, 'tls')
})

test('slow passes warn; fast passes pass', () => {
  assert.equal(passOrSlow('OK.', 200, 100).status, 'pass')
  const slow = passOrSlow('OK.', 200, 4200)
  assert.equal(slow.status, 'warn')
  assert.equal(slow.kind, 'slow')
  assert.equal(passOrSlow('OK.', 200, 4200, 5000).status, 'pass')
})

test('balances under a threshold warn, at zero fail, with no threshold only record', () => {
  const ok = passOrSlow('OK.', 200, 100)
  assert.equal(lowOr(ok, 500, 100, 'Balance').status, 'pass')
  assert.equal(lowOr(ok, 50, 100, 'Balance').status, 'warn')
  assert.equal(lowOr(ok, 0, 100, 'Balance').kind, 'billing')
  assert.equal(lowOr(ok, 0, null, 'Balance').status, 'pass')
  assert.deepEqual(lowOr(ok, 50, null, 'Balance', 'INR').value, { label: 'Balance', n: 50, unit: 'INR' })
})

test('scrub removes secrets, their encodings and bearer tokens', () => {
  const secret = 'sk_live_51ABCdef/+=xyz'
  const text = `error for key ${secret} (${encodeURIComponent(secret)}) ${Buffer.from(secret).toString('base64')} Authorization: Bearer abcdefghijklmnop1234`
  const out = scrub(text, [secret])
  assert.ok(!out.includes(secret))
  assert.ok(!out.includes(encodeURIComponent(secret)))
  assert.ok(!out.includes(Buffer.from(secret).toString('base64')))
  assert.ok(!out.includes('abcdefghijklmnop1234'))
  assert.ok(out.length <= 200)
})
