import { Suspense } from 'react'
import type { Metadata } from 'next'
import { getProblems, DISK_WARN } from '@/lib/problems'
import { getFleet, navCounts } from '@/lib/fleet'
import { Shell, SourceStatus } from '@/components/dashboard/shell'
import { SourceBanner } from '@/components/dashboard/source-banner'
import { FleetSkeleton } from '@/components/dashboard/fleet-skeleton'
import { ProblemsView } from '@/components/dashboard/problems-view'
import { Refresh } from '@/components/dashboard/refresh'

export const metadata: Metadata = { title: 'Problems' }

/**
 * What is wrong across the whole estate, rolled up, so that one unit failing on
 * thirty hosts reads as one incident rather than thirty tickets.
 */
async function Content() {
  const [p, fleet] = await Promise.all([getProblems(), getFleet()])
  const { sources } = fleet
  const { summary } = fleet

  return (
    <Shell
      current="/problems"
      counts={navCounts(fleet)}
      status={<SourceStatus metrics={sources.metrics} kuma={sources.uptimeKuma} />}
    >
      <ProblemsView
        units={p.units}
        filesystems={p.filesystems}
        diskWarn={DISK_WARN}
        title="Problems"
        sub={
          p.hostsWithFailures != null
            ? `${p.hostsWithFailures} hosts have at least one failed unit. Rolled up here, a unit failing on thirty hosts reads as one incident, not thirty tickets.`
            : 'Failed units are not measured right now, so only what could be read is listed.'
        }
        right={<Refresh at={summary.generatedAt} />}
        banner={<SourceBanner errors={p.errors} />}
      />
    </Shell>
  )
}

export default function Page() {
  return <Suspense fallback={<FleetSkeleton title="Problems" />}><Content /></Suspense>
}
