import 'server-only'
import { call } from './http'
import { jwtSigned } from './sign'

export { basic, jwtHS256, jwtSigned, sigv4, type AwsCreds } from './sign'

/* ------------------------------------------------- Google service account token */

export interface ServiceAccount { client_email: string; private_key: string; project_id?: string; token_uri?: string }

/** Parse a service-account JSON; a reason when it is not one. */
export function parseServiceAccount(raw: string): { sa?: ServiceAccount; problem?: string } {
  try {
    const j = JSON.parse(raw) as Partial<ServiceAccount> & { type?: string }
    if (j.type !== 'service_account' || !j.client_email || !j.private_key) return { problem: 'That is not a Google service-account JSON (it needs type, client_email and private_key).' }
    return { sa: j as ServiceAccount }
  } catch {
    return { problem: 'The service-account JSON does not parse.' }
  }
}

/**
 * Exchange a service account for an access token (OAuth 2.0 JWT bearer grant). Not cached:
 * a check that runs it is also checking that the exchange still works.
 */
export async function googleToken(sa: ServiceAccount, scopes: string[]) {
  const now = Math.floor(Date.now() / 1000)
  const aud = sa.token_uri || 'https://oauth2.googleapis.com/token'
  const assertion = jwtSigned('RS256', { iss: sa.client_email, scope: scopes.join(' '), aud, iat: now, exp: now + 3600 }, sa.private_key)
  const res = await call({
    method: 'POST', url: aud,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
  })
  const token = (res.json as { access_token?: string } | null)?.access_token
  return { res, token }
}
