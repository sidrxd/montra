import { Suspense } from 'react'
import type { Metadata } from 'next'
import { PageShell } from '@/components/dashboard/page-shell'
import { PageFrame } from '@/components/dashboard/frame'
import { GhostCabs, PageSkeleton } from '@/components/dashboard/skeleton'
import { Network } from 'lucide-react'
import Link from 'next/link'

export const metadata: Metadata = { title: 'Clusters' }

const SUB = 'Kubernetes, once its metrics arrive here.'

/**
 * There is deliberately no cluster view.
 *
 * kube_pod_info, kube_node_info and kubelet_running_pods all return nothing in
 * this stack — checked, not assumed. Building panels over that would produce a
 * page of zeroes indistinguishable from a healthy idle cluster, which is the
 * precise failure this dashboard exists to avoid. So the page says what is
 * missing, why, and where the real data is.
 */
async function Content() {
  return (
    <PageShell>
      {({ containers }, { right, banner }) => {
        const dockerHosts = new Set(containers.filter((c) => !c.hostUnidentified).map((c) => c.host))
        return (
          <PageFrame title="Clusters" sub={SUB} right={right}>
          {banner}
          <div className="cabinet max-w-[760px] rounded-[4px] p-[5px]">
           <div className="overflow-hidden rounded-[2px] bg-rail">
           <span className="hatch block h-2 w-full" aria-hidden />
           <div className="px-6 py-8">
            <Network className="size-6 text-text-faint" aria-hidden />
            <h2 className="font-plate mt-3 text-[20px] font-semibold text-text">The cluster reports no metrics</h2>
            <p className="mt-2 max-w-[62ch] text-[14px] leading-relaxed text-text-dim">
              <code className="text-text">kube_pod_info</code>,{' '}
              <code className="text-text">kube_node_info</code> and{' '}
              <code className="text-text">kubelet_running_pods</code> all return nothing here, so its pods,
              nodes and control plane cannot be shown. Its data goes to db1, not to this stack.
            </p>
            <p className="mt-3 max-w-[62ch] text-[14px] leading-relaxed text-text-faint">
              Showing zeroes would be worse than showing nothing — an idle cluster and an uncollected
              one look identical.
            </p>
            {dockerHosts.size > 0 && (
              <Link
                href="/containers"
                className="switch mt-5 border-cabinet-edge bg-cabinet"
              >
                See the {dockerHosts.size} hosts running plain Docker
              </Link>
            )}
           </div>
           </div>
          </div>
          </PageFrame>
        )
      }}
    </PageShell>
  )
}

export default function Page() {
  return <Suspense fallback={<PageSkeleton title="Clusters" sub={SUB}><div className="max-w-[760px]"><GhostCabs n={1} lines={5} /></div></PageSkeleton>}><Content /></Suspense>
}
