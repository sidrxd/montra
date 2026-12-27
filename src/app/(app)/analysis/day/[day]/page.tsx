import { Suspense } from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ListSkeleton } from '@/components/dashboard/skeleton'
import { DAILY_SUB, DayPage } from '@/components/reports/day-page'
import { AnalysisNav } from '@/components/reports/nav'
import { isDay } from '@/lib/reports/store'

export const metadata: Metadata = { title: 'Daily reports' }
type Params = Promise<{ day: string }>

export default function Page({ params }: { params: Params }) {
  return <Suspense fallback={<ListSkeleton title="Daily reports" sub={DAILY_SUB} what="that day’s report" filters={['Status', 'Change', 'Not covered by', 'Product']} nav={<AnalysisNav current="daily" />} stats={['Critical', 'Attention', 'Not enough data', 'Good']} cols={4} />}><Content params={params} /></Suspense>
}

async function Content({ params }: { params: Params }) {
  const { day } = await params
  if (!isDay(day)) notFound()
  return <DayPage day={day} />
}
