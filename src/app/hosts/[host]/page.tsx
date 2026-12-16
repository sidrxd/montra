import { Suspense } from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getHostDetail } from '@/lib/host-detail'
import { PageFrame, Shell, SourceStatus } from '@/components/dashboard/shell'
import { Refresh } from '@/components/dashboard/refresh'
import { CopyCommand } from '@/components/dashboard/copy-command'
import { Meter } from '@/components/dashboard/meter'
import { Stat, StatRow } from '@/components/dashboard/stat'
import { SourceBanner } from '@/components/dashboard/source-banner'
import { FleetSkeleton } from '@/components/dashboard/fleet-skeleton'
import { configuredSources } from '@/lib/config'
import { getCurrentUser } from '@/lib/auth/dal'
import { TERMINAL_ROLE } from '@/lib/terminal/gate'
import Link from 'next/link'
import { SquareTerminal } from 'lucide-react'
import hostLogins from '@/data/host-logins.json'
import { cloudName } from '@/lib/host-state'

/**
 * One host, pulled out of its cabinet onto the bench.
 *
 * The header is that host's faceplate drawn large: the same metrics LED, the
 * same diagnostic display, its labels as tape. Below it, its readings.
 */
async function Content({ params }: { params: Promise<{ host: string }> }) {
  // Awaiting params here, inside Suspense, rather than in Page: Next 16 with
  // cacheComponents treats a params read outside the boundary as blocking.
  const { host: name } = await params
  const d = await getHostDetail(decodeURIComponent(name))
  if (!d) notFound()
  const sources = await configuredSources()
  const me = await getCurrentUser()
  const { host, vitals } = d
  // The login that worked on this server in the last fleet sweep; ops on most.
  const login = host ? ((hostLogins as Record<string, string>)[host.hostname] ?? 'ops') : ''
  const title = host?.hostname ?? d.instance ?? name
  const failed = d.resolved ? d.failedUnits.length : null
  const led = d.resolved ? 'live' : 'unknown'

  return (
    <Shell current="/hosts" status={<SourceStatus metrics={sources.metrics} kuma={sources.uptimeKuma} />}>
      <PageFrame title={title} crumbs={[{ href: '/hosts', label: 'Hosts' }]} right={<Refresh at={new Date().toISOString()} />}>

        {/* The faceplate, at bench scale. */}
        <section aria-label="Host summary" className="cabinet rounded-[4px] p-[5px]">
          <div className="flex bg-rail">
            <span className="rail shrink-0" aria-hidden />
            <div className="face flex min-w-0 flex-1 flex-wrap items-center gap-x-5 gap-y-3 px-4 py-4 md:px-5">
              <div className="flex items-center gap-2" aria-hidden>
                <span className="led" data-on={led} />
                <span className="led" data-on="locate" />
              </div>
              <div className="min-w-0">
                <p className="text-[15px] text-text">
                  {d.resolved ? 'Reporting metrics' : host ? 'Unresolved: no metrics matched to this name' : 'Reporting metrics, but not in Teleport'}
                  {host && host.teleportName !== host.hostname && <span className="text-text-faint">, server label {host.teleportName}</span>}
                </p>
              </div>
              <div className="ml-auto flex items-center gap-2.5">
                <span className="text-[13px] text-text-faint">Failed units</span>
                <span
                  className="diag h-[22px] min-w-[38px] text-[16px]"
                  data-unknown={failed == null || undefined}
                  aria-label={failed == null ? 'not measured' : String(failed)}
                >
                  {failed == null ? '' : failed}
                </span>
              </div>
              <div className="flex basis-full flex-wrap items-center gap-1.5">
                {host?.environment && <span className="tape">{host.environment}</span>}
                {host?.product && <span className="tape">{host.product}</span>}
                {host?.role && <span className="tape">{host.role}</span>}
                {host?.cloud && <span className="tape">{cloudName(host.cloud)}</span>}
                {d.uname?.release && (
                  <span className="ml-1 text-[13px] text-text-faint">
                    {d.uname.sysname} {d.uname.release}, {d.uname.machine}
                  </span>
                )}
                {host && <CopyCommand command={`tsh ssh ${login}@${host.hostname}`} />}
                {host && me?.role === TERMINAL_ROLE && (
                  <Link
                    href={`/terminal?host=${encodeURIComponent(host.hostname)}&login=${encodeURIComponent(login)}`}
                    className="switch h-8 border-cabinet-edge bg-cabinet text-text"
                  >
                    <SquareTerminal className="size-4" aria-hidden /> Open terminal
                  </Link>
                )}
              </div>
            </div>
            <span className="rail shrink-0" aria-hidden />
          </div>
        </section>

        <SourceBanner errors={d.errors} />

        {!host && (
          <Notice title="No Teleport node matches this name">
            <code className="text-text">{d.instance}</code> is reporting metrics, but no node in Teleport is
            registered under it. This is the other half of the naming gap: db1&rsquo;s node is registered as{' '}
            <code className="text-text">reporting-1</code>, and nothing links the two. Everything
            below is real; only the identity is unmatched.
          </Notice>
        )}

        {!d.resolved ? (
          <Notice title="No metrics could be matched to this host">
            Teleport knows this node, but nothing in the metrics store reports under{' '}
            <code className="text-text">{host?.hostname}</code>
            {host && host.teleportName !== host.hostname && <> or <code className="text-text">{host.teleportName}</code></>}.
            Its OS hostname is almost certainly different. That makes this host <strong className="font-medium text-text">unresolved</strong>,
            not silent: it may well be delivering metrics under another name, and nothing below can be shown until
            the two names are linked.
          </Notice>
        ) : (
          <>
            <StatRow>
              <Meter label="CPU" pct={vitals.cpuBusyPct} detail={vitals.cores ? `${vitals.cores} cores` : undefined} />
              <Meter label="Memory" pct={vitals.memUsedPct} detail={vitals.memTotalGb ? `${vitals.memTotalGb} GB total` : undefined} />
              <Meter label="Root disk" pct={vitals.rootDiskPct} detail="Mounted at /" />
              <Stat label="Load" value={vitals.load1 ?? null} hint="1-minute average" />
              <Stat label="Uptime" value={vitals.uptimeDays != null ? Math.round(vitals.uptimeDays) : null} hint="days" />
              <Stat
                label="Containers"
                value={d.containers.length}
                hint={d.containers.length ? 'running under Docker' : 'none reported'}
              />
            </StatRow>

            <div className="grid items-start gap-5 lg:grid-cols-2">
              {d.failedUnits.length > 0 && (
                <Rack title="Failed units" count={d.failedUnits.length}>
                  {d.failedUnits.map((u) => (
                    <li key={u} className="face flex h-8 items-center gap-2.5 px-3">
                      <span className="led" data-on="warn" aria-hidden />
                      <span className="font-plate text-[14.5px] font-medium text-text">{u}</span>
                    </li>
                  ))}
                </Rack>
              )}

              {d.containers.length > 0 && (
                <Rack title="Containers" count={d.containers.length}>
                  {d.containers.map((c) => (
                    <li key={c.name} className="face flex h-8 items-center justify-between gap-4 px-3">
                      <span className="font-plate text-[14.5px] font-medium text-text">{c.name}</span>
                      <span className="truncate text-[12.5px] text-text-faint" title={c.image}>{c.image || '—'}</span>
                    </li>
                  ))}
                </Rack>
              )}

              {d.vhosts.length > 0 && (
                <Rack title="Serves" count={d.vhosts.length} wide>
                  <li className="face columns-1 gap-x-8 px-3 py-2.5 text-[14px] sm:columns-2 lg:columns-3">
                    {d.vhosts.map((v) => <div key={v} className="break-inside-avoid py-[3px] text-text-dim">{v}</div>)}
                  </li>
                </Rack>
              )}
            </div>
          </>
        )}
      </PageFrame>
    </Shell>
  )
}

function Rack({ title, count, wide, children }: { title: string; count: number; wide?: boolean; children: React.ReactNode }) {
  return (
    <section className={['cabinet rounded-[4px] p-[5px]', wide ? 'lg:col-span-2' : ''].join(' ')}>
      <header className="flex h-9 items-center justify-between px-2">
        <h2 className="font-plate text-[16px] font-semibold text-text">{title}</h2>
        <span className="font-plate tnum text-[14px] text-text-faint">{count}</span>
      </header>
      <ul className="flex flex-col gap-px bg-rail">{children}</ul>
    </section>
  )
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="cabinet rounded-[4px] p-[5px]">
      <div className="overflow-hidden rounded-[2px] bg-rail">
       <span className="hatch block h-2 w-full" aria-hidden />
       <div className="px-5 py-5">
        <h2 className="font-plate flex items-center gap-2.5 text-[18px] font-semibold text-text">
          <span className="led" data-on="unknown" aria-hidden />
          {title}
        </h2>
        <p className="mt-2 max-w-[68ch] text-[14px] leading-relaxed text-text-dim">{children}</p>
       </div>
      </div>
    </div>
  )
}

export async function generateMetadata({ params }: { params: Promise<{ host: string }> }): Promise<Metadata> {
  const { host } = await params
  return { title: decodeURIComponent(host) }
}

export default function Page({ params }: { params: Promise<{ host: string }> }) {
  return <Suspense fallback={<FleetSkeleton title="Host" />}><Content params={params} /></Suspense>
}
