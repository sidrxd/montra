import type { Host } from './types'

/** Display names for the fleet's `cloud` label values. */
const CLOUD_NAME: Record<string, string> = {
  aws: 'AWS',
  digitalocean: 'DigitalOcean',
  contabo: 'Contabo',
  bacloud: 'Bacloud',
  e2e: 'E2E Networks',
  onprem: 'On-prem',
  oracle: 'Oracle Cloud',
  'other-vps': 'Other VPS',
}
export const UNLABELED = '__none'

export function cloudName(c?: string) {
  if (!c || c === UNLABELED) return 'No cloud label'
  return CLOUD_NAME[c] ?? c
}

/**
 * Failed systemd units, or null when nobody can know.
 * A matched host with no failed series genuinely has zero; an unmatched one is
 * unknown, and must never be shown as zero.
 */
export function failedOf(h: Host): number | null {
  if (h.metrics?.failedUnits != null) return h.metrics.failedUnits
  return h.reporting === true ? 0 : null
}

/** Which lamp the metrics LED shows. */
export function metricsLed(h: Host): 'live' | 'alarm' | 'unknown' {
  return h.reporting === true ? 'live' : h.reporting === false ? 'alarm' : 'unknown'
}

/** The unit's state in words, for screen readers and titles. */
export function stateWords(h: Host) {
  const f = failedOf(h)
  const m =
    h.reporting === true ? 'reporting metrics'
    : h.reporting === false ? 'silent: matched but not delivering metrics'
    : 'unresolved: no metrics instance matches this name'
  const u = f == null ? 'failed units not measured' : f === 0 ? 'no failed units' : `${f} failed unit${f === 1 ? '' : 's'}`
  return `${m}; ${u}`
}
