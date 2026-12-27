import { Suspense } from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Empty } from '@/components/dashboard/empty'
import { AlertingFrame, AlertingSkeleton, ALERTS_ROOT, crumb } from '@/components/alerting/frame'
import { Cab } from '@/components/alerting/bits'
import { MuteForm } from '@/components/alerting/mute-template-forms'
import { requireUser } from '@/lib/auth/dal'
import { listMuteTimings } from '@/lib/alerting/notify'

export const metadata: Metadata = { title: 'Mute timing' }
type Params = Promise<{ name: string }>

export default function Page({ params }: { params: Params }) {
  return <Suspense fallback={<AlertingSkeleton current="mute" title="Mute timing" crumbs={[ALERTS_ROOT, crumb('mute')]} n={1} />}><Content params={params} /></Suspense>
}

async function Content({ params }: { params: Params }) {
  const me = await requireUser()
  const name = decodeURIComponent((await params).name)
  const frame = { current: 'mute' as const, crumbs: [ALERTS_ROOT, crumb('mute')] }
  if (me.role !== 'admin') return <AlertingFrame {...frame} title="Mute timing"><Empty title="Only an admin can change mute timings" body="" /></AlertingFrame>
  if (name === 'new') return <AlertingFrame {...frame} title="New mute timing"><Cab><MuteForm initial={{ name: '', time_intervals: [] }} isNew /></Cab></AlertingFrame>
  const t = (await listMuteTimings()).find((x) => x.name === name)
  if (!t) notFound()
  return <AlertingFrame {...frame} title={t.name}><Cab><MuteForm initial={t} isNew={false} /></Cab></AlertingFrame>
}
