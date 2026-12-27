// Run: node --test "src/lib/checks/*.test.ts"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createVerify, generateKeyPairSync } from 'node:crypto'
import { jwtHS256, jwtSigned, sigv4 } from './sign.ts'

// AWS's SigV4 test suite, "get-vanilla" and "get-vanilla-query-order-key-case".
const suite = { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY' }
const t0 = new Date('2015-08-30T12:36:00Z')

test('SigV4: AWS test suite, get-vanilla', () => {
  const h = sigv4({ method: 'GET', url: 'https://example.amazonaws.com/', region: 'us-east-1', service: 'service', creds: suite, now: t0 })
  assert.equal(h.Authorization, 'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31')
  assert.equal(h['x-amz-date'], '20150830T123600Z')
})

test('SigV4: AWS test suite, get-vanilla-query-order-key-case', () => {
  const h = sigv4({ method: 'GET', url: 'https://example.amazonaws.com/?Param2=value2&Param1=value1', region: 'us-east-1', service: 'service', creds: suite, now: t0 })
  assert.equal(h.Authorization, 'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=b97d918cfa904a5beff61c982a1b6f458b799221646efd99d3219ec94cdf2500')
})

// The S3 "GET Object" example from AWS's S3 SigV4 documentation.
test('SigV4: S3 GET Object example', () => {
  const h = sigv4({
    method: 'GET', url: 'https://examplebucket.s3.amazonaws.com/test.txt', region: 'us-east-1', service: 's3',
    creds: { accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' },
    headers: { Range: 'bytes=0-9' }, now: new Date('2013-05-24T00:00:00Z'),
  })
  assert.equal(h.Authorization, 'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41')
  assert.equal(h['x-amz-content-sha256'], 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
})

test('HS256: the jwt.io example', () => {
  const t = jwtHS256({ sub: '1234567890', name: 'John Doe', iat: 1516239022 }, 'your-256-bit-secret')
  assert.equal(t, 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c')
})

test('RS256 and ES256 verify with the matching public key', () => {
  for (const [alg, gen] of [['RS256', () => generateKeyPairSync('rsa', { modulusLength: 2048 })], ['ES256', () => generateKeyPairSync('ec', { namedCurve: 'P-256' })]] as const) {
    const { privateKey, publicKey } = gen()
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
    const jwt = jwtSigned(alg, { iss: 'x', iat: 1 }, pem, { kid: 'K1' })
    const [h, p, s] = jwt.split('.')
    assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url').toString()), { alg, typ: 'JWT', kid: 'K1' })
    const ok = alg === 'RS256'
      ? createVerify('RSA-SHA256').update(`${h}.${p}`).verify(publicKey, Buffer.from(s, 'base64url'))
      : createVerify('SHA256').update(`${h}.${p}`).verify({ key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'))
    assert.ok(ok, `${alg} signature verifies`)
    // A PEM pasted with literal \n (as in a JSON field) still works.
    assert.doesNotThrow(() => jwtSigned(alg, { a: 1 }, pem.replace(/\n/g, '\\n')))
  }
})
