import { Suspense } from 'react'
import type { Metadata } from 'next'
import { PageShell } from '@/components/dashboard/page-shell'
import { HostTable } from '@/components/dashboard/host-table'
import { ListSkeleton } from '@/components/dashboard/skeleton'
import { Empty } from '@/components/dashboard/empty'
import { PageFrame } from '@/components/dashboard/frame'

export const metadata: Metadata = { title: 'Hosts' }

const SUB = 'Every node Teleport knows. Silent and unresolved hosts sort first; select a host for its readings.'

async function Content() {
  return (
    <PageShell>
      {({ hosts }, { right, banner }) =>
        hosts.length === 0 ? (
          <PageFrame title="Hosts" right={right}>
            {banner}
            <Empty title="Teleport returned no hosts" body="MONTRA lists servers with the Teleport sign-in of the machine it runs on, not with yours from the terminal. If that has expired, run tsh login on that machine and reload." />
          </PageFrame>
        ) : (
          <HostTable
            hosts={hosts}
            title="Hosts"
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
  return <Suspense fallback={<ListSkeleton title="Hosts" filters={['Environment', 'Cloud', 'Product', 'Role', 'Metrics', 'Failed units']} sub={SUB} />}><Content /></Suspense>
}
