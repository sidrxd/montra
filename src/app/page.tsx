import { Suspense } from 'react'
import { FleetContent } from '@/components/dashboard/fleet-content'
import { FleetSkeleton } from '@/components/dashboard/fleet-skeleton'

export default function Page() {
  return (
    <Suspense fallback={<FleetSkeleton />}>
      <FleetContent />
    </Suspense>
  )
}
