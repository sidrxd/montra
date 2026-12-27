import { Suspense } from 'react'
import type { Metadata } from 'next'
import { GhostCabs, GhostRows, PageSkeleton } from '@/components/dashboard/skeleton'
import Link from 'next/link'
import { Empty } from '@/components/dashboard/empty'
import { PageFrame } from '@/components/dashboard/frame'
import { Card, ist } from '@/components/security/bits'
import { ClockLine, STATUS_LED, STATUS_WORD } from '@/components/security/incident-bits'
import { NewIncident } from '@/components/security/incident-forms'
import { SecurityNav } from '@/components/security/nav'
import { SecurityPage } from '@/components/security/shell'
import { clocks } from '@/lib/security/incident'
import { listIncidents } from '@/lib/security/store'

export const metadata: Metadata = { title: 'Incidents' }

const SUB = 'One record per attack or suspected attack, with the legal deadlines running from the moment someone noticed. Whether a report is needed is for counsel to say.'

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton title="Incidents" sub={SUB} what="the incident records"><SecurityNav current="incidents" /><GhostRows n={3} /><GhostCabs titles={['Record an incident']} /></PageSkeleton>}>
      <SecurityPage title="Incidents">
        {({ now }, { right, banner }) => {
          const all = listIncidents().sort((a, b) => Number(a.status === 'closed') - Number(b.status === 'closed') || b.noticedAt - a.noticedAt)
          const nowIst = new Date(now + 5.5 * 3_600_000).toISOString().slice(0, 16)
          return (
            <PageFrame title="Incidents" right={right} sub={SUB}>
              <SecurityNav current="incidents" />
              {banner}
              {all.length === 0 ? <Empty title="No incidents recorded" body="If something looks like an attack, record it here first. The six-hour CERT-In clock counts from when it was noticed, not from when it was understood." /> : (
                <ul className="cabinet flex flex-col gap-px overflow-clip rounded-[4px] bg-rail">
                  {all.map((i) => (
                    <li key={i.id} className="face row-hover space-y-1.5 px-4 py-3">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="led" data-on={STATUS_LED[i.status]} aria-hidden />
                        <Link href={`/security/incidents/${i.id}`} className="font-plate text-[16px] font-medium text-text hover:text-locate hover:underline">{i.title}</Link>
                        <span className="tape">{STATUS_WORD[i.status]}</span><span className="tape">{i.severity}</span>
                        <span className="tnum text-[13px] text-text-faint sm:ml-auto">Noticed {ist(i.noticedAt)}</span>
                      </div>
                      {i.servers.length > 0 && <p className="text-[13.5px] text-text-dim">{i.servers.join(', ')}</p>}
                      {i.status !== 'closed' && clocks(i, now).filter((c) => c.state === 'undecided').map((c) => <ClockLine key={c.key} c={c} />)}
                    </li>
                  ))}
                </ul>
              )}
              <Card id="new-incident" title="Record an incident"><NewIncident nowIst={nowIst} /></Card>
            </PageFrame>
          )
        }}
      </SecurityPage>
    </Suspense>
  )
}
