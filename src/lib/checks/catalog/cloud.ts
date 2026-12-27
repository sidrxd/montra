import 'server-only'
import { randomBytes } from 'node:crypto'
import { googleToken, parseServiceAccount, sigv4 } from '../auth'
import { byError, byStatus, daysUntil, passOrSlow } from '../judge'
import { COMMON_FIELDS, has, httpCheck, keyBad, unexpected, type RunCtx, type Template } from '../template'
import type { Outcome } from '../types'

const AWS_KEYS = [
  { key: 'accessKeyId', label: 'Access key ID', required: true, pattern: { re: /^[A-Z0-9]{16,128}$/, says: 'An access key ID is capital letters and digits (AKIA…).' } },
  { key: 'secretAccessKey', label: 'Secret access key', secret: true, required: true },
] as const

async function saBearer(ctx: RunCtx, scope: string): Promise<{ token?: string; projectId?: string; fail?: Outcome }> {
  const { sa, problem } = parseServiceAccount(ctx.v('serviceAccount'))
  if (!sa) return { fail: { status: 'fail', kind: 'config', reason: problem!, ms: 0 } }
  const t0 = performance.now()
  try {
    const { res, token } = await googleToken(sa, [scope])
    if (token) return { token, projectId: sa.project_id }
    const err = String((res.json as { error?: string } | null)?.error ?? res.http)
    return { fail: { status: 'fail', kind: err === 'invalid_grant' || err === 'disabled_client' ? 'key' : 'unexpected', reason: `Google refused the service account (${err}).`, http: res.http, ms: res.ms } }
  } catch (e) {
    return { fail: byError(e, Math.round(performance.now() - t0)) }
  }
}

const SA_FIELD = { key: 'serviceAccount', label: 'Service-account JSON', secret: true, required: true, multiline: true } as const

export const CLOUD: Template[] = [
  {
    id: 'digitalocean', name: 'DigitalOcean account', provider: 'DigitalOcean', category: 'cloud',
    what: 'Reads the account (GET /v2/account): the token works and the account is active, not in warning or locked.',
    docs: 'https://docs.digitalocean.com/reference/api/reference/account/', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'token', label: 'API token', secret: true, required: true, pattern: { re: /^dop_v1_[a-f0-9]{64}$/, says: 'DigitalOcean tokens start with dop_v1_.' } }, ...COMMON_FIELDS],
    leastPrivilege: 'A custom-scoped token with only account:read.',
    async run(ctx) {
      return httpCheck(ctx, { url: 'https://api.digitalocean.com/v2/account', headers: { Authorization: `Bearer ${ctx.v('token')}` } }, {
        what: 'DigitalOcean', ok: 'DigitalOcean accepted the token; the account is active.',
        test: (r) => {
          const a = (r.json as { account?: { status?: string; status_message?: string } } | null)?.account
          if (!a) return unexpected('DigitalOcean answered without the account.')
          if (a.status === 'active') return null
          if (a.status === 'locked') return { status: 'fail', kind: 'billing', reason: `The DigitalOcean account is locked${a.status_message ? `: ${a.status_message}` : ''}.`, ms: 0 }
          return { status: 'warn', kind: 'billing', reason: `The DigitalOcean account is in "${a.status}"${a.status_message ? `: ${a.status_message}` : ''}.`, ms: 0 }
        },
      })
    },
  },
  {
    id: 'object-storage-canary', name: 'Object storage (S3, Spaces, R2)', provider: 'S3-compatible', category: 'cloud',
    what: 'Writes a small object, reads it back, deletes it (SigV4). Proves the keys can still read and write the bucket.',
    docs: 'https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-authenticating-requests.html', verified: 'docs', tier: 'canary',
    unitCost: 'One PUT, one GET and one DELETE of a ~40-byte object; it is gone after each run.',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [
      { key: 'endpoint', label: 'Endpoint', required: true, placeholder: 'https://blr1.digitaloceanspaces.com', hint: 'AWS: https://s3.ap-south-1.amazonaws.com · R2: https://<account id>.r2.cloudflarestorage.com' },
      { key: 'bucket', label: 'Bucket', required: true, hint: 'A canary bucket, not a production one, if you can.' },
      { key: 'region', label: 'Signing region', placeholder: 'blr1 / ap-south-1 / auto' },
      ...AWS_KEYS,
      { key: 'prefix', label: 'Object prefix', placeholder: 'montra-healthcheck/' },
      ...COMMON_FIELDS,
    ],
    leastPrivilege: 'A key limited to this one bucket with read, write and delete (Spaces "limited access" key; R2 Object Read & Write on the bucket; an IAM policy on the bucket ARN).',
    async run(ctx) {
      const base = ctx.v('endpoint').replace(/\/$/, '')
      let host: string
      try { host = new URL(base).host } catch { return { status: 'fail', kind: 'config', reason: 'The endpoint is not a URL.', ms: 0 } }
      const keyName = `${ctx.v('prefix') || 'montra-healthcheck/'}canary-${Date.now()}.txt`
      const url = `https://${ctx.v('bucket')}.${host}/${keyName.split('/').map(encodeURIComponent).join('/')}`
      const creds = { accessKeyId: ctx.v('accessKeyId'), secretAccessKey: ctx.v('secretAccessKey') }
      const body = `montra canary ${randomBytes(8).toString('hex')}`
      const regions = [ctx.v('region') || (host.includes('r2.cloudflarestorage') ? 'auto' : host.split('.')[0]), 'us-east-1'].filter((x, i, a) => a.indexOf(x) === i)
      const t0 = performance.now()
      const op = async (method: string, region: string, b?: string) => ctx.call({ method, url, body: b, headers: sigv4({ method, url, region, service: 's3', creds, body: b, headers: b ? { 'content-type': 'text/plain' } : {} }) })
      try {
        let region = regions[0]
        let put = await op('PUT', region, body)
        // A wrong signing region is refused with AuthorizationHeaderMalformed; Spaces also accepts us-east-1.
        if (put.http === 400 && has(put.text, 'AuthorizationHeaderMalformed') && regions[1]) { region = regions[1]; put = await op('PUT', region, body) }
        const ms = () => Math.round(performance.now() - t0)
        if (put.http !== 200) {
          if (has(put.text, 'InvalidAccessKeyId', 'SignatureDoesNotMatch')) return { ...keyBad(`The storage refused the keys (${/InvalidAccessKeyId/.test(put.text) ? 'unknown access key' : 'signature mismatch: wrong secret'}).`), http: put.http, ms: ms() }
          if (has(put.text, 'AccessDenied')) return { ...keyBad('The keys are valid but may not write to this bucket (AccessDenied).'), http: put.http, ms: ms() }
          if (has(put.text, 'NoSuchBucket')) return { status: 'fail', kind: 'request', reason: 'The bucket does not exist.', http: put.http, ms: ms() }
          return byStatus(put.http, ms(), 'The storage') ?? unexpected(`Writing the canary object answered ${put.http}.`, ms())
        }
        const get = await op('GET', region)
        const del = await op('DELETE', region)
        const total = ms()
        if (get.http !== 200 || get.text !== body) return { status: 'fail', kind: 'unexpected', reason: `The canary object was written but reading it back ${get.http !== 200 ? `answered ${get.http}` : 'returned different content'}.`, http: get.http, ms: total }
        if (del.http !== 204 && del.http !== 200) return { status: 'warn', kind: 'unexpected', reason: `Write and read work, but deleting the canary answered ${del.http}; ${keyName} may be left behind.`, http: del.http, ms: total }
        return passOrSlow('Wrote, read back and deleted a canary object.', 200, total, ctx.warnMs)
      } catch (e) {
        return byError(e, Math.round(performance.now() - t0))
      }
    },
  },
  {
    id: 'aws-sts', name: 'AWS credentials (STS)', provider: 'AWS', category: 'cloud',
    what: 'GetCallerIdentity: proves the access key is valid and shows which account and user it belongs to. Needs no permission.',
    docs: 'https://docs.aws.amazon.com/STS/latest/APIReference/API_GetCallerIdentity.html', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [...AWS_KEYS, { key: 'account', label: 'Expected account ID', placeholder: '123456789012', pattern: { re: /^\d{12}$/, says: 'Twelve digits.' } }, ...COMMON_FIELDS],
    leastPrivilege: 'None: GetCallerIdentity works for any valid key. That also means it only proves the key is alive.',
    async run(ctx) {
      const url = 'https://sts.amazonaws.com/'
      const body = 'Action=GetCallerIdentity&Version=2011-06-15'
      const headers = sigv4({ method: 'POST', url, region: 'us-east-1', service: 'sts', creds: { accessKeyId: ctx.v('accessKeyId'), secretAccessKey: ctx.v('secretAccessKey') }, body, headers: { 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' } })
      return httpCheck(ctx, { method: 'POST', url, headers, body }, {
        what: 'AWS STS', ok: 'AWS accepted the key.',
        test: (r) => {
          const acct = /<Account>(\d+)<\/Account>/.exec(r.text)?.[1]
          if (!acct) return unexpected('AWS answered without an account.')
          const want = ctx.v('account')
          return want && want !== acct ? unexpected(`The key belongs to account ${acct}, not ${want}.`) : null
        },
      })
    },
  },
  {
    id: 'aws-rekognition', name: 'AWS Rekognition', provider: 'AWS', category: 'cloud',
    what: 'ListCollections in one region: the key can reach Rekognition.',
    docs: 'https://docs.aws.amazon.com/rekognition/latest/APIReference/API_ListCollections.html', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [...AWS_KEYS, { key: 'region', label: 'Region', required: true, placeholder: 'ap-south-1' }, ...COMMON_FIELDS],
    leastPrivilege: 'rekognition:ListCollections.',
    async run(ctx) {
      const region = ctx.v('region')
      const url = `https://rekognition.${region}.amazonaws.com/`
      const body = '{}'
      const headers = sigv4({ method: 'POST', url, region, service: 'rekognition', creds: { accessKeyId: ctx.v('accessKeyId'), secretAccessKey: ctx.v('secretAccessKey') }, body, headers: { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': 'RekognitionService.ListCollections' } })
      return httpCheck(ctx, { method: 'POST', url, headers, body }, {
        what: 'Rekognition', ok: 'Rekognition accepted the key.',
        // Rekognition answers AccessDenied with HTTP 400, and a bad key with UnrecognizedClient.
        pre: (r) => (r.http >= 400 && has(r.text, 'AccessDeniedException', 'UnrecognizedClientException', 'InvalidSignatureException') ? keyBad(`AWS refused the key for Rekognition (${/(\w+Exception)/.exec(r.text)?.[1]}).`) : null),
        test: (r) => (Array.isArray((r.json as { CollectionIds?: unknown[] } | null)?.CollectionIds) ? null : unexpected('Rekognition answered without a collection list.')),
      })
    },
  },
  {
    id: 'gcs-bucket', name: 'Google Cloud Storage bucket', provider: 'Google Cloud', category: 'cloud',
    what: 'Gets one bucket\'s metadata with a service-account token.',
    docs: 'https://cloud.google.com/storage/docs/json_api/v1/buckets/get', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [SA_FIELD, { key: 'bucket', label: 'Bucket', required: true }, ...COMMON_FIELDS],
    leastPrivilege: 'storage.buckets.get on the bucket (Storage Bucket Viewer; plain Storage Object Viewer lacks it).',
    async run(ctx) {
      const t = await saBearer(ctx, 'https://www.googleapis.com/auth/devstorage.read_only')
      if (t.fail) return t.fail
      return httpCheck(ctx, { url: `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(ctx.v('bucket'))}`, headers: { Authorization: `Bearer ${t.token}` } }, {
        what: 'Cloud Storage', ok: 'The bucket is reachable with the service account.',
        test: (r) => ((r.json as { name?: string } | null)?.name ? null : unexpected('Cloud Storage answered without the bucket.')),
      })
    },
  },
  {
    id: 'pubsub', name: 'Google Pub/Sub', provider: 'Google Cloud', category: 'cloud',
    what: 'Lists one topic in the project with a service-account token.',
    docs: 'https://cloud.google.com/pubsub/docs/reference/rest/v1/projects.topics/list', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [SA_FIELD, { key: 'projectId', label: 'Project ID', hint: 'Blank uses project_id from the JSON.' }, ...COMMON_FIELDS],
    leastPrivilege: 'roles/pubsub.viewer on the project.',
    async run(ctx) {
      const t = await saBearer(ctx, 'https://www.googleapis.com/auth/pubsub')
      if (t.fail) return t.fail
      const project = ctx.v('projectId') || t.projectId
      if (!project) return { status: 'fail', kind: 'config', reason: 'No project ID (none in the JSON either).', ms: 0 }
      return httpCheck(ctx, { url: `https://pubsub.googleapis.com/v1/projects/${encodeURIComponent(project)}/topics?pageSize=1`, headers: { Authorization: `Bearer ${t.token}` } }, {
        what: 'Pub/Sub', ok: 'Pub/Sub answered for the project.',
      })
    },
  },
  {
    id: 'cloudflare-token', name: 'Cloudflare API token', provider: 'Cloudflare', category: 'cloud',
    what: 'Verifies the token (user or account tokens/verify): active, and not about to expire.',
    docs: 'https://developers.cloudflare.com/fundamentals/api/get-started/account-owned-tokens/', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [
      { key: 'token', label: 'API token', secret: true, required: true },
      { key: 'accountId', label: 'Account ID (account-owned tokens only)', hint: 'Account-owned tokens can only be verified through the account endpoint.', pattern: { re: /^[a-f0-9]{32}$/, says: 'A 32-character hex account ID.' } },
      ...COMMON_FIELDS,
    ],
    async run(ctx) {
      const url = ctx.v('accountId') ? `https://api.cloudflare.com/client/v4/accounts/${ctx.v('accountId')}/tokens/verify` : 'https://api.cloudflare.com/client/v4/user/tokens/verify'
      return httpCheck(ctx, { url, headers: { Authorization: `Bearer ${ctx.v('token')}` } }, {
        what: 'Cloudflare', ok: 'Cloudflare says the token is active.',
        test: (r) => {
          const j = r.json as { success?: boolean; result?: { status?: string; expires_on?: string } } | null
          if (!j?.success) return keyBad('Cloudflare did not verify the token.')
          if (j.result?.status !== 'active') return keyBad(`The token is ${j.result?.status ?? 'not active'}.`)
          if (j.result.expires_on) {
            const days = daysUntil(Date.parse(j.result.expires_on), ctx.now)
            if (days < 14) return { status: 'warn', kind: 'expiring', reason: `The token expires in ${days} day(s).`, ms: 0, value: { label: 'Days to token expiry', n: days, unit: 'days' } }
          }
          return null
        },
      })
    },
  },
  {
    id: 'azure-openai', name: 'Azure OpenAI', provider: 'Microsoft Azure', category: 'cloud',
    what: 'Lists models on the resource (data plane GET /openai/models): the key and the resource work.',
    docs: 'https://learn.microsoft.com/en-us/azure/ai-services/openai/reference', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [
      { key: 'resource', label: 'Resource name', required: true, placeholder: 'example-openai', pattern: { re: /^[a-z0-9-]+$/i, says: 'Only the resource name, not the URL.' } },
      { key: 'apiKey', label: 'API key', secret: true, required: true },
      { key: 'apiVersion', label: 'api-version', placeholder: '2024-10-21' },
      ...COMMON_FIELDS,
    ],
    leastPrivilege: 'Azure OpenAI keys carry full access to the resource; there is no read-only key.',
    caveat: 'Listing deployments needs the Azure management API (Entra sign-in), so this checks the resource, not each deployment.',
    async run(ctx) {
      return httpCheck(ctx, { url: `https://${ctx.v('resource')}.openai.azure.com/openai/models?api-version=${encodeURIComponent(ctx.v('apiVersion') || '2024-10-21')}`, headers: { 'api-key': ctx.v('apiKey') } }, {
        what: 'Azure OpenAI', ok: 'Azure OpenAI accepted the key.',
        test: (r) => (Array.isArray((r.json as { data?: unknown[] } | null)?.data) ? null : unexpected('Azure OpenAI answered without a model list.')),
      })
    },
  },
  {
    id: 'vercel', name: 'Vercel', provider: 'Vercel', category: 'cloud',
    what: 'Lists one project (GET /v9/projects?limit=1), which also works for team- and project-scoped tokens.',
    docs: 'https://vercel.com/docs/rest-api/reference/endpoints/projects/retrieve-a-list-of-projects', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'token', label: 'Access token', secret: true, required: true }, { key: 'teamId', label: 'Team ID (team tokens)' }, ...COMMON_FIELDS],
    leastPrivilege: 'A token scoped to the team or project.',
    async run(ctx) {
      const q = ctx.v('teamId') ? `&teamId=${encodeURIComponent(ctx.v('teamId'))}` : ''
      return httpCheck(ctx, { url: `https://api.vercel.com/v9/projects?limit=1${q}`, headers: { Authorization: `Bearer ${ctx.v('token')}` } }, {
        what: 'Vercel', ok: 'Vercel accepted the token.',
        // Vercel answers a bad token with 403 invalidToken.
        pre: (r) => (r.http === 403 && has(r.text, 'invalidToken') ? keyBad('Vercel says the token is invalid.') : null),
        test: (r) => (Array.isArray((r.json as { projects?: unknown[] } | null)?.projects) ? null : unexpected('Vercel answered without a project list.')),
      })
    },
  },
]
