// Run: node --test src/lib/auth/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { base32, codeAt, matchStep, newRecoveryCodes, normalizeRecovery, otpauthUri, stepAt, unbase32 } from './totp.ts'

const RFC = base32(Buffer.from('12345678901234567890'))

test('RFC 6238 appendix B, SHA-1', () => {
  const at: Array<[number, string]> = [[59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'], [1234567890, '89005924'], [2000000000, '69279037'], [20000000000, '65353130']]
  for (const [t, want] of at) assert.equal(codeAt(RFC, stepAt(t * 1000), 8), want)
})

test('base32 round trip, every length', () => {
  assert.equal(RFC, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ')
  for (let n = 1; n < 24; n++) { const b = Buffer.from(Array.from({ length: n }, (_, i) => (i * 37 + n) & 255)); assert.deepEqual(unbase32(base32(b)), b) }
})

test('one step of drift, no more, and never the same code twice', () => {
  const now = 1_800_000_000_000, s = stepAt(now)
  for (const d of [-1, 0, 1]) assert.equal(matchStep(RFC, codeAt(RFC, s + d), now), s + d)
  for (const d of [-2, 2]) assert.equal(matchStep(RFC, codeAt(RFC, s + d), now), null)
  assert.equal(matchStep(RFC, codeAt(RFC, s), now, s), null)
  assert.equal(matchStep(RFC, ` ${codeAt(RFC, s).slice(0, 3)} ${codeAt(RFC, s).slice(3)} `, now), s)
  for (const bad of ['', '12345', '1234567', 'abcdef']) assert.equal(matchStep(RFC, bad, now), null)
})

test('recovery codes are distinct and read back however they are typed', () => {
  const c = newRecoveryCodes()
  assert.equal(new Set(c).size, 8)
  for (const x of c) { assert.match(x, /^[a-z2-7]{5}-[a-z2-7]{5}$/); assert.equal(normalizeRecovery(` ${x.toUpperCase().replace('-', ' ')}`), x.replace('-', '')) }
  assert.match(otpauthUri('ABC', 'sid.x'), /^otpauth:\/\/totp\/MONTRA:sid\.x\?secret=ABC&issuer=MONTRA$/)
})
