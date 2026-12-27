import 'server-only'
import { basic, jwtHS256 } from '../auth'
import { lowOr } from '../judge'
import { COMMON_FIELDS, has, httpCheck, keyBad, billingBad, quotaBad, unexpected, type Template } from '../template'
import type { Outcome } from '../types'

const bearer = (k: string) => ({ Authorization: `Bearer ${k}` })
const listed = (field: 'data' | 'models', what: string) => (r: { json: unknown }) => {
  const j = r.json as Record<string, unknown> | unknown[] | null
  const arr = Array.isArray(j) ? j : (j as Record<string, unknown> | null)?.[field]
  return Array.isArray(arr) && arr.length ? null : unexpected(`${what} answered, but listed no models.`)
}
const threshold = { key: 'minRemaining', label: 'Warn when remaining is under', placeholder: 'blank: only record it', pattern: { re: /^\d+(\.\d+)?$/, says: 'A number.' } }

export const AI: Template[] = [
  {
    id: 'openai', name: 'OpenAI', provider: 'OpenAI', category: 'ai',
    what: 'Lists models (GET /v1/models). Free; proves the key is accepted.',
    docs: 'https://platform.openai.com/docs/api-reference/models/list', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'apiKey', label: 'API key', secret: true, required: true, pattern: { re: /^sk-/, says: 'OpenAI keys start with sk-.' } }, ...COMMON_FIELDS],
    leastPrivilege: 'A project key with read-only permissions.',
    caveat: 'Listing models is not documented to fail when credits run out; only a billed call shows that.',
    async run(ctx) {
      return httpCheck(ctx, { url: 'https://api.openai.com/v1/models', headers: bearer(ctx.v('apiKey')) }, {
        what: 'OpenAI', ok: 'OpenAI accepted the key.',
        pre: (r) => (r.http === 429 && has(r.text, 'insufficient_quota') ? billingBad('OpenAI: the credit balance is used up (insufficient_quota).') : null),
        test: listed('data', 'OpenAI'),
      })
    },
  },
  {
    id: 'anthropic', name: 'Anthropic (Claude)', provider: 'Anthropic', category: 'ai',
    what: 'Lists models (GET /v1/models). Free; proves the key is accepted.',
    docs: 'https://docs.anthropic.com/en/api/models-list', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [
      { key: 'apiKey', label: 'API key', secret: true, required: true, pattern: { re: /^sk-ant-/, says: 'Anthropic keys start with sk-ant-.' } },
      { key: 'version', label: 'anthropic-version', placeholder: '2023-06-01' },
      { key: 'workspaceId', label: 'Workspace ID (org-scoped keys only)' },
      ...COMMON_FIELDS,
    ],
    leastPrivilege: 'A key scoped to one workspace.',
    async run(ctx) {
      const headers: Record<string, string> = { 'x-api-key': ctx.v('apiKey'), 'anthropic-version': ctx.v('version') || '2023-06-01' }
      if (ctx.v('workspaceId')) headers['anthropic-workspace-id'] = ctx.v('workspaceId')
      return httpCheck(ctx, { url: 'https://api.anthropic.com/v1/models', headers }, { what: 'Anthropic', ok: 'Anthropic accepted the key.', test: listed('data', 'Anthropic') })
    },
  },
  {
    id: 'gemini', name: 'Google Gemini', provider: 'Google', category: 'ai',
    what: 'Lists models (GET /v1beta/models). Free; proves the key is accepted.',
    docs: 'https://ai.google.dev/api/models#method:-models.list', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'apiKey', label: 'API key', secret: true, required: true }, ...COMMON_FIELDS],
    leastPrivilege: 'A key restricted to the Gemini API (Google rejects unrestricted keys).',
    async run(ctx) {
      return httpCheck(ctx, { url: 'https://generativelanguage.googleapis.com/v1beta/models', headers: { 'x-goog-api-key': ctx.v('apiKey') } }, {
        what: 'Gemini', ok: 'Google accepted the key.',
        // Google files an invalid key under 400 (API_KEY_INVALID) as well as 401/403.
        pre: (r) => (r.http === 400 && has(r.text, 'API_KEY_INVALID', 'API key not valid') ? keyBad('Google says the API key is not valid.') : null),
        test: listed('models', 'Gemini'),
      })
    },
  },
  {
    id: 'groq', name: 'Groq', provider: 'Groq', category: 'ai',
    what: 'Lists models (GET /openai/v1/models). Free.',
    docs: 'https://console.groq.com/docs/api-reference#models-list', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'apiKey', label: 'API key', secret: true, required: true, pattern: { re: /^gsk_/, says: 'Groq keys start with gsk_.' } }, ...COMMON_FIELDS],
    async run(ctx) {
      return httpCheck(ctx, { url: 'https://api.groq.com/openai/v1/models', headers: bearer(ctx.v('apiKey')) }, { what: 'Groq', ok: 'Groq accepted the key.', test: listed('data', 'Groq') })
    },
  },
  {
    id: 'mistral', name: 'Mistral AI', provider: 'Mistral', category: 'ai',
    what: 'Lists models (GET /v1/models). Free.',
    docs: 'https://docs.mistral.ai/api/#tag/models', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'apiKey', label: 'API key', secret: true, required: true }, ...COMMON_FIELDS],
    caveat: 'Mistral does not document its error bodies; a bad key is judged by the HTTP status.',
    async run(ctx) {
      return httpCheck(ctx, { url: 'https://api.mistral.ai/v1/models', headers: bearer(ctx.v('apiKey')) }, { what: 'Mistral', ok: 'Mistral accepted the key.', test: listed('data', 'Mistral') })
    },
  },
  {
    id: 'openrouter', name: 'OpenRouter', provider: 'OpenRouter', category: 'ai',
    what: 'Reads the key\'s own limits (GET /api/v1/key): usage and remaining credit on this key.',
    docs: 'https://openrouter.ai/docs/api-reference/api-keys/get-current-key', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'apiKey', label: 'API key', secret: true, required: true, pattern: { re: /^sk-or-/, says: 'OpenRouter keys start with sk-or-.' } }, threshold, ...COMMON_FIELDS],
    caveat: "limit_remaining is this key's own cap, not the account balance (that needs a management key).",
    async run(ctx) {
      let remaining: number | null = null
      const o = await httpCheck(ctx, { url: 'https://openrouter.ai/api/v1/key', headers: bearer(ctx.v('apiKey')) }, {
        what: 'OpenRouter', ok: 'OpenRouter accepted the key.',
        test: (r) => {
          const d = (r.json as { data?: { limit_remaining?: number | null } } | null)?.data
          if (!d) return unexpected('OpenRouter answered without key details.')
          remaining = typeof d.limit_remaining === 'number' ? d.limit_remaining : null
          return null
        },
      })
      return remaining == null ? o : lowOr(o, remaining, ctx.n('minRemaining'), 'Credit left on the key', 'USD')
    },
  },
  {
    id: 'minimax', name: 'MiniMax', provider: 'MiniMax', category: 'ai',
    what: 'Lists models (GET /v1/models). Free.',
    docs: 'https://platform.minimax.io/docs/api-reference/models/openai/list-models', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'apiKey', label: 'API key', secret: true, required: true }, ...COMMON_FIELDS],
    async run(ctx) {
      return httpCheck(ctx, { url: 'https://api.minimax.io/v1/models', headers: bearer(ctx.v('apiKey')) }, {
        what: 'MiniMax', ok: 'MiniMax accepted the key.',
        // MiniMax reports errors in base_resp.status_code; the HTTP mapping is not documented.
        pre: (r): Outcome | null => {
          const code = Number((r.json as { base_resp?: { status_code?: number } } | null)?.base_resp?.status_code ?? 0)
          if (code === 2049 || code === 1004) return keyBad(`MiniMax refused the key (code ${code}).`)
          if (code === 1008 || code === 2053) return billingBad(`MiniMax: insufficient balance (code ${code}).`)
          if (code === 1002) return quotaBad('MiniMax is limiting requests (code 1002).')
          return null
        },
        test: listed('data', 'MiniMax'),
      })
    },
  },
  {
    id: 'zai', name: 'Z.ai (GLM)', provider: 'Z.ai', category: 'ai',
    what: 'One chat completion with max_tokens 1 (Z.ai documents no free endpoint to test a key).',
    docs: 'https://docs.z.ai/api-reference/introduction', verified: 'docs', tier: 'metered',
    unitCost: 'One completion of a few tokens, billed to the account balance.',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [
      { key: 'apiKey', label: 'API key', secret: true, required: true },
      { key: 'model', label: 'Model', required: true, placeholder: 'glm-4.5-flash' },
      { key: 'plan', label: 'Key type', options: ['general', 'coding plan'], placeholder: 'general' },
      ...COMMON_FIELDS,
    ],
    async run(ctx) {
      const base = ctx.v('plan') === 'coding plan' ? 'https://api.z.ai/api/coding/paas/v4' : 'https://api.z.ai/api/paas/v4'
      return httpCheck(ctx, {
        method: 'POST', url: `${base}/chat/completions`, headers: { ...bearer(ctx.v('apiKey')), 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: ctx.v('model'), max_tokens: 1, messages: [{ role: 'user', content: 'ok' }] }),
      }, {
        what: 'Z.ai', ok: 'Z.ai answered a one-token completion.',
        pre: (r) => {
          const code = String((r.json as { error?: { code?: string | number } } | null)?.error?.code ?? '')
          if (r.http === 429 && (code === '1113')) return billingBad('Z.ai: insufficient balance (1113).')
          if (r.http === 429 && (code === '1308')) return quotaBad('Z.ai: usage limit reached (1308).')
          return null
        },
      })
    },
  },
  {
    id: 'tavily', name: 'Tavily', provider: 'Tavily', category: 'ai',
    what: 'Reads usage and plan limits (GET /usage). No search credit is spent.',
    docs: 'https://docs.tavily.com/documentation/api-reference/endpoint/usage', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'apiKey', label: 'API key', secret: true, required: true, pattern: { re: /^tvly-/, says: 'Tavily keys start with tvly-.' } }, threshold, ...COMMON_FIELDS],
    async run(ctx) {
      let left: number | null = null
      const o = await httpCheck(ctx, { url: 'https://api.tavily.com/usage', headers: bearer(ctx.v('apiKey')) }, {
        what: 'Tavily', ok: 'Tavily accepted the key.',
        pre: (r) => (r.http === 432 || r.http === 433 ? quotaBad(`Tavily: ${r.http === 432 ? 'plan' : 'pay-as-you-go'} limit reached (${r.http}).`) : null),
        test: (r) => {
          const j = r.json as { key?: { usage?: number; limit?: number | null }; account?: { plan_usage?: number; plan_limit?: number | null } } | null
          if (!j?.key && !j?.account) return unexpected('Tavily answered without usage figures.')
          const lim = j.account?.plan_limit ?? j.key?.limit
          const used = j.account?.plan_usage ?? j.key?.usage
          if (typeof lim === 'number' && typeof used === 'number') left = lim - used
          return null
        },
      })
      return left == null ? o : lowOr(o, left, ctx.n('minRemaining'), 'Credits left this period', 'credits')
    },
  },
  {
    id: 'sarvam', name: 'Sarvam AI', provider: 'Sarvam', category: 'ai',
    what: 'Identifies the language of "hello" (POST /text-lid). Sarvam has no free endpoint; this is its cheapest call.',
    docs: 'https://docs.sarvam.ai/api-reference-docs/authentication', verified: 'docs', tier: 'metered',
    unitCost: 'About ₹0.002 a run (₹0.35 per 1,000 characters; this sends 5).',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'apiKey', label: 'API subscription key', secret: true, required: true }, ...COMMON_FIELDS],
    async run(ctx) {
      return httpCheck(ctx, {
        method: 'POST', url: 'https://api.sarvam.ai/text-lid', headers: { 'api-subscription-key': ctx.v('apiKey'), 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: 'hello' }),
      }, {
        what: 'Sarvam', ok: 'Sarvam accepted the key.',
        test: (r) => ((r.json as { language_code?: string } | null)?.language_code ? null : unexpected('Sarvam answered without a language code.')),
      })
    },
  },
  {
    id: 'livekit', name: 'LiveKit', provider: 'LiveKit', category: 'ai',
    what: 'Lists rooms (Twirp RoomService/ListRooms) with a short token that may only list rooms.',
    docs: 'https://docs.livekit.io/reference/other/roomservice-api/', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [
      { key: 'host', label: 'LiveKit URL', required: true, placeholder: 'https://your-project.livekit.cloud', hint: 'A wss:// URL is fine; it is called over https.' },
      { key: 'apiKey', label: 'API key', required: true },
      { key: 'apiSecret', label: 'API secret', secret: true, required: true },
      ...COMMON_FIELDS,
    ],
    leastPrivilege: 'The token MONTRA makes carries only the roomList grant and lives 60 s.',
    caveat: 'LiveKit does not document its error bodies; a bad key is judged by the HTTP status.',
    async run(ctx) {
      const host = ctx.v('host').replace(/^wss?:\/\//, 'https://').replace(/\/$/, '')
      const now = Math.floor(ctx.now / 1000)
      const token = jwtHS256({ iss: ctx.v('apiKey'), nbf: now - 5, exp: now + 60, video: { roomList: true } }, ctx.v('apiSecret'))
      return httpCheck(ctx, { method: 'POST', url: `${host}/twirp/livekit.RoomService/ListRooms`, headers: { ...bearer(token), 'Content-Type': 'application/json' }, body: '{}' }, {
        what: 'LiveKit', ok: 'LiveKit accepted the key and listed rooms.', keepBody: false,
      })
    },
  },
  {
    id: 'agora', name: 'Agora', provider: 'Agora', category: 'ai',
    what: 'Lists projects (GET /dev/v1/projects) with the customer key and secret.',
    docs: 'https://docs.agora.io/en/video-calling/reference/restful-authentication', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'customerId', label: 'Customer ID', required: true }, { key: 'customerSecret', label: 'Customer secret', secret: true, required: true }, ...COMMON_FIELDS],
    caveat: "The answer contains each project's App Certificate, so MONTRA never stores any of it.",
    async run(ctx) {
      return httpCheck(ctx, { url: 'https://api.agora.io/dev/v1/projects', headers: { Authorization: basic(ctx.v('customerId'), ctx.v('customerSecret')) } }, {
        what: 'Agora', ok: 'Agora accepted the customer key.', keepBody: false,
        test: (r) => (Array.isArray((r.json as { projects?: unknown[] } | null)?.projects) ? null : unexpected('Agora answered without a project list.')),
      })
    },
  },
]
