import 'server-only'
import { COMMON_FIELDS, has, httpCheck, keyBad, unexpected, type Template } from '../template'
import { passOrSlow } from '../judge'

export const KYC: Template[] = [
  {
    id: 'cashfree-secureid', name: 'Cashfree Secure ID (DigiLocker)', provider: 'Cashfree', category: 'kyc',
    what: 'Asks for a verification that does not exist. "verification_id_value_invalid" (404) means Cashfree accepted the keys; 401 means it did not.',
    docs: 'https://www.cashfree.com/docs/api-reference/vrs/v2/digilocker/get-digilocker-verification-status', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'clientId', label: 'Client ID', required: true }, { key: 'clientSecret', label: 'Client secret', secret: true, required: true }, ...COMMON_FIELDS],
    leastPrivilege: 'Secure ID keys only (not Payment Gateway keys).',
    caveat: "Cashfree does not say whether a status lookup is billed; confirm with them before running it often. Secure ID may also require this server's IP to be whitelisted.",
    async run(ctx) {
      return httpCheck(ctx, {
        url: `https://api.cashfree.com/verification/digilocker?verification_id=montra-check-${Math.floor(ctx.now / 1000)}`,
        headers: { 'x-client-id': ctx.v('clientId'), 'x-client-secret': ctx.v('clientSecret') },
      }, {
        what: 'Cashfree Secure ID', ok: 'Cashfree accepted the keys.', keepBody: false,
        pre: (r) => {
          if (r.http === 404 && has(r.text, 'verification_id_value_invalid')) return passOrSlow('Cashfree accepted the keys (the made-up verification was not found, as intended).', r.http, r.ms, ctx.warnMs)
          if (r.http === 401 || has(r.text, 'authentication_failed')) return keyBad('Cashfree refused the Secure ID keys.')
          if (r.http === 422 && has(r.text, 'balance')) return { status: 'fail', kind: 'billing', reason: 'Cashfree Secure ID: insufficient balance.', ms: 0 }
          return null
        },
        test: () => unexpected('Cashfree answered 2xx for a verification that should not exist.'),
      })
    },
  },
  {
    id: 'quicko', name: 'Quicko (Connect)', provider: 'Quicko', category: 'kyc',
    what: 'Authenticates (POST /authenticate) and expects an access token.',
    docs: 'https://developer.quicko.com/projects/connect/api-reference/authentication/authentication', verified: 'docs', tier: 'free',
    defaultSchedule: { kind: 'daily', at: '07:00' },
    fields: [{ key: 'apiKey', label: 'API key', required: true, pattern: { re: /^key_(live|test)_/, says: 'Quicko keys start with key_live_ or key_test_.' } }, { key: 'apiSecret', label: 'API secret', secret: true, required: true }, ...COMMON_FIELDS],
    caveat: 'Quicko does not document its answer to a bad key; anything without a token fails.',
    async run(ctx) {
      return httpCheck(ctx, { method: 'POST', url: 'https://api.quicko.com/authenticate', headers: { 'x-api-key': ctx.v('apiKey'), 'x-api-secret': ctx.v('apiSecret') } }, {
        what: 'Quicko', ok: 'Quicko issued a token.', keepBody: false,
        test: (r) => ((r.json as { data?: { access_token?: string } } | null)?.data?.access_token ? null : unexpected('Quicko answered without a token.')),
      })
    },
  },
]
