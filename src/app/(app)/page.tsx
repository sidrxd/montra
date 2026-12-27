import { Suspense } from 'react'
import { FleetContent } from '@/components/dashboard/fleet-content'
import { FloorSkeleton } from '@/components/dashboard/skeleton'

export default function Page() {
  return (
    <Suspense fallback={<FloorSkeleton />}>
      <FleetContent />
    </Suspense>
  )
}
