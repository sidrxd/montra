import 'server-only'
import { googleToken, jwtSigned, parseServiceAccount } from '../auth'
import { callH2 } from '../http'
import { byError, passOrSlow } from '../judge'
import { COMMON_FIELDS, has, httpCheck, keyBad, billingBad, unexpected, type RunCtx, type Template } from '../template'
import type { Outcome } from '../types'

const SA_FIELD = { key: 'serviceAccount', label: 'Service-account JSON', secret: true, required: true, multiline: true, hint: 'The whole key file Google gave you. Stored encrypted; never shown again.' } as const

/** Exchange a service account for a token; an outcome when that fails. */
async function saToken(ctx: RunCtx, scopes: string[]): Promise<{ token?: string; projectId?: string; fail?: Outcome; ms: number }> {
  const { sa, problem } = parseServiceAccount(ctx.v('serviceAccount'))
  if (!sa) return { fail: { status: 'fail', kind: 'config', reason: problem!, ms: 0 }, ms: 0 }
  const t0 = performance.now()
  try {
    const { res, token } = await googleToken(sa, scopes)
    const ms = Math.round(performance.now() - t0)
    if (token) return { token, projectId: sa.project_id, ms }
    const err = String((res.json as { error?: string } | null)?.error ?? '')
    // Google answers invalid_grant for a deleted / wrong key and disabled_client for a disabled account.
    if (err === 'invalid_grant' || err === 'disabled_client' || err === 'unauthorized_client' || res.http === 401 || res.http === 403) {
      return { fail: { status: 'fail', kind: 'key', reason: `Google refused the service account (${err || res.http}): the key was deleted, the account disabled, or it lacks access.`, http: res.http, ms }, ms }
    }
    return { fail: { status: 'fail', kind: res.http >= 500 ? 'provider' : 'unexpected', reason: `Google's token exchange answered ${res.http}${err ? ` (${err})` : ''}.`, http: res.http, ms }, ms }
  } catch (e) {
    const ms = Math.round(performance.now() - t0)
    return { fail: byError(e, ms), ms }
  }
}

export const PUSH: Template[] = [
  {
    id: 'google-service-account', name: 'Google service account', provider: 'Google Cloud', category: 'push',
    what: 'Exchanges the service account for an OAuth token (JWT bearer grant). Proves the key exists and the account is enabled.',
    docs: 'https://developers.google.com/identity/protocols/oauth2/service-account', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [SA_FIELD, { key: 'scope', label: 'Scope', placeholder: 'https://www.googleapis.com/auth/cloud-platform' }, ...COMMON_FIELDS],
    leastPrivilege: 'Any service account; the token exchange itself needs no role.',
    async run(ctx) {
      const r = await saToken(ctx, [ctx.v('scope') || 'https://www.googleapis.com/auth/cloud-platform'])
      return r.fail ?? passOrSlow('Google issued a token for the service account.', 200, r.ms, ctx.warnMs)
    },
  },
  {
    id: 'fcm', name: 'Firebase Cloud Messaging', provider: 'Google Firebase', category: 'push',
    what: 'Sends a message to a topic with validate_only: FCM checks the request and the credentials without delivering anything.',
    docs: 'https://firebase.google.com/docs/reference/fcm/rest/v1/projects.messages/send', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [SA_FIELD, { key: 'projectId', label: 'Firebase project id', hint: 'Blank uses project_id from the JSON.' }, { key: 'topic', label: 'Topic', placeholder: 'montra-healthcheck' }, ...COMMON_FIELDS],
    leastPrivilege: 'A service account with only cloudmessaging.messages.create (Firebase Cloud Messaging API Admin is broader).',
    caveat: 'Proves the credentials and that FCM accepts the message; it does not exercise delivery or the APNs relay.',
    async run(ctx) {
      const t = await saToken(ctx, ['https://www.googleapis.com/auth/firebase.messaging'])
      if (t.fail) return t.fail
      const project = ctx.v('projectId') || t.projectId
      if (!project) return { status: 'fail', kind: 'config', reason: 'No Firebase project id (none in the JSON either).', ms: 0 }
      return httpCheck(ctx, {
        method: 'POST', url: `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(project)}/messages:send`,
        headers: { Authorization: `Bearer ${t.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ validate_only: true, message: { topic: ctx.v('topic') || 'montra-healthcheck', data: { check: 'montra' } } }),
      }, {
        what: 'FCM', ok: 'FCM accepted a validate-only message (nothing was delivered).',
        test: (r) => (typeof (r.json as { name?: string } | null)?.name === 'string' ? null : unexpected('FCM answered without a message name.')),
      })
    },
  },
  {
    id: 'apns', name: 'Apple Push Notification service', provider: 'Apple', category: 'push',
    what: 'Sends a push to a dummy device token with a fresh ES256 token. 400 BadDeviceToken means Apple accepted the key; nothing can be delivered.',
    docs: 'https://developer.apple.com/documentation/usernotifications/handling-notification-responses-from-apns', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    floorMinutes: 60, // Apple: refresh the provider token no more than once every 20 minutes.
    fields: [
      { key: 'keyP8', label: 'Auth key (.p8 contents)', secret: true, required: true, multiline: true, hint: 'From Certificates, Identifiers & Profiles › Keys.' },
      { key: 'keyId', label: 'Key ID', required: true, pattern: { re: /^[A-Z0-9]{10}$/, says: 'Ten capital letters or digits.' } },
      { key: 'teamId', label: 'Team ID', required: true, pattern: { re: /^[A-Z0-9]{10}$/, says: 'Ten capital letters or digits.' } },
      { key: 'bundleId', label: 'App bundle ID (apns-topic)', required: true, placeholder: 'com.example.app' },
      { key: 'environment', label: 'Environment', options: ['production', 'sandbox'], placeholder: 'production' },
      ...COMMON_FIELDS,
    ],
    caveat: "Apple's docs imply, but do not state outright, that the key is checked before the device token. Confirm once with a wrong Key ID: it must fail with InvalidProviderToken.",
    async run(ctx) {
      let jwt: string
      try {
        jwt = jwtSigned('ES256', { iss: ctx.v('teamId'), iat: Math.floor(ctx.now / 1000) }, ctx.v('keyP8'), { kid: ctx.v('keyId') })
      } catch {
        return { status: 'fail', kind: 'config', reason: 'The .p8 key does not parse as a private key.', ms: 0 }
      }
      const host = ctx.v('environment') === 'sandbox' ? 'api.sandbox.push.apple.com' : 'api.push.apple.com'
      const t0 = performance.now()
      let r
      try {
        r = await callH2({
          method: 'POST', url: `https://${host}/3/device/${'0'.repeat(64)}`,
          headers: { authorization: `bearer ${jwt}`, 'apns-topic': ctx.v('bundleId'), 'apns-push-type': 'alert', 'apns-priority': '5', 'content-type': 'application/json' },
          body: JSON.stringify({ aps: { alert: 'MONTRA check' } }),
        })
      } catch (e) {
        return byError(e, Math.round(performance.now() - t0))
      }
      const reason = String((r.json as { reason?: string } | null)?.reason ?? '')
      if (r.http === 400 && reason === 'BadDeviceToken') return passOrSlow('Apple accepted the key (the dummy device token was refused, as intended).', r.http, r.ms, ctx.warnMs)
      if (r.http === 403 && /ProviderToken/.test(reason)) return { status: 'fail', kind: 'key', reason: `Apple refused the key: ${reason}.`, http: r.http, ms: r.ms }
      if (r.http === 400 && /Topic/.test(reason)) return { status: 'fail', kind: 'request', reason: `Apple refused the bundle ID: ${reason}.`, http: r.http, ms: r.ms }
      if (r.http === 429) return { status: 'fail', kind: 'quota', reason: `Apple is limiting requests: ${reason || '429'}.`, http: r.http, ms: r.ms }
      if (r.http >= 500) return { status: 'fail', kind: 'provider', reason: `Apple answered ${r.http}${reason ? ` (${reason})` : ''}.`, http: r.http, ms: r.ms }
      return { status: 'fail', kind: 'unexpected', reason: `Apple answered ${r.http}${reason ? ` (${reason})` : ''}, not BadDeviceToken.`, http: r.http, ms: r.ms }
    },
  },
  {
    id: 'pushy', name: 'Pushy', provider: 'Pushy', category: 'push',
    what: 'Lists the app\'s topics (GET /topics), which needs the secret API key and changes nothing.',
    docs: 'https://pushy.me/docs/api', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'apiKey', label: 'Secret API key', secret: true, required: true }, ...COMMON_FIELDS],
    leastPrivilege: 'Pushy has one secret key per app; it can also send pushes.',
    async run(ctx) {
      return httpCheck(ctx, { url: `https://api.pushy.me/topics?api_key=${encodeURIComponent(ctx.v('apiKey'))}` }, {
        what: 'Pushy', ok: 'Pushy accepted the key.',
        pre: (r) => (r.http === 403 && has(r.text, 'ACCOUNT_SUSPENDED') ? billingBad('Pushy suspended the account (ACCOUNT_SUSPENDED): check billing.')
          : r.http === 403 && has(r.text, 'AUTH_LIMIT_EXCEEDED') ? { status: 'fail', kind: 'quota', reason: 'Pushy: AUTH_LIMIT_EXCEEDED.', ms: 0 }
          : r.http === 403 ? keyBad('Pushy refused the key (INVALID_API_KEY).') : null),
      })
    },
  },
]
