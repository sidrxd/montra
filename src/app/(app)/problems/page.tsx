import { Suspense } from 'react'
import type { Metadata } from 'next'
import { getProblems, DISK_WARN } from '@/lib/problems'
import { getFleet } from '@/lib/fleet'
import { FleetFigures } from '@/components/dashboard/fleet-figures'
import { SourceBanner } from '@/components/dashboard/source-banner'
import { GhostSub, ListSkeleton } from '@/components/dashboard/skeleton'
import { ProblemsView } from '@/components/dashboard/problems-view'
import { Refresh } from '@/components/dashboard/refresh'

export const metadata: Metadata = { title: 'Problems' }

/**
 * What is wrong across the whole estate, rolled up, so that one unit failing on
 * thirty hosts reads as one incident rather than thirty tickets.
 */
async function Content() {
  const [p, fleet] = await Promise.all([getProblems(), getFleet()])
  const { summary } = fleet

  return (
    <>
      <FleetFigures fleet={fleet} />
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
    </>
  )
}

export default function Page() {
  return <Suspense fallback={<ListSkeleton title="Problems" filters={['Every kind of problem', 'Any disk level']} sub={<GhostSub />} />}><Content /></Suspense>
}
