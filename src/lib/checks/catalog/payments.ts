import 'server-only'
import { createHash } from 'node:crypto'
import { basic } from '../auth'
import { COMMON_FIELDS, has, httpCheck, keyBad, unexpected, type Template } from '../template'

export const PAYMENTS: Template[] = [
  {
    id: 'razorpay', name: 'Razorpay', provider: 'Razorpay', category: 'payments',
    what: 'Lists one order (GET /v1/orders?count=1): read-only, proves the key pair is accepted.',
    docs: 'https://razorpay.com/docs/api/orders/fetch-all', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'keyId', label: 'Key ID', required: true, pattern: { re: /^rzp_(live|test)_\w+$/, says: 'Razorpay key IDs start with rzp_live_ or rzp_test_.' } }, { key: 'keySecret', label: 'Key secret', secret: true, required: true }, ...COMMON_FIELDS],
    leastPrivilege: 'Razorpay has no read-only keys: this key can also create orders and refunds. Keep it out of anything else.',
    async run(ctx) {
      return httpCheck(ctx, { url: 'https://api.razorpay.com/v1/orders?count=1', headers: { Authorization: basic(ctx.v('keyId'), ctx.v('keySecret')) } }, {
        what: 'Razorpay', ok: 'Razorpay accepted the key.', keepBody: false, // order data
        // Razorpay documents a bad key as 400 BAD_REQUEST_ERROR "The api key provided is invalid".
        pre: (r) => (r.http === 400 && has(r.text, 'api key provided is invalid', 'Authentication failed') ? keyBad('Razorpay says the API key is invalid.') : null),
        test: (r) => ((r.json as { entity?: string } | null)?.entity === 'collection' ? null : unexpected('Razorpay answered, but not with a list of orders.')),
      })
    },
  },
  {
    id: 'stripe', name: 'Stripe', provider: 'Stripe', category: 'payments',
    what: 'Reads the balance (GET /v1/balance): read-only.',
    docs: 'https://docs.stripe.com/api/balance/balance_retrieve', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'key', label: 'Restricted key', secret: true, required: true, pattern: { re: /^(rk|sk)_(live|test)_\w+$/, says: 'A Stripe key starts with rk_live_ (restricted) or sk_live_.' } }, { key: 'mode', label: 'Expect', options: ['live', 'test'], placeholder: 'live' }, ...COMMON_FIELDS],
    leastPrivilege: 'A restricted key (rk_live_…) with only Balance: Read.',
    async run(ctx) {
      return httpCheck(ctx, { url: 'https://api.stripe.com/v1/balance', headers: { Authorization: basic(ctx.v('key'), '') } }, {
        what: 'Stripe', ok: 'Stripe accepted the key and returned the balance.',
        test: (r) => {
          const j = r.json as { object?: string; livemode?: boolean } | null
          if (j?.object !== 'balance') return unexpected('Stripe answered, but not with a balance.')
          const live = (ctx.v('mode') || 'live') === 'live'
          return j.livemode === live ? null : unexpected(`The key is a ${j.livemode ? 'live' : 'test'}-mode key; this check expects ${live ? 'live' : 'test'}.`)
        },
      })
    },
  },
  {
    id: 'cashfree-pg', name: 'Cashfree Payments', provider: 'Cashfree', category: 'payments',
    what: 'Fetches one known order (GET /pg/orders/{order_id}): read-only. There is no documented list call.',
    docs: 'https://www.cashfree.com/docs/api-reference/payments/latest/orders/get-order', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [
      { key: 'clientId', label: 'Client ID', required: true },
      { key: 'clientSecret', label: 'Client secret', secret: true, required: true },
      { key: 'orderId', label: 'A real order ID', required: true, hint: 'Any past order; the check only reads it.' },
      { key: 'apiVersion', label: 'x-api-version', placeholder: '2026-01-01' },
      ...COMMON_FIELDS,
    ],
    leastPrivilege: 'Cashfree documents no read-only keys.',
    caveat: 'Set x-api-version to the version your integration uses (Developers › API keys in the Cashfree dashboard).',
    async run(ctx) {
      return httpCheck(ctx, {
        url: `https://api.cashfree.com/pg/orders/${encodeURIComponent(ctx.v('orderId'))}`,
        headers: { 'x-client-id': ctx.v('clientId'), 'x-client-secret': ctx.v('clientSecret'), 'x-api-version': ctx.v('apiVersion') || '2026-01-01' },
      }, {
        what: 'Cashfree', ok: 'Cashfree accepted the keys and returned the order.', keepBody: false,
        test: (r) => ((r.json as { order_id?: string } | null)?.order_id ? null : unexpected('Cashfree answered without the order.')),
      })
    },
  },
  {
    id: 'phonepe', name: 'PhonePe', provider: 'PhonePe', category: 'payments',
    what: 'Requests an OAuth token (client credentials). Creates no payment.',
    docs: 'https://developer.phonepe.com/payment-gateway/website-integration/standard-checkout/api-integration/api-reference/authorization', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [
      { key: 'clientId', label: 'Client ID', required: true },
      { key: 'clientVersion', label: 'Client version', required: true, placeholder: '1' },
      { key: 'clientSecret', label: 'Client secret', secret: true, required: true },
      ...COMMON_FIELDS,
    ],
    leastPrivilege: 'PhonePe documents no read-only credentials.',
    caveat: 'PhonePe documents a wrong-credential answer as 404 Key_not_configured but not its exact body; confirm once with a wrong secret.',
    async run(ctx) {
      return httpCheck(ctx, {
        method: 'POST', url: 'https://api.phonepe.com/apis/identity-manager/v1/oauth/token',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: ctx.v('clientId'), client_version: ctx.v('clientVersion'), client_secret: ctx.v('clientSecret'), grant_type: 'client_credentials' }).toString(),
      }, {
        what: 'PhonePe', ok: 'PhonePe issued a token.', keepBody: false,
        pre: (r) => (r.http === 404 || has(r.text, 'Key_not_configured') ? keyBad('PhonePe does not recognise the credentials (Key_not_configured).') : null),
        test: (r) => ((r.json as { access_token?: string } | null)?.access_token ? null : unexpected('PhonePe answered without a token.')),
      })
    },
  },
  {
    id: 'payu', name: 'PayU (India)', provider: 'PayU', category: 'payments',
    what: 'Verifies one known past transaction (verify_payment). Read-only.',
    docs: 'https://docs.payu.in/reference/verify_payment_api', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [
      { key: 'key', label: 'Merchant key', required: true },
      { key: 'salt', label: 'Salt', secret: true, required: true },
      { key: 'txnid', label: 'A real past transaction ID', required: true, hint: 'A dummy ID cannot tell bad credentials from "not found".' },
      ...COMMON_FIELDS,
    ],
    leastPrivilege: 'PayU documents no read-only credentials.',
    caveat: "PayU does not document its answer to a bad key or hash; this check passes only on status 1 for the transaction you give.",
    async run(ctx) {
      const command = 'verify_payment'
      const hash = createHash('sha512').update(`${ctx.v('key')}|${command}|${ctx.v('txnid')}|${ctx.v('salt')}`).digest('hex')
      return httpCheck(ctx, {
        method: 'POST', url: 'https://info.payu.in/merchant/postservice.php?form=2',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ key: ctx.v('key'), command, var1: ctx.v('txnid'), hash }).toString(),
      }, {
        what: 'PayU', ok: 'PayU verified the transaction.', keepBody: false,
        test: (r) => (Number((r.json as { status?: number | string } | null)?.status) === 1 ? null : unexpected('PayU did not confirm the transaction: wrong key or salt, or the transaction ID is not theirs.')),
      })
    },
  },
]

