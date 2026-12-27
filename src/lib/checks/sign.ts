/**
 * Request signing on Node's own crypto: AWS SigV4, and HS256 / RS256 / ES256 JWTs.
 * Pure (no server-only), so it is tested against AWS's published examples.
 */
import { createHash, createHmac, createPrivateKey, createSign } from 'node:crypto'

export const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url')
const sha256hex = (d: string | Uint8Array) => createHash('sha256').update(d).digest('hex')
const hmac = (key: Buffer | string, data: string) => createHmac('sha256', key).update(data).digest()

export const basic = (user: string, pass: string) => `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`

export interface AwsCreds { accessKeyId: string; secretAccessKey: string; sessionToken?: string }

// RFC 3986 unreserved characters stay; everything else is percent-encoded, uppercase hex.
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)

/**
 * AWS Signature Version 4 (AWS, DigitalOcean Spaces, Cloudflare R2, any S3-compatible store).
 * Returns the headers to send, without Host (fetch sets it). S3 requests also carry
 * x-amz-content-sha256, as S3 requires; other services sign only what they are given.
 */
export function sigv4(o: { method: string; url: string; region: string; service: string; creds: AwsCreds; headers?: Record<string, string>; body?: string | Uint8Array; now?: Date }): Record<string, string> {
  const u = new URL(o.url)
  const amzDate = (o.now ?? new Date()).toISOString().replace(/[:-]|\.\d{3}/g, '') // 20261216T070000Z
  const date = amzDate.slice(0, 8)
  const payloadHash = sha256hex(o.body ?? '')
  const headers: Record<string, string> = { ...(o.headers ?? {}), host: u.host, 'x-amz-date': amzDate }
  if (o.service === 's3') headers['x-amz-content-sha256'] = payloadHash
  if (o.creds.sessionToken) headers['x-amz-security-token'] = o.creds.sessionToken
  const lower: Record<string, string> = {}
  for (const [k, v] of Object.entries(headers)) lower[k.toLowerCase()] = v.trim().replace(/\s+/g, ' ')
  const names = Object.keys(lower).sort()
  const signedHeaders = names.join(';')
  // S3 encodes each path segment once; every other service encodes the already-encoded path again.
  const segs = u.pathname.split('/').map((seg) => enc(decodeURIComponent(seg)))
  const path = (o.service === 's3' ? segs : segs.map(enc)).join('/') || '/'
  const query = [...u.searchParams.entries()].map(([k, v]) => [enc(k), enc(v)] as const)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`).join('&')
  const canonical = [o.method.toUpperCase(), path, query, names.map((k) => `${k}:${lower[k]}\n`).join(''), signedHeaders, payloadHash].join('\n')
  const scope = `${date}/${o.region}/${o.service}/aws4_request`
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256hex(canonical)].join('\n')
  const kSigning = hmac(hmac(hmac(hmac(`AWS4${o.creds.secretAccessKey}`, date), o.region), o.service), 'aws4_request')
  const signature = createHmac('sha256', kSigning).update(toSign).digest('hex')
  const out: Record<string, string> = { ...headers, Authorization: `AWS4-HMAC-SHA256 Credential=${o.creds.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}` }
  delete out.host
  return out
}

export function jwtHS256(payload: Record<string, unknown>, secret: string, header: Record<string, unknown> = {}): string {
  const h = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT', ...header }))
  const p = b64url(JSON.stringify(payload))
  return `${h}.${p}.${b64url(createHmac('sha256', secret).update(`${h}.${p}`).digest())}`
}

/** RS256 or ES256 with a PEM private key (a Google service account, an APNs .p8 key). */
export function jwtSigned(alg: 'RS256' | 'ES256', payload: Record<string, unknown>, pem: string, header: Record<string, unknown> = {}): string {
  const h = b64url(JSON.stringify({ alg, typ: 'JWT', ...header }))
  const p = b64url(JSON.stringify(payload))
  const key = createPrivateKey(pem.replace(/\\n/g, '\n'))
  const sig = alg === 'RS256'
    ? createSign('RSA-SHA256').update(`${h}.${p}`).sign(key)
    : createSign('SHA256').update(`${h}.${p}`).sign({ key, dsaEncoding: 'ieee-p1363' })
  return `${h}.${p}.${b64url(sig)}`
}
