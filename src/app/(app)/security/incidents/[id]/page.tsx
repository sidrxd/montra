import { Suspense } from 'react'
import type { Metadata } from 'next'
import { GhostCabs, PageSkeleton } from '@/components/dashboard/skeleton'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { PageFrame } from '@/components/dashboard/frame'
import { Card, ist } from '@/components/security/bits'
import { ClockLine, STATUS_WORD } from '@/components/security/incident-bits'
import { EditIncident } from '@/components/security/incident-forms'
import { SECURITY_CRUMB, SecurityPage } from '@/components/security/shell'
import { clocks } from '@/lib/security/incident'
import { getIncident } from '@/lib/security/store'

export const metadata: Metadata = { title: 'Incident' }

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<PageSkeleton title="Incident" crumbs={[SECURITY_CRUMB, { href: '/security/incidents', label: 'Incidents' }]} what="the incident record"><GhostCabs titles={['Deadlines', 'Facts', 'Timeline', 'Update']} /></PageSkeleton>}><Content params={params} /></Suspense>
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return (
    <SecurityPage title="Incident">
      {({ now, rows }, { right }) => {
        const i = getIncident(id)
        if (!i) notFound()
        const known = new Set(rows.map((r) => r.name))
        return (
          <PageFrame title={i.title} right={right} crumbs={[SECURITY_CRUMB, { href: '/security/incidents', label: 'Incidents' }]}>
            <Card id="clock" title="Deadlines" tape={STATUS_WORD[i.status]}>
              <div className="space-y-3">
                {clocks(i, now).map((c) => <div key={c.key}><ClockLine c={c} /><p className="pl-[17px] text-[12.5px] leading-relaxed text-text-faint">{c.law}</p></div>)}
                <p className="text-[13px] leading-relaxed text-text-faint">CERT-In takes reports at incident@cert-in.org.in or 1800-11-4949. MONTRA does not send anything to them.</p>
              </div>
            </Card>
            <Card id="facts" title="Facts">
              <dl className="grid gap-x-6 gap-y-2 text-[14px] sm:grid-cols-[160px_1fr]">
                <dt className="text-text-dim">First noticed</dt><dd className="tnum text-text">{ist(i.noticedAt)}</dd>
                <dt className="text-text-dim">Severity</dt><dd className="text-text">{i.severity}</dd>
                <dt className="text-text-dim">Personal data</dt><dd className="text-text">{i.personalData === 'unknown' ? 'Not known yet' : i.personalData}</dd>
                <dt className="text-text-dim">Servers</dt><dd className="text-text">{i.servers.length ? i.servers.map((n) => known.has(n) ? <Link key={n} href={`/security/servers/${encodeURIComponent(n)}`} className="mr-3 underline">{n}</Link> : <span key={n} className="mr-3">{n}</span>) : 'None named'}</dd>
                <dt className="text-text-dim">Recorded by</dt><dd className="text-text">{i.createdBy}</dd>
              </dl>
            </Card>
            <Card id="log" title="Timeline">
              {i.notes.length === 0 ? <p className="text-[14px] text-text-dim">No notes yet.</p> : (
                <ol className="divide-y divide-line-soft rounded-[3px] bg-rail">
                  {[...i.notes].reverse().map((x, k) => <li key={k} className="px-3 py-2.5"><p className="tnum text-[12.5px] text-text-faint">{ist(x.at)}, {x.by}</p><p className="mt-0.5 max-w-[80ch] whitespace-pre-wrap break-words text-[14px] leading-relaxed text-text-dim">{x.text}</p></li>)}
                </ol>
              )}
            </Card>
            <Card id="edit" title="Update"><EditIncident key={i.notes.length} i={i} /></Card>
          </PageFrame>
        )
      }}
    </SecurityPage>
  )
}
