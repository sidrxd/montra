import { getFleet, navCounts } from '@/lib/fleet'
import { SourceBanner } from './source-banner'
import { Empty } from './empty'
import { PageFrame, Shell, SourceStatus } from './shell'
import { Floor } from './floor'
import { Refresh } from './refresh'
import { failedOf } from '@/lib/host-state'

/**
 * The overview is the floor.
 *
 * The headline states the size of the estate; the line beneath it is both the
 * legend and the totals, so learning what an LED means and reading how many are
 * lit is one act. Every other figure on this screen lives on a cabinet.
 */
export async function FleetContent() {
  const fleet = await getFleet()
  const { hosts, alerts, summary, errors, uptime, sources } = fleet
  const firing = alerts.filter((a) => a.state === 'firing')
  const measured = summary.hostsReporting >= 0
  const clouds = new Set(hosts.map((h) => h.cloud).filter(Boolean)).size
  const withFailures = measured ? hosts.filter((h) => (failedOf(h) ?? 0) > 0).length : null

  return (
    <Shell
      current="/"
      counts={navCounts(fleet)}
      status={<SourceStatus metrics={sources.metrics} kuma={sources.uptimeKuma} />}
    >
      {hosts.length === 0 ? (
        <PageFrame title="No inventory" right={<Refresh at={summary.generatedAt} />}>
          <SourceBanner errors={errors} />
          <Empty
            title="Teleport returned no hosts"
            body="MONTRA lists servers with the Teleport sign-in of the machine it runs on, not with yours from the terminal. If that sign-in has expired, run tsh login on that machine and reload. The notice above names the cause."
          />
        </PageFrame>
      ) : (
        <Floor
          hosts={hosts}
          firing={firing}
          paused={summary.alertsPaused}
          pending={alerts.filter((a) => a.state === 'pending').length}
          alertsKnown={sources.grafana}
          uptime={uptime}
          title={`${hosts.length} hosts across ${clouds} clouds`}
          right={<Refresh at={summary.generatedAt} />}
          sub={(
          <ul aria-label="Legend and totals" className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
            <Key led="live" n={measured ? summary.hostsReporting : null} label="reporting" />
            <Key
              led="unknown"
              n={measured ? summary.hostsUnmatched : null}
              label="unresolved"
              title="No metrics instance matches the Teleport name. Not an outage: nothing is known either way."
            />
            <Key led="alarm" n={measured ? summary.hostsSilent : null} label="silent" />
            {/* The display swatch carries the total itself, so the legend shows
                no number that is not data. */}
            <li className="flex items-center gap-2">
              <span className="diag" data-unknown={withFailures == null || undefined}>
                {withFailures != null && withFailures > 0 ? withFailures : ''}
              </span>
              <span>{withFailures == null ? <span className="text-text-faint">Failed units not measured</span> : withFailures === 1 ? 'host with failed units' : 'hosts with failed units'}</span>
            </li>
          </ul>
          )}
        >
          <SourceBanner errors={errors} />
          {!measured && (
            <p className="max-w-[70ch] text-[14px] leading-relaxed text-text-dim">
              Metrics could not be read, so every metrics lamp below is an empty ring rather than a colour.
              {sources.metrics ? '' : ' Set GRAFANA_URL and GRAFANA_TOKEN to light them.'}
            </p>
          )}
        </Floor>
      )}
    </Shell>
  )
}

function Figure({ n }: { n: number | null }) {
  return n == null
    ? <span className="text-text-faint" title="Not measured">—</span>
    : <span className="tnum font-semibold text-text">{n}</span>
}

function Key({ led, n, label, title }: { led: string; n: number | null; label: string; title?: string }) {
  return (
    <li className="flex items-center gap-2" title={title}>
      <span className="led" data-on={led} aria-hidden />
      <span><Figure n={n} /> {label}</span>
    </li>
  )
}
