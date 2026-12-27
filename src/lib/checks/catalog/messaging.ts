import 'server-only'
import { basic } from '../auth'
import { lowOr } from '../judge'
import { COMMON_FIELDS, httpCheck, keyBad, billingBad, unexpected, type Template } from '../template'
import type { Outcome } from '../types'

const threshold = (label: string) => ({ key: 'minBalance', label, placeholder: 'blank: only record it', pattern: { re: /^\d+(\.\d+)?$/, says: 'A number.' } })
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export const MESSAGING: Template[] = [
  {
    id: 'zeptomail', name: 'ZeptoMail (canary email)', provider: 'ZeptoMail (Zoho)', category: 'messaging',
    what: 'Sends one short email to an internal address you give. Passes on 201 with message OK.',
    docs: 'https://www.zoho.com/zeptomail/help/api/email-sending.html', verified: 'docs', tier: 'canary',
    unitCost: 'One email and one ZeptoMail credit per run, to your own inbox.',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [
      { key: 'token', label: 'Send Mail token', secret: true, required: true, hint: 'Without the "Zoho-enczapikey " prefix.' },
      { key: 'host', label: 'API host', placeholder: 'api.zeptomail.com', hint: 'The host shown in your ZeptoMail account (the team\'s accounts use api.zeptomail.com).' },
      { key: 'from', label: 'From address', required: true, placeholder: 'noreply@mail.example.com', pattern: { re: EMAIL, says: 'An email address on a domain verified in ZeptoMail.' } },
      { key: 'to', label: 'Internal test inbox', required: true, placeholder: 'healthcheck@example.com', pattern: { re: EMAIL, says: 'An email address.' } },
      ...COMMON_FIELDS,
    ],
    leastPrivilege: 'A separate Mail Agent token used only for this check.',
    async run(ctx) {
      const host = (ctx.v('host') || 'api.zeptomail.com').replace(/^https?:\/\//, '').replace(/\/.*$/, '')
      return httpCheck(ctx, {
        method: 'POST', url: `https://${host}/v1.1/email`,
        headers: { Authorization: `Zoho-enczapikey ${ctx.v('token').replace(/^Zoho-enczapikey\s+/i, '')}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ from: { address: ctx.v('from'), name: 'MONTRA check' }, to: [{ email_address: { address: ctx.v('to') } }], subject: 'MONTRA ZeptoMail check', textbody: `Sent by MONTRA's ZeptoMail check at ${new Date(ctx.now).toISOString()}. No action needed.` }),
      }, {
        what: 'ZeptoMail', ok: 'ZeptoMail accepted the canary email.',
        pre: (r): Outcome | null => {
          const code = String((r.json as { error?: { code?: string; details?: Array<{ code?: string }> } } | null)?.error?.details?.[0]?.code ?? (r.json as { error?: { code?: string } } | null)?.error?.code ?? '')
          if (/^(TM_4001|SERR_157)$/.test(code)) return keyBad(`ZeptoMail refused the token (${code}).`)
          if (/^(LE_101|LE_102|TM_5001)$/.test(code)) return billingBad(`ZeptoMail credits are expired or used up (${code}).`)
          if (code === 'TM_3601') return { status: 'fail', kind: 'request', reason: "ZeptoMail blocked this server's IP (TM_3601).", ms: 0 }
          return null
        },
        test: (r) => (r.http === 201 && (r.json as { message?: string } | null)?.message === 'OK' ? null : unexpected(`ZeptoMail answered ${r.http} without "OK".`)),
      })
    },
  },
  {
    id: 'postal', name: 'Postal (canary email)', provider: 'Postal', category: 'messaging',
    what: 'Sends one email to an internal address through your Postal server; passes on status success. Postal reports errors in the body.',
    docs: 'https://docs.postalserver.io/developer/api', verified: 'docs', tier: 'canary',
    unitCost: 'One email per run, to your own inbox.',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [
      { key: 'host', label: 'Postal address', required: true, placeholder: 'https://postal.example.com' },
      { key: 'apiKey', label: 'Server API key', secret: true, required: true },
      { key: 'from', label: 'From address', required: true, pattern: { re: EMAIL, says: 'An email address.' } },
      { key: 'to', label: 'Internal test inbox', required: true, pattern: { re: EMAIL, says: 'An email address.' } },
      ...COMMON_FIELDS,
    ],
    async run(ctx) {
      return httpCheck(ctx, {
        method: 'POST', url: `${ctx.v('host').replace(/\/$/, '')}/api/v1/send/message`,
        headers: { 'X-Server-API-Key': ctx.v('apiKey'), 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: [ctx.v('to')], from: ctx.v('from'), subject: 'MONTRA Postal check', plain_body: 'Sent by MONTRA. No action needed.' }),
      }, {
        what: 'Postal', ok: 'Postal accepted the canary email.',
        test: (r) => {
          const j = r.json as { status?: string; data?: { code?: string; message?: string; message_id?: string } } | null
          if (j?.status === 'success') return null
          if (j?.data?.code === 'AccessDenied' || j?.data?.code === 'InvalidServerAPIKey') return keyBad(`Postal refused the key (${j.data.code}).`)
          return unexpected(`Postal answered ${j?.status ?? 'no status'}${j?.data?.code ? ` (${j.data.code})` : ''}.`)
        },
      })
    },
  },
  {
    id: 'sendgrid', name: 'SendGrid (credits)', provider: 'SendGrid', category: 'messaging',
    what: 'Reads the credit balance (GET /v3/user/credits).',
    docs: 'https://www.twilio.com/docs/sendgrid/api-reference/users-api/retrieve-your-credit-balance', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'apiKey', label: 'API key', secret: true, required: true, pattern: { re: /^SG\./, says: 'SendGrid keys start with SG.' } }, { key: 'region', label: 'Region', options: ['global', 'eu'], placeholder: 'global' }, threshold('Warn when credits are under'), ...COMMON_FIELDS],
    leastPrivilege: 'A restricted key with user.credits.read.',
    async run(ctx) {
      let remain: number | null = null
      const o = await httpCheck(ctx, { url: `https://api${ctx.v('region') === 'eu' ? '.eu' : ''}.sendgrid.com/v3/user/credits`, headers: { Authorization: `Bearer ${ctx.v('apiKey')}` } }, {
        what: 'SendGrid', ok: 'SendGrid accepted the key.',
        test: (r) => { const n = (r.json as { remain?: number } | null)?.remain; if (typeof n !== 'number') return unexpected('SendGrid answered without credits.'); remain = n; return null },
      })
      return remain == null ? o : lowOr(o, remain, ctx.n('minBalance'), 'Credits left', 'credits')
    },
  },
  {
    id: 'msg91', name: 'MSG91', provider: 'MSG91', category: 'messaging',
    what: 'Lists SMS templates (GET /api/v5/flows) to prove the auth key; optionally reads a route balance from the legacy balance.php.',
    docs: 'https://docs.msg91.com/sms/list-sms-templates', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [
      { key: 'authKey', label: 'Auth key', secret: true, required: true },
      { key: 'route', label: 'Route type for the balance (optional)', placeholder: '4', hint: 'Only if you want the balance; read from the legacy balance.php.' },
      threshold('Warn when balance is under'),
      ...COMMON_FIELDS,
    ],
    caveat: 'The balance endpoint (balance.php) is only in MSG91\'s older API docs, not the current reference; the key check uses the current one. New auth keys may be IP-restricted: allow montra-host.',
    async run(ctx) {
      const key = await httpCheck(ctx, { url: 'https://control.msg91.com/api/v5/flows', headers: { authkey: ctx.v('authKey'), accept: 'application/json' } }, {
        what: 'MSG91', ok: 'MSG91 accepted the auth key.', keepBody: false,
      })
      if (key.status === 'fail' || !ctx.v('route')) return key
      let bal: number | null = null
      const b = await httpCheck(ctx, { url: `https://api.msg91.com/api/balance.php?authkey=${encodeURIComponent(ctx.v('authKey'))}&type=${encodeURIComponent(ctx.v('route'))}` }, {
        what: 'MSG91', ok: key.reason,
        test: (r) => { const n = Number(r.text.trim()); if (!r.text.trim() || !Number.isFinite(n)) return unexpected('The legacy balance call did not answer with a number.'); bal = n; return null },
      })
      if (b.status === 'fail') return { ...key, status: 'warn', kind: 'unexpected', reason: `${key.reason} The legacy balance call failed: ${b.reason}` }
      return bal == null ? b : lowOr({ ...b, ms: key.ms + b.ms }, bal, ctx.n('minBalance'), 'SMS balance', 'credits')
    },
  },
  {
    id: 'infobip', name: 'Infobip (balance)', provider: 'Infobip', category: 'messaging',
    what: 'Reads the account balance (GET /account/1/balance).',
    docs: 'https://www.infobip.com/docs/api/platform/account-management/balance/get-account-balance', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'base', label: 'Your base URL', required: true, placeholder: 'xxxxxx.api.infobip.com' }, { key: 'apiKey', label: 'API key', secret: true, required: true }, threshold('Warn when balance is under'), ...COMMON_FIELDS],
    async run(ctx) {
      let bal: number | null = null; let cur = ''
      const base = ctx.v('base').replace(/^https?:\/\//, '').replace(/\/.*$/, '')
      const o = await httpCheck(ctx, { url: `https://${base}/account/1/balance`, headers: { Authorization: `App ${ctx.v('apiKey')}`, Accept: 'application/json' } }, {
        what: 'Infobip', ok: 'Infobip returned the balance.',
        test: (r) => { const j = r.json as { balance?: number; currency?: string } | null; if (typeof j?.balance !== 'number') return unexpected('Infobip answered without a balance.'); bal = j.balance; cur = j.currency ?? ''; return null },
      })
      return bal == null ? o : lowOr(o, bal, ctx.n('minBalance'), 'Balance', cur)
    },
  },
  {
    id: 'twilio', name: 'Twilio (account and balance)', provider: 'Twilio', category: 'messaging',
    what: 'Reads the account (status must be active) and its balance.',
    docs: 'https://www.twilio.com/docs/iam/api/account', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [
      { key: 'accountSid', label: 'Account SID', required: true, pattern: { re: /^AC[a-f0-9]{32}$/, says: 'An Account SID starts with AC.' } },
      { key: 'user', label: 'API key SID (or the Account SID)', required: true, hint: 'A Main API key (SK…); Standard keys cannot read the account.' },
      { key: 'secret', label: 'API key secret (or auth token)', secret: true, required: true },
      threshold('Warn when balance is under'),
      ...COMMON_FIELDS,
    ],
    leastPrivilege: 'A Main API key; Twilio does not document a narrower key that can read the account.',
    async run(ctx) {
      const auth = { Authorization: basic(ctx.v('user'), ctx.v('secret')) }
      const sid = ctx.v('accountSid')
      const acct = await httpCheck(ctx, { url: `https://api.twilio.com/2010-04-01/Accounts/${sid}.json`, headers: auth }, {
        what: 'Twilio', ok: 'Twilio accepted the key; the account is active.',
        test: (r) => {
          const s = (r.json as { status?: string } | null)?.status
          return s === 'active' ? null : s === 'suspended' || s === 'closed' ? billingBad(`The Twilio account is ${s}.`) : unexpected(`The Twilio account status is ${s ?? 'missing'}.`)
        },
      })
      if (acct.status === 'fail') return acct
      let bal: number | null = null; let cur = ''
      const b = await httpCheck(ctx, { url: `https://api.twilio.com/2010-04-01/Accounts/${sid}/Balance.json`, headers: auth }, {
        what: 'Twilio', ok: acct.reason,
        test: (r) => { const j = r.json as { balance?: string; currency?: string } | null; const n = Number(j?.balance); if (!Number.isFinite(n)) return unexpected('Twilio answered without a balance.'); bal = n; cur = j?.currency ?? ''; return null },
      })
      return bal == null ? b : lowOr({ ...b, ms: acct.ms + b.ms }, bal, ctx.n('minBalance'), 'Balance', cur)
    },
  },
  {
    id: 'exotel', name: 'Exotel (balance)', provider: 'Exotel', category: 'messaging',
    what: 'Reads the account balance (GET /v1/Accounts/{sid}/Balance.json). Places no call.',
    docs: 'https://developer.exotel.com/docs/voice-v1/api-reference/balance', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [
      { key: 'host', label: 'Region host', options: ['api.exotel.com', 'api.in.exotel.com'], placeholder: 'api.exotel.com', hint: 'Mumbai accounts use api.in.exotel.com; the wrong one looks like a bad key.' },
      { key: 'sid', label: 'Account SID', required: true },
      { key: 'apiKey', label: 'API key', required: true },
      { key: 'apiToken', label: 'API token', secret: true, required: true },
      threshold('Warn when balance (INR) is under'),
      ...COMMON_FIELDS,
    ],
    async run(ctx) {
      let bal: number | null = null
      const o = await httpCheck(ctx, { url: `https://${ctx.v('host') || 'api.exotel.com'}/v1/Accounts/${encodeURIComponent(ctx.v('sid'))}/Balance.json`, headers: { Authorization: basic(ctx.v('apiKey'), ctx.v('apiToken')), Accept: 'application/json' } }, {
        what: 'Exotel', ok: 'Exotel returned the balance.',
        test: (r) => { const n = Number((r.json as { Account?: { BalanceData?: { Balance?: string | number } } } | null)?.Account?.BalanceData?.Balance); if (!Number.isFinite(n)) return unexpected('Exotel answered without a balance.'); bal = n; return null },
      })
      return bal == null ? o : lowOr(o, bal, ctx.n('minBalance'), 'Balance', 'INR')
    },
  },
  {
    id: 'whatsapp', name: 'WhatsApp Cloud API', provider: 'Meta', category: 'messaging',
    what: 'Reads the phone number\'s status and quality rating. CONNECTED and GREEN pass; another rating warns.',
    docs: 'https://developers.facebook.com/docs/whatsapp/cloud-api/reference/phone-numbers', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [
      { key: 'phoneNumberId', label: 'Phone number ID', required: true, pattern: { re: /^\d+$/, says: 'Digits only.' } },
      { key: 'token', label: 'System-user token', secret: true, required: true },
      { key: 'graphVersion', label: 'Graph API version', placeholder: 'v25.0', pattern: { re: /^v\d+\.\d+$/, says: 'Like v25.0.' } },
      ...COMMON_FIELDS,
    ],
    leastPrivilege: 'A system user with whatsapp_business_management.',
    caveat: 'Graph API versions expire (v21.0 on 21 Jan 2027); keep the version field current.',
    async run(ctx) {
      const v = ctx.v('graphVersion') || 'v25.0'
      let quality = ''
      const o = await httpCheck(ctx, { url: `https://graph.facebook.com/${v}/${ctx.v('phoneNumberId')}?fields=quality_rating,verified_name,status`, headers: { Authorization: `Bearer ${ctx.v('token')}` } }, {
        what: 'Meta', ok: 'Meta accepted the token; the number is connected.',
        // Meta reports token problems as error.code 190 (subcode 463 expired, 460 password changed).
        pre: (r) => {
          const e = (r.json as { error?: { code?: number; error_subcode?: number; message?: string } } | null)?.error
          if (e?.code === 190) return keyBad(`Meta refused the token${e.error_subcode === 463 ? ' (expired)' : e.error_subcode === 460 ? ' (password changed)' : ''}.`)
          return null
        },
        test: (r) => {
          const j = r.json as { status?: string; quality_rating?: string } | null
          if (!j) return unexpected('Meta answered without the phone number.')
          if (j.status && j.status !== 'CONNECTED') return unexpected(`The number's status is ${j.status}.`)
          quality = j.quality_rating ?? ''
          return null
        },
      })
      if (o.status !== 'fail' && quality && quality !== 'GREEN') return { ...o, status: 'warn', kind: 'unexpected', reason: `The number's quality rating is ${quality}, not GREEN.` }
      return o
    },
  },
  {
    id: 'telegram-bot', name: 'Telegram bot', provider: 'Telegram', category: 'messaging',
    what: 'getMe: the bot token works. Sends nothing.',
    docs: 'https://core.telegram.org/bots/api#getme', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'token', label: 'Bot token', secret: true, required: true, pattern: { re: /^\d{5,}:[A-Za-z0-9_-]{30,}$/, says: 'A bot token looks like 123456789:AA…' } }, ...COMMON_FIELDS],
    async run(ctx) {
      return httpCheck(ctx, { url: `https://api.telegram.org/bot${ctx.v('token')}/getMe` }, {
        what: 'Telegram', ok: 'Telegram accepted the bot token.',
        // Telegram reports failures as ok:false with a description; the HTTP code is not documented.
        pre: (r) => {
          const j = r.json as { ok?: boolean; description?: string } | null
          return j && j.ok === false ? keyBad(`Telegram: ${j.description ?? 'not ok'}.`) : null
        },
        test: (r) => ((r.json as { ok?: boolean; result?: { username?: string } } | null)?.ok ? null : unexpected('Telegram did not confirm the bot.')),
      })
    },
  },
]

