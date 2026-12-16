import { Suspense } from 'react'
import type { Metadata } from 'next'
import { PageShell } from '@/components/dashboard/page-shell'
import { ContainerList } from '@/components/dashboard/container-list'
import { FleetSkeleton } from '@/components/dashboard/fleet-skeleton'
import { Empty } from '@/components/dashboard/empty'
import { PageFrame } from '@/components/dashboard/shell'

export const metadata: Metadata = { title: 'Containers' }

async function Content() {
  return (
    <PageShell current="/containers">
      {({ containers }, { right, banner }) =>
        containers.length === 0 ? (
          <PageFrame title="Containers" right={right}>
            {banner}
            <Empty
              title="No containers visible"
              body="container_last_seen is not arriving. cAdvisor reports it on hosts that run Docker; without a Grafana token this page cannot see it either."
            />
          </PageFrame>
        ) : (
          <ContainerList
            containers={containers}
            title="Containers"
            sub="What Docker runs on each host, as cAdvisor reports it."
            right={right}
            banner={banner}
          />
        )
      }
    </PageShell>
  )
}

export default function Page() {
  return <Suspense fallback={<FleetSkeleton title="Containers" />}><Content /></Suspense>
}
