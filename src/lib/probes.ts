import 'server-only'
import { io } from 'next/cache'
import { query } from './grafana'
import { configuredSources } from './config'
import { requireUser } from './auth/dal'

/**
 * Grafana's blackbox probes of public names: the second outside check, next to
 * Uptime Kuma. They run from probe-host, inside the estate, and their
 * results reach us through the same Grafana pipeline as every other metric -
 * so they share its failures, which is why they complement Uptime Kuma rather
 * than replace it.
 *
 * Only the two public jobs count. The 535 blackbox_tcp_traccar probes test
 * localhost ports and say nothing about whether a name answers.
 */
const HTTP_JOB = 'job="prometheus.scrape.blackbox_public_http"'
const TLS_JOB = 'job="prometheus.scrape.blackbox_public_tls"'

export interface ProbeResult {
  /** Every HTTP probe of this name passed. The module accepts 2xx, 3xx and 4xx,
   *  because all of them prove nginx and the app behind it answered. */
  ok: boolean
  /** Status code of the worst probe. 0 means nothing answered at all. */
  status: number | null
  /** Whole days until the certificate expires, from the TLS probe. Negative once expired. */
  certDays: number | null
}

export type Probes =
  | { state: 'unavailable' }
  | { state: 'error'; message: string }
  | { state: 'ok'; byName: Record<string, ProbeResult> }

/** https://api.example.com/ and api.example.com:443 both name api.example.com. */
function nameOf(instance: string | undefined): string {
  if (!instance) return ''
  if (instance.includes('://')) {
    try { return new URL(instance).hostname.toLowerCase() } catch { return '' }
  }
  return instance.replace(/:\d+$/, '').toLowerCase()
}

export async function getProbes(): Promise<Probes> {
  // A live read stamped with the time it happened: tell Next this is request-time
  // work, so it stops prerendering here instead of baking a timestamp into the page.
  await io()
  // Close to the data: nothing is read for a visitor who is not signed in.
  await requireUser()
  if (!(await configuredSources()).metrics) return { state: 'unavailable' }
  try {
    const [success, codes, certs] = await Promise.all([
      query(`probe_success{${HTTP_JOB}}`),
      query(`probe_http_status_code{${HTTP_JOB}}`),
      query(`probe_ssl_earliest_cert_expiry{${TLS_JOB}}`),
    ])
    const codeOf = new Map(codes.map((r) => [r.metric.instance, r.value]))

    // A name can carry more than one probe (http:// and https://). The worst wins:
    // one failing probe is a failing name.
    const byName: Record<string, ProbeResult> = {}
    for (const r of success) {
      const n = nameOf(r.metric.instance)
      if (!n) continue
      const ok = r.value === 1
      const was = byName[n]
      if (!was || (was.ok && !ok)) byName[n] = { ok, status: codeOf.get(r.metric.instance) ?? null, certDays: was?.certDays ?? null }
    }

    // Certificate dates only decorate a name that is probed for liveness; a TLS
    // probe alone does not make a name "watched".
    const now = Date.now() / 1000
    for (const r of certs) {
      const p = byName[nameOf(r.metric.instance)]
      if (p && Number.isFinite(r.value)) p.certDays = Math.floor((r.value - now) / 86400)
    }
    return { state: 'ok', byName }
  } catch (e) {
    return { state: 'error', message: e instanceof Error ? e.message : String(e) }
  }
}
