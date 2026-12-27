import { Suspense } from 'react'
import type { Metadata } from 'next'
import { ListSkeleton } from '@/components/dashboard/skeleton'
import { DAILY_SUB, DayPage } from '@/components/reports/day-page'
import { AnalysisNav } from '@/components/reports/nav'

export const metadata: Metadata = { title: 'Daily reports' }

export default function Page() {
  return <Suspense fallback={<ListSkeleton title="Daily reports" sub={DAILY_SUB} what="the last report" filters={['Status', 'Change', 'Not covered by', 'Product']} nav={<AnalysisNav current="daily" />} stats={['Critical', 'Attention', 'Not enough data', 'Good']} cols={4} />}><DayPage /></Suspense>
}
