// Shapes are taken from the real sources, not invented:
//   - TeleportNode mirrors `tsh ls --format=json` on this cluster (77 nodes, verified).
//   - Label keys are the ones actually present; the fleet's own taxonomy is the IA.

/** Raw entry as `tsh ls --format=json` emits it. */
export interface TeleportNodeRaw {
  kind: string
  version: string
  metadata: {
    name: string                       // UUID, not the hostname
    labels?: Record<string, string>
    expires?: string                   // heartbeat TTL - absence means not connected
    revision?: string
  }
  spec: {
    addr: string                       // empty for tunnel nodes
    hostname: string
    use_tunnel?: boolean
    version?: string
  }
}

/** The fleet's own label taxonomy. Values observed on 2026-12-15. */
export type Cloud = 'aws' | 'bacloud' | 'contabo' | 'digitalocean' | 'e2e' | 'onprem' | 'oracle' | 'other-vps'
export type Environment = 'production' | 'staging' | 'beta' | 'test' | 'unknown'
export type Role =
  | 'analytics' | 'application' | 'cache' | 'databases' | 'ftp' | 'gateway' | 'geo'
  | 'gps-server' | 'idle' | 'ingest' | 'monitoring' | 'mq' | 'reporting' | 'routing'
  | 'video-streaming' | 'web' | 'worker'

/** A host, after Teleport inventory and metrics have been joined. */
export interface Host {
  id: string
  hostname: string
  teleportName: string
  addr: string | null
  viaTunnel: boolean
  cloud?: Cloud | string
  environment?: Environment | string
  product?: string
  role?: Role | string
  /** Present in Teleport's inventory right now. */
  enrolled: boolean
  /**
   * Reporting metrics to the monitoring stack.
   *   true  - a metrics instance was matched to this host
   *   false - matched, and confirmed not delivering
   *   null  - could not be determined; see reportingNote
   *
   * null is common and must never be rendered as "silent". Teleport's hostname
   * and the OS hostname differ on roughly 28 hosts here (celery-1 reports as
   * ip-10-0-1-23, vps-1 as tracking), so a failed match says nothing about
   * whether that host is delivering.
   */
  reporting: boolean | null
  /** Why a host is not reporting, when that can be determined. */
  reportingNote?: string
  metrics?: HostMetrics
}

export interface HostMetrics {
  cpuPct?: number
  memPct?: number
  diskPct?: number
  load1?: number
  uptimeSeconds?: number
  /** Distinct systemd units in a failed state. */
  failedUnits?: number
  containers?: number
  /** server_names this host's nginx serves. */
  vhosts?: string[]
}

export type Severity = 'critical' | 'warning' | 'info' | 'ok'

export interface AlertRule {
  uid: string
  title: string
  folder: string
  group: string
  state: 'firing' | 'pending' | 'inactive' | 'nodata' | 'error' | 'paused'
  health: string
  severity: Severity
  lastEvaluation?: string
  evaluationMs?: number
  error?: string | null
}

export interface ServiceUrl {
  host: string
  serverName: string
  /** Set once probed; null while unknown. Never guessed. */
  https?: boolean | null
  httpVersion?: string | null
  statusCode?: number | null
}

/** A value the UI must never render as a number it cannot stand behind. */
export type Unknown<T> = T | null

export interface FleetSummary {
  hostsEnrolled: number
  hostsReporting: number
  /** Matched to a metrics instance and confirmed not delivering. */
  hostsSilent: number
  /**
   * Teleport nodes whose metrics identity could not be resolved at all.
   * These are NOT silent — the estate uses two naming schemes and the join
   * cannot bridge them. Shown separately so the number is never mistaken for
   * an outage.
   */
  hostsUnmatched: number
  /** Metric instances with no Teleport node — the other half of the same gap. */
  instancesUnmatched: number
  alertsFiring: number
  alertsPaused: number
  vhostCount: number
  /** null when the source could not be reached, so the UI can say so. */
  stale: boolean
  generatedAt: string
  sourceErrors: string[]
}

export interface Container {
  name: string
  image: string
  /** The metrics instance. May be a raw address when the host is unidentified. */
  host: string
  /** True when `host` is an address rather than a hostname — the label collision. */
  hostUnidentified: boolean
}
