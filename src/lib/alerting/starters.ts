/**
 * Rule starters: the alerts this estate actually needs, each with the right no-data
 * behaviour. `{sel}` is replaced by the host selection (`,instance=~"..."`, or nothing for
 * every host); a bare metric writes it as `{{sel}}`. Pure data, shared by server and browser.
 */
import type { NoDataState, Op } from './model'

export interface Starter {
  id: string
  title: string
  blurb: string
  expr: string
  op: Op
  threshold: number
  for: string
  noDataState: NoDataState
  severity: 'critical' | 'major' | 'minor' | 'info'
  summary: string
  description: string
  /** Why this no-data choice, said once in the editor. */
  noDataWhy: string
}

const FS = 'fstype!~"tmpfs|overlay|squashfs|nsfs|aufs",mountpoint!~"/boot.*|/run.*|/sys.*|/proc.*|/dev.*"'

export const STARTERS: Starter[] = [
  {
    id: 'host-quiet', title: 'Host stopped reporting', blurb: 'A host whose agent stopped sending metrics.',
    expr: 'max by (instance) (max_over_time(up{job="integrations/unix"{sel}}[30m])) unless max by (instance) (up{job="integrations/unix"{sel}})',
    op: 'gt', threshold: 0, for: '5m', noDataState: 'OK', severity: 'major',
    summary: '{{ $labels.instance }} stopped reporting metrics',
    description: '{{ $labels.instance }} sent metrics in the last 30 minutes but has sent none for the last few. Check the agent (alloy) and the host.',
    noDataWhy: 'The query only returns hosts that went quiet, so no data means every host is reporting.',
  },
  {
    id: 'disk', title: 'Disk filling up', blurb: 'One rule for every filesystem, instead of a ladder of thresholds.',
    expr: `100 - (node_filesystem_avail_bytes{${FS}{sel}} * 100 / node_filesystem_size_bytes{${FS}{sel}})`,
    op: 'gt', threshold: 90, for: '10m', noDataState: 'NoData', severity: 'major',
    summary: 'Disk {{ $labels.mountpoint }} on {{ $labels.instance }} is {{ printf "%.0f" $values.B.Value }}% full',
    description: '{{ $labels.mountpoint }} on {{ $labels.instance }} has passed the threshold. Free space or grow the volume before it fills.',
    noDataWhy: 'This measures every filesystem, so no data means the metrics stopped: shown as unknown, not as fine.',
  },
  {
    id: 'unit-failed', title: 'systemd unit failed', blurb: 'Any service systemd marks as failed.',
    expr: 'systemd_unit_state{state="failed"{sel}} == 1',
    op: 'gt', threshold: 0, for: '2m', noDataState: 'OK', severity: 'major',
    summary: '{{ $labels.name }} failed on {{ $labels.instance }}',
    description: 'systemd reports {{ $labels.name }} as failed on {{ $labels.instance }}. Check: systemctl status {{ $labels.name }}',
    noDataWhy: 'The query only returns failed units, so no data means nothing has failed.',
  },
  {
    id: 'unit-stuck', title: 'systemd unit stuck activating', blurb: 'Crash loops that never reach "failed".',
    expr: 'systemd_unit_state{state="activating"{sel}} == 1',
    op: 'gt', threshold: 0, for: '15m', noDataState: 'OK', severity: 'minor',
    summary: '{{ $labels.name }} stuck starting on {{ $labels.instance }}',
    description: '{{ $labels.name }} has been activating for 15 minutes on {{ $labels.instance }}, which usually means a restart loop.',
    noDataWhy: 'Only stuck units are returned, so no data is the healthy case.',
  },
  {
    id: 'endpoint-down', title: 'Public endpoint down', blurb: 'A blackbox probe failing from the monitoring side.',
    expr: 'probe_success{job=~"blackbox.*"{sel}} == 0',
    op: 'gt', threshold: -1, for: '3m', noDataState: 'OK', severity: 'critical',
    summary: '{{ $labels.instance }} is not answering',
    description: 'The probe of {{ $labels.instance }} has failed for 3 minutes.',
    noDataWhy: 'Only failing probes are returned, so no data means every probe passes.',
  },
  {
    id: 'cert-expiry', title: 'Certificate expiring', blurb: 'TLS certificates close to expiry.',
    expr: '(probe_ssl_earliest_cert_expiry{{sel}} - time()) / 86400',
    op: 'lt', threshold: 14, for: '1h', noDataState: 'NoData', severity: 'minor',
    summary: 'Certificate for {{ $labels.instance }} expires in {{ printf "%.0f" $values.B.Value }} days',
    description: 'Renew it: check certbot on the host that serves {{ $labels.instance }}.',
    noDataWhy: 'This measures every probed certificate, so no data means the probes stopped.',
  },
  {
    id: 'container-restarts', title: 'Container restarting', blurb: 'A container seen restarting repeatedly.',
    expr: 'changes(container_start_time_seconds{name!=""{sel}}[15m])',
    op: 'gt', threshold: 2, for: '5m', noDataState: 'OK', severity: 'minor',
    summary: 'Container {{ $labels.name }} on {{ $labels.instance }} keeps restarting',
    description: '{{ $labels.name }} restarted more than twice in 15 minutes on {{ $labels.instance }}.',
    noDataWhy: 'Hosts without containers return nothing; that is not a problem.',
  },
  {
    id: 'replica-lag', title: 'Database replica behind', blurb: 'PostgreSQL replication lag.',
    expr: 'pg_replication_lag_seconds{{sel}}',
    op: 'gt', threshold: 300, for: '10m', noDataState: 'NoData', severity: 'major',
    summary: 'Replica {{ $labels.instance }} is {{ printf "%.0f" $values.B.Value }} s behind',
    description: 'Replication on {{ $labels.instance }} is lagging. Check the primary, the network and the replica.',
    noDataWhy: 'This measures replicas that exist, so no data means the exporter stopped.',
  },
  {
    id: 'backup-missing', title: 'Backup missing', blurb: 'No completed pgBackRest backup recently.',
    expr: 'pgbackrest_backup_since_last_completion_seconds{{sel}} / 3600',
    op: 'gt', threshold: 26, for: '30m', noDataState: 'NoData', severity: 'major',
    summary: 'No backup on {{ $labels.instance }} for {{ printf "%.0f" $values.B.Value }} hours',
    description: 'The last completed backup is older than a day. Check the backup job.',
    noDataWhy: 'No data here means backups are not being measured, which is itself worth knowing.',
  },
]

/** Fill the host selection into a starter's query. Hosts become an instance regex; none means every host. */
export function starterExpr(s: Starter, hosts: string[]): string {
  const esc = (h: string) => h.replace(/[.*+?^${}()|[\]\\]/g, '\\\\$&')
  const sel = hosts.length ? `,instance=~"${hosts.map(esc).join('|')}"` : ''
  return s.expr.replaceAll('{sel}', sel).replace(/\{,/g, '{')
}
