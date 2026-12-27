import { Suspense } from 'react'
import type { Metadata } from 'next'
import { PageShell } from '@/components/dashboard/page-shell'
import { ContainerList } from '@/components/dashboard/container-list'
import { ListSkeleton } from '@/components/dashboard/skeleton'
import { Empty } from '@/components/dashboard/empty'
import { PageFrame } from '@/components/dashboard/frame'

export const metadata: Metadata = { title: 'Containers' }

const SUB = 'What Docker runs on each host, as cAdvisor reports it.'

async function Content() {
  return (
    <PageShell>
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
            sub={SUB}
            right={right}
            banner={banner}
          />
        )
      }
    </PageShell>
  )
}

export default function Page() {
  return <Suspense fallback={<ListSkeleton title="Containers" filters={['Host', 'Image']} sub={SUB} />}><Content /></Suspense>
}
