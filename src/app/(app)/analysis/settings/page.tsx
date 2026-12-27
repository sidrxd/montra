import { Suspense } from 'react'
import type { Metadata } from 'next'
import { PageFrame } from '@/components/dashboard/frame'
import { GhostCabs, PageSkeleton } from '@/components/dashboard/skeleton'
import { ReportSettingsForm, SendNow } from '@/components/reports/act'
import { OnlyAdmins } from '@/components/reports/day-page'
import { AnalysisNav } from '@/components/reports/nav'
import { Card, ist } from '@/components/security/bits'
import { listContactPoints } from '@/lib/alerting/notify'
import { openToAll, spentToday } from '@/lib/reports/model'
import { reportsOff } from '@/lib/reports/scheduler'
import { readIndex, readSettings, readState } from '@/lib/reports/store'
import { reportAccess } from '@/lib/reports/view'

export const metadata: Metadata = { title: 'Report settings' }

export default function Page() {
  return <Suspense fallback={<PageSkeleton title="Report settings" what="settings"><AnalysisNav current="settings" /><GhostCabs titles={['The morning report']} /></PageSkeleton>}><Content /></Suspense>
}

async function Content() {
  const { refused } = await reportAccess()
  if (refused) return <OnlyAdmins title="Report settings" />
  const last = readIndex()[0], set = readSettings(), st = readState()
  const [channels, open] = await Promise.all([listContactPoints().then((l) => l.map((c) => c.name).filter((n) => n !== 'MONTRA trial'), () => null), openToAll()])
  return (
    <PageFrame title="Report settings">
      <AnalysisNav current="settings" />
      <Card id="morning" title="The morning report" tape={last ? `Last made ${ist(last.at)}` : undefined}
        lead={reportsOff() ? 'Switched off on this server (MONTRA_REPORTS=off), whatever is chosen here.' : 'It only reads: nothing is changed on any server. If a source does not answer, MONTRA tries again every 15 minutes, three times. Reports are kept for 90 days.'}>
        <div className="space-y-5">
          <ReportSettingsForm {...set} channels={channels} spent={spentToday()} openToAll={open} />
          {set.notifyTo && <SendNow to={set.notifyTo} />}
          {st.tellError && <p className="flex items-start gap-2.5 text-[14px] text-text"><span className="led mt-[7px] shrink-0" data-on="alarm" aria-hidden />The last message could not be sent: {st.tellError}</p>}
        </div>
      </Card>
    </PageFrame>
  )
}
