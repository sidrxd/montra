import 'server-only'
import { basic } from '../auth'
import { lowOr } from '../judge'
import { COMMON_FIELDS, has, httpCheck, keyBad, unexpected, type Template } from '../template'
import type { Outcome } from '../types'

const bearer = (k: string) => ({ Authorization: `Bearer ${k}` })
const threshold = (label: string) => ({ key: 'minBalance', label, placeholder: 'blank: only record it', pattern: { re: /^\d+(\.\d+)?$/, says: 'A number.' } })
const ZOHO_DC = ['com', 'in', 'eu', 'com.au', 'jp', 'ca', 'sa', 'com.cn']

export const OPS: Template[] = [
  {
    id: 'slack', name: 'Slack bot token', provider: 'Slack', category: 'ops',
    what: 'auth.test: the token works. Slack answers 200 even for a bad token, so ok:true is what counts.',
    docs: 'https://api.slack.com/methods/auth.test', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'token', label: 'Bot token', secret: true, required: true, pattern: { re: /^xox[bpa]-/, says: 'Slack tokens start with xoxb-, xoxp- or xoxa-.' } }, ...COMMON_FIELDS],
    leastPrivilege: 'Any bot token; auth.test needs no scope.',
    async run(ctx) {
      return httpCheck(ctx, { method: 'POST', url: 'https://slack.com/api/auth.test', headers: bearer(ctx.v('token')) }, {
        what: 'Slack', ok: 'Slack accepted the token.',
        test: (r) => {
          const j = r.json as { ok?: boolean; error?: string } | null
          if (j?.ok) return null
          return j?.error === 'invalid_auth' || j?.error === 'not_authed' || j?.error === 'account_inactive' || j?.error === 'token_revoked' || j?.error === 'token_expired'
            ? keyBad(`Slack: ${j.error}.`) : unexpected(`Slack answered ok:false (${j?.error ?? 'no reason'}).`)
        },
      })
    },
  },
  {
    id: 'sentry', name: 'Sentry', provider: 'Sentry', category: 'ops',
    what: 'Reads the organisation (GET /api/0/organizations/{org}/): token works, organisation active.',
    docs: 'https://docs.sentry.io/api/organizations/retrieve-an-organization/', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'host', label: 'Host', options: ['sentry.io', 'us.sentry.io', 'de.sentry.io'], placeholder: 'sentry.io' }, { key: 'org', label: 'Organisation slug', required: true }, { key: 'token', label: 'Personal token (org:read)', secret: true, required: true }, ...COMMON_FIELDS],
    leastPrivilege: 'A personal token with org:read (organisation tokens cannot read this endpoint).',
    async run(ctx) {
      return httpCheck(ctx, { url: `https://${ctx.v('host') || 'sentry.io'}/api/0/organizations/${encodeURIComponent(ctx.v('org'))}/?detailed=0`, headers: bearer(ctx.v('token')) }, {
        what: 'Sentry', ok: 'Sentry accepted the token; the organisation is active.',
        test: (r) => {
          const j = r.json as { slug?: string; status?: { id?: string } } | null
          if (j?.slug !== ctx.v('org')) return unexpected('Sentry answered for a different organisation.')
          return j.status?.id && j.status.id !== 'active' ? unexpected(`The Sentry organisation is ${j.status.id}.`) : null
        },
      })
    },
  },
  {
    id: 'posthog', name: 'PostHog', provider: 'PostHog', category: 'ops',
    what: 'Reads one project by numeric ID (GET /api/organizations/{org}/projects/{id}/).',
    docs: 'https://posthog.com/docs/api/projects', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [
      { key: 'host', label: 'Host', options: ['us.posthog.com', 'eu.posthog.com'], placeholder: 'us.posthog.com' },
      { key: 'orgId', label: 'Organisation ID', required: true },
      { key: 'projectId', label: 'Project ID (number)', required: true, pattern: { re: /^\d+$/, says: 'The numeric project ID (@current stops working on 30 Apr 2027).' } },
      { key: 'token', label: 'Personal API key', secret: true, required: true, pattern: { re: /^phx_/, says: 'PostHog personal keys start with phx_.' } },
      ...COMMON_FIELDS,
    ],
    leastPrivilege: 'A personal key with only project:read, limited to this project.',
    caveat: "PostHog does not document its answer to a bad key; it is judged by the HTTP status.",
    async run(ctx) {
      return httpCheck(ctx, { url: `https://${ctx.v('host') || 'us.posthog.com'}/api/organizations/${encodeURIComponent(ctx.v('orgId'))}/projects/${ctx.v('projectId')}/`, headers: bearer(ctx.v('token')) }, {
        what: 'PostHog', ok: 'PostHog accepted the key.',
        test: (r) => (String((r.json as { id?: number } | null)?.id) === ctx.v('projectId') ? null : unexpected('PostHog answered for a different project.')),
      })
    },
  },
  {
    id: 'zoho-crm', name: 'Zoho CRM', provider: 'Zoho', category: 'ops',
    what: 'Refreshes an access token, then reads the CRM organisation (GET {api_domain}/crm/v8/org).',
    docs: 'https://www.zoho.com/crm/developer/docs/api/v8/get-org-data.html', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    floorMinutes: 60, // each run mints an access token; Zoho caps active tokens and token requests.
    fields: [
      { key: 'dc', label: 'Data centre', options: ZOHO_DC, placeholder: 'in', hint: 'accounts.zoho.<this>' },
      { key: 'clientId', label: 'Client ID', required: true },
      { key: 'clientSecret', label: 'Client secret', secret: true, required: true },
      { key: 'refreshToken', label: 'Refresh token', secret: true, required: true },
      ...COMMON_FIELDS,
    ],
    leastPrivilege: 'A refresh token with only ZohoCRM.org.READ.',
    caveat: "Zoho allows at most 10 token requests in 10 minutes, and a user's 21st refresh token silently revokes their oldest. Do not create a new refresh token for this check without counting the user's existing ones.",
    async run(ctx) {
      const dc = ctx.v('dc') || 'in'
      const q = new URLSearchParams({ grant_type: 'refresh_token', client_id: ctx.v('clientId'), client_secret: ctx.v('clientSecret'), refresh_token: ctx.v('refreshToken') })
      let token = ''; let apiDomain = ''
      const t = await httpCheck(ctx, { method: 'POST', url: `https://accounts.zoho.${dc}/oauth/v2/token?${q}` }, {
        what: 'Zoho Accounts', ok: 'Zoho issued a token.', keepBody: false,
        test: (r) => {
          const j = r.json as { access_token?: string; api_domain?: string; error?: string } | null
          if (j?.error) return keyBad(`Zoho refused the refresh: ${j.error}.`) // Zoho answers 200 with an error field
          if (!j?.access_token || !j.api_domain) return unexpected('Zoho answered without a token or api_domain.')
          token = j.access_token; apiDomain = j.api_domain
          return null
        },
      })
      if (t.status === 'fail' || !token) return t
      const o = await httpCheck(ctx, { url: `${apiDomain}/crm/v8/org`, headers: { Authorization: `Zoho-oauthtoken ${token}` } }, {
        what: 'Zoho CRM', ok: 'Zoho CRM answered with the organisation.', keepBody: false,
        pre: (r) => (has(r.text, 'INVALID_OAUTHTOKEN', 'OAUTH_SCOPE_MISMATCH') ? keyBad(`Zoho CRM refused the token (${/INVALID_OAUTHTOKEN|OAUTH_SCOPE_MISMATCH/.exec(r.text)?.[0]}).`) : null),
        test: (r) => (Array.isArray((r.json as { org?: unknown[] } | null)?.org) ? null : unexpected('Zoho CRM answered without the organisation.')),
      })
      return { ...o, ms: t.ms + o.ms }
    },
  },
  {
    id: 'freshdesk', name: 'Freshdesk', provider: 'Freshworks', category: 'ops',
    what: 'Reads the key\'s own agent (GET /api/v2/agents/me).',
    docs: 'https://developers.freshdesk.com/api/#me', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'domain', label: 'Freshdesk subdomain', required: true, placeholder: 'example', pattern: { re: /^[a-z0-9-]+$/i, says: 'Only the part before .freshdesk.com.' } }, { key: 'apiKey', label: 'API key', secret: true, required: true }, ...COMMON_FIELDS],
    leastPrivilege: 'The API key of an agent with a restricted role (the key carries the agent\'s permissions).',
    async run(ctx) {
      return httpCheck(ctx, { url: `https://${ctx.v('domain')}.freshdesk.com/api/v2/agents/me`, headers: { Authorization: basic(ctx.v('apiKey'), 'X') } }, {
        what: 'Freshdesk', ok: 'Freshdesk accepted the key.', keepBody: false,
        test: (r) => ((r.json as { id?: number } | null)?.id ? null : unexpected('Freshdesk answered without the agent.')),
      })
    },
  },
  {
    id: 'freshchat', name: 'Freshchat', provider: 'Freshworks', category: 'ops',
    what: 'Reads the account configuration (GET /v2/accounts/configuration).',
    docs: 'https://developers.freshchat.com/api/', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'account', label: 'Account (subdomain)', required: true, placeholder: 'example', pattern: { re: /^[a-z0-9-]+$/i, says: 'Only the part before .freshchat.com.' } }, { key: 'token', label: 'API token', secret: true, required: true }, ...COMMON_FIELDS],
    leastPrivilege: 'A token with freshchat.account.view.',
    async run(ctx) {
      return httpCheck(ctx, { url: `https://${ctx.v('account')}.freshchat.com/v2/accounts/configuration`, headers: bearer(ctx.v('token')) }, { what: 'Freshchat', ok: 'Freshchat accepted the token.', keepBody: false })
    },
  },
  {
    id: 'chatwoot', name: 'Chatwoot', provider: 'Chatwoot', category: 'ops',
    what: 'Reads the token owner\'s profile (GET /api/v1/profile).',
    docs: 'https://developers.chatwoot.com/api-reference/profile/fetch-user-profile', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'base', label: 'Chatwoot address', required: true, placeholder: 'https://chat.example.com' }, { key: 'token', label: 'Access token', secret: true, required: true }, ...COMMON_FIELDS],
    leastPrivilege: 'An agent-role user, not an administrator.',
    caveat: "The answer contains the user's own access token, so MONTRA never stores any of it.",
    async run(ctx) {
      return httpCheck(ctx, { url: `${ctx.v('base').replace(/\/$/, '')}/api/v1/profile`, headers: { api_access_token: ctx.v('token') } }, {
        what: 'Chatwoot', ok: 'Chatwoot accepted the token.', keepBody: false,
        test: (r) => ((r.json as { id?: number } | null)?.id ? null : unexpected('Chatwoot answered without a profile.')),
      })
    },
  },
  {
    id: 'plane', name: 'Plane', provider: 'Plane', category: 'ops',
    what: 'Reads the key\'s own user (GET /api/v1/users/me/).',
    docs: 'https://developers.plane.so/api-reference/user/get-current-user', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'base', label: 'Plane address', required: true, placeholder: 'https://plane.example.com' }, { key: 'apiKey', label: 'API key', secret: true, required: true }, ...COMMON_FIELDS],
    async run(ctx) {
      return httpCheck(ctx, { url: `${ctx.v('base').replace(/\/$/, '')}/api/v1/users/me/`, headers: { 'X-API-Key': ctx.v('apiKey') } }, {
        what: 'Plane', ok: 'Plane accepted the key.', keepBody: false,
        test: (r) => ((r.json as { id?: string } | null)?.id ? null : unexpected('Plane answered without the user.')),
      })
    },
  },
  {
    id: 'shopify', name: 'Shopify', provider: 'Shopify', category: 'ops',
    what: 'GraphQL { shop { name } } on a pinned API version; warns if Shopify served a newer version (the pinned one has expired).',
    docs: 'https://shopify.dev/docs/api/usage/versioning', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [
      { key: 'shop', label: 'Shop (subdomain)', required: true, placeholder: 'example', pattern: { re: /^[a-z0-9-]+$/i, says: 'Only the part before .myshopify.com.' } },
      { key: 'token', label: 'Admin API access token', secret: true, required: true, pattern: { re: /^shpat_/, says: 'Admin API tokens start with shpat_.' } },
      { key: 'version', label: 'API version', placeholder: '2026-10', pattern: { re: /^\d{4}-\d{2}$/, says: 'Like 2026-10.' } },
      ...COMMON_FIELDS,
    ],
    async run(ctx) {
      const version = ctx.v('version') || '2026-10'
      let served = ''
      const o = await httpCheck(ctx, {
        method: 'POST', url: `https://${ctx.v('shop')}.myshopify.com/admin/api/${version}/graphql.json`,
        headers: { 'X-Shopify-Access-Token': ctx.v('token'), 'Content-Type': 'application/json' }, body: JSON.stringify({ query: '{ shop { name } }' }),
      }, {
        what: 'Shopify', ok: 'Shopify accepted the token.',
        test: (r) => {
          served = r.headers.get('x-shopify-api-version') ?? ''
          const j = r.json as { data?: { shop?: { name?: string } }; errors?: Array<{ extensions?: { code?: string } }> } | null
          if (j?.errors?.some((e) => e.extensions?.code === 'ACCESS_DENIED')) return keyBad('Shopify: ACCESS_DENIED.')
          return j?.data?.shop?.name ? null : unexpected('Shopify answered without the shop.')
        },
      })
      if (o.status !== 'fail' && served && served !== version) return { ...o, status: 'warn', kind: 'expiring', reason: `Shopify served API version ${served}, not ${version}: the pinned version is no longer supported. Update the integration.` }
      return o
    },
  },
  {
    id: 'amazon-lwa', name: 'Amazon SP-API (LWA token)', provider: 'Amazon', category: 'ops',
    what: 'Refreshes a Login with Amazon token; also counts down to the client secret\'s 180-day rotation.',
    docs: 'https://developer-docs.amazon.com/sp-api/docs/rotating-your-apps-lwa-credentials', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [
      { key: 'clientId', label: 'LWA client ID', required: true },
      { key: 'clientSecret', label: 'LWA client secret', secret: true, required: true },
      { key: 'refreshToken', label: 'Refresh token', secret: true, required: true },
      { key: 'secretCreated', label: 'Client secret created on', placeholder: '2026-09-01', pattern: { re: /^\d{4}-\d{2}-\d{2}$/, says: 'A date, YYYY-MM-DD.' }, hint: 'Amazon requires rotation every 180 days; warns 21 days before.' },
      ...COMMON_FIELDS,
    ],
    async run(ctx) {
      const o = await httpCheck(ctx, {
        method: 'POST', url: 'https://api.amazon.com/auth/o2/token', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: ctx.v('refreshToken'), client_id: ctx.v('clientId'), client_secret: ctx.v('clientSecret') }).toString(),
      }, {
        what: 'Login with Amazon', ok: 'Amazon issued a token.', keepBody: false,
        pre: (r) => (has(r.text, 'invalid_client', 'invalid_grant', 'unauthorized_client') ? keyBad(`Amazon refused the credentials (${/invalid_client|invalid_grant|unauthorized_client/.exec(r.text)?.[0]}).`) : null),
        test: (r) => ((r.json as { access_token?: string } | null)?.access_token ? null : unexpected('Amazon answered without a token.')),
      })
      const created = ctx.v('secretCreated')
      if (!created || o.status === 'fail') return o
      const left = 180 - Math.floor((ctx.now - Date.parse(`${created}T00:00:00Z`)) / 86_400_000)
      const value = { label: 'Days until the secret must be rotated', n: left, unit: 'days' }
      if (left <= 0) return { ...o, status: 'fail', kind: 'expiring', reason: `The LWA client secret is past its 180-day rotation by ${-left} day(s).`, value }
      if (left <= 21) return { ...o, status: 'warn', kind: 'expiring', reason: `Rotate the LWA client secret within ${left} day(s).`, value }
      return { ...o, value }
    },
  },
  {
    id: 'flipkart', name: 'Flipkart Seller API', provider: 'Flipkart', category: 'ops',
    what: 'Requests a client-credentials token (scope Seller_Api).',
    docs: 'https://seller.flipkart.com/api-docs/FMSAPI.html', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    floorMinutes: 1440, // tokens last weeks; Flipkart asks clients to reuse them.
    fields: [{ key: 'appId', label: 'App ID', required: true }, { key: 'appSecret', label: 'App secret', secret: true, required: true }, ...COMMON_FIELDS],
    async run(ctx) {
      return httpCheck(ctx, { url: 'https://api.flipkart.net/oauth-service/oauth/token?grant_type=client_credentials&scope=Seller_Api', headers: { Authorization: basic(ctx.v('appId'), ctx.v('appSecret')) } }, {
        what: 'Flipkart', ok: 'Flipkart issued a token.', keepBody: false,
        test: (r) => ((r.json as { access_token?: string } | null)?.access_token ? null : unexpected('Flipkart answered without a token.')),
      })
    },
  },
  {
    id: 'shiprocket', name: 'Shiprocket (wallet)', provider: 'Shiprocket', category: 'ops',
    what: 'Signs in as the API user, then reads the wallet balance.',
    docs: 'https://apidocs.shiprocket.in/', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    floorMinutes: 1440, // a login token lasts 240 h; one sign-in a day is plenty.
    fields: [{ key: 'email', label: 'API user email', required: true }, { key: 'password', label: 'API user password', secret: true, required: true }, threshold('Warn when the wallet (INR) is under'), ...COMMON_FIELDS],
    leastPrivilege: 'A dedicated API user with only the modules needed and buyer details "Not Allowed".',
    caveat: "Shiprocket's docs do not show the login answer's token field; the check reads 'token'. Confirm on the first run.",
    async run(ctx) {
      let token = ''
      const login = await httpCheck(ctx, { method: 'POST', url: 'https://apiv2.shiprocket.in/v1/external/auth/login', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: ctx.v('email'), password: ctx.v('password') }) }, {
        what: 'Shiprocket', ok: 'Shiprocket signed in.', keepBody: false,
        test: (r) => { token = String((r.json as { token?: string } | null)?.token ?? ''); return token ? null : unexpected('Shiprocket answered without a token field.') },
      })
      if (login.status === 'fail') return login
      let bal: number | null = null
      const w = await httpCheck(ctx, { url: 'https://apiv2.shiprocket.in/v1/external/account/details/wallet-balance', headers: bearer(token) }, {
        what: 'Shiprocket', ok: 'Shiprocket returned the wallet balance.', keepBody: false,
        test: (r) => { const n = Number((r.json as { data?: { balance_amount?: string | number } } | null)?.data?.balance_amount); if (!Number.isFinite(n)) return unexpected('Shiprocket answered without a balance.'); bal = n; return null },
      })
      return bal == null ? w : lowOr({ ...w, ms: login.ms + w.ms }, bal, ctx.n('minBalance'), 'Wallet', 'INR')
    },
  },
  {
    id: 'delhivery', name: 'Delhivery', provider: 'Delhivery', category: 'ops',
    what: 'Looks up one serviceable pin code; passes when the answer lists it (a 200 alone proves nothing).',
    docs: 'https://delhivery-express-api-doc.readme.io/reference/testpin-codes', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'token', label: 'API token', secret: true, required: true }, { key: 'pin', label: 'A serviceable pin code', required: true, placeholder: '110001', pattern: { re: /^\d{6}$/, says: 'Six digits.' } }, ...COMMON_FIELDS],
    async run(ctx) {
      return httpCheck(ctx, { url: `https://track.delhivery.com/c/api/pin-codes/json/?filter_codes=${ctx.v('pin')}`, headers: { Authorization: `Token ${ctx.v('token')}` } }, {
        what: 'Delhivery', ok: 'Delhivery answered for the pin code.',
        test: (r) => ((r.json as { delivery_codes?: unknown[] } | null)?.delivery_codes?.length ? null : unexpected(`Delhivery returned no delivery codes for ${ctx.v('pin')} (a wrong key also looks like this).`)),
      })
    },
  },
  {
    id: 'sonarqube', name: 'SonarQube', provider: 'SonarSource', category: 'ops',
    what: 'GET /api/system/health with the system passcode; passes on GREEN (status alone can say UP while the database is down).',
    docs: 'https://docs.sonarsource.com/sonarqube-server/latest/extension-guide/web-api/', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'every', minutes: 15 },
    fields: [{ key: 'base', label: 'SonarQube address', required: true }, { key: 'passcode', label: 'System passcode', secret: true, required: true }, ...COMMON_FIELDS],
    async run(ctx) {
      return httpCheck(ctx, { url: `${ctx.v('base').replace(/\/$/, '')}/api/system/health`, headers: { 'X-Sonar-Passcode': ctx.v('passcode') } }, {
        what: 'SonarQube', ok: 'SonarQube health is GREEN.',
        test: (r): Outcome | null => {
          const h = (r.json as { health?: string } | null)?.health
          return h === 'GREEN' ? null : h === 'YELLOW' ? { status: 'warn', kind: 'unexpected', reason: 'SonarQube health is YELLOW.', ms: 0 } : unexpected(`SonarQube health is ${h ?? 'missing'}.`)
        },
      })
    },
  },
  {
    id: 'crowdin', name: 'Crowdin', provider: 'Crowdin', category: 'ops',
    what: 'Reads the token\'s own user (GET /api/v2/user).',
    docs: 'https://support.crowdin.com/developer/api/v2/#tag/Users/operation/api.user.get', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'token', label: 'Personal access token', secret: true, required: true }, ...COMMON_FIELDS],
    async run(ctx) {
      return httpCheck(ctx, { url: 'https://api.crowdin.com/api/v2/user', headers: bearer(ctx.v('token')) }, {
        what: 'Crowdin', ok: 'Crowdin accepted the token.',
        test: (r) => ((r.json as { data?: { id?: number } } | null)?.data?.id ? null : unexpected('Crowdin answered without the user.')),
      })
    },
  },
  {
    id: 'tailscale', name: 'Tailscale', provider: 'Tailscale', category: 'ops',
    what: 'Gets an OAuth token for the client, then lists devices (GET /api/v2/tailnet/-/devices).',
    docs: 'https://tailscale.com/kb/1215/oauth-clients', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'clientId', label: 'OAuth client ID', required: true }, { key: 'clientSecret', label: 'OAuth client secret', secret: true, required: true }, ...COMMON_FIELDS],
    leastPrivilege: 'An OAuth client with devices:core:read (plain API keys expire within 90 days).',
    async run(ctx) {
      let token = ''
      const t = await httpCheck(ctx, {
        method: 'POST', url: 'https://api.tailscale.com/api/v2/oauth/token', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: ctx.v('clientId'), client_secret: ctx.v('clientSecret') }).toString(),
      }, {
        what: 'Tailscale', ok: 'Tailscale issued a token.', keepBody: false,
        test: (r) => { token = String((r.json as { access_token?: string } | null)?.access_token ?? ''); return token ? null : unexpected('Tailscale answered without a token.') },
      })
      if (t.status === 'fail') return t
      const d = await httpCheck(ctx, { url: 'https://api.tailscale.com/api/v2/tailnet/-/devices', headers: bearer(token) }, { what: 'Tailscale', ok: 'Tailscale listed the devices.', keepBody: false })
      return { ...d, ms: t.ms + d.ms }
    },
  },
]

