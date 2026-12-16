import { Suspense } from 'react'
import type { Metadata } from 'next'
import { PageShell } from '@/components/dashboard/page-shell'
import { AlertTable } from '@/components/dashboard/alert-table'
import { FleetSkeleton } from '@/components/dashboard/fleet-skeleton'
import { Empty } from '@/components/dashboard/empty'
import { PageFrame } from '@/components/dashboard/shell'

export const metadata: Metadata = { title: 'Alert rules' }

async function Content() {
  return (
    <PageShell current="/alerts">
      {({ alerts, summary }, { right, banner }) =>
        alerts.length === 0 ? (
          <PageFrame title="Alert rules" right={right}>
            {banner}
            <Empty
              title="No rules readable"
              body="Grafana returned no alert rules. Check that GRAFANA_URL and GRAFANA_TOKEN are set and the token still has Viewer access."
            />
          </PageFrame>
        ) : (
          <AlertTable
            alerts={alerts}
            title="Alert rules"
            sub="Grafana's rules, the ones that want attention first."
            right={right}
            banner={banner}
            notice={summary.alertsPaused > 0 && (
              <div className="cabinet flex items-start gap-3 rounded-[4px] px-4 py-3">
                <span className="led hatch mt-[6px]" aria-hidden />
                <p className="max-w-[80ch] text-[14px] leading-relaxed text-text-dim">
                  <span className="font-medium text-text">{summary.alertsPaused} of {alerts.length} rules are paused.</span>{' '}
                  A paused rule evaluates nothing, so whatever it watched is unwatched, and quiet here does not mean
                  healthy. Worth knowing which were paused on purpose and which were paused to stop noise and never resumed.
                </p>
              </div>
            )}
          />
        )
      }
    </PageShell>
  )
}

export default function Page() {
  return <Suspense fallback={<FleetSkeleton title="Alert rules" />}><Content /></Suspense>
}
