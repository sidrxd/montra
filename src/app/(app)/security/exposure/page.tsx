import { Suspense } from 'react'
import type { Metadata } from 'next'
import { ListSkeleton } from '@/components/dashboard/skeleton'
import Link from 'next/link'
import { Stat, StatRow } from '@/components/dashboard/stat'
import { ago, Card, ist, Log } from '@/components/security/bits'
import { SecurityNav } from '@/components/security/nav'
import { PortList, TestNow } from '@/components/security/port-list'
import { SecurityPage } from '@/components/security/shell'
import { outsideRunning, securityNotifyTo } from '@/lib/security/prober'
import { portInfo, PORTS } from '@/lib/security/ports'

export const metadata: Metadata = { title: 'Open ports' }

const SUB = 'What a stranger on the internet can reach. MONTRA’s own server knocks on each address every 6 hours and hangs up: it sends nothing and tries no password.'

export default function Page() {
  return (
    <Suspense fallback={<ListSkeleton title="Open ports" filters={['Verdict', 'Service', 'Server']} sub={SUB} what="Teleport and the last checks" nav={<SecurityNav current="exposure" />} stats={['Close these', 'Look at these', 'Expected', 'Addresses tested']} cols={4} />}>
      <SecurityPage title="Open ports">
        {({ ports, outside, snapshot, now }, { right, banner }) => {
          const run = outside.lastRun
          const notifyTo = securityNotifyTo()
          const skipped = Object.entries(snapshot?.servers ?? {}).filter(([, s]) => s.maybeCustomer).map(([k]) => k)
          const count = (f: (p: (typeof ports)[number]) => boolean) => (outside.baselineAt ? ports.filter(f).length : null)
          return (
            <PortList
              rows={ports} title="Open ports" right={right}
              sub={SUB}
              emptyBody={outside.baselineAt ? { title: 'No listed port is open', body: 'The last test reached the internet and found none of the listed ports open.' } : { title: 'Not tested yet', body: 'The first test starts about a minute after MONTRA does and takes about ten minutes. Until then nothing here is known.' }}
              above={
                <>
                  <SecurityNav current="exposure" />
                  {banner}
                  {run?.error && <p role="alert" className="flex items-start gap-2.5 text-[14px] leading-relaxed text-text"><span className="led mt-[6px] shrink-0" data-on="alarm" aria-hidden />The last test failed: {run.error}</p>}
                  <StatRow cols={4}>
                    <Stat label="Close these" value={count((p) => p.risk === 'never' && !p.accepted)} tone="alarm" hint="Databases, queues, consoles" unavailable="Not tested yet" />
                    <Stat label="Look at these" value={count((p) => p.risk === 'review' && !p.accepted)} tone="warn" hint="May be meant to be open" unavailable="Not tested yet" />
                    <Stat label="Expected" value={count((p) => Boolean(p.accepted))} hint="Someone gave a reason" unavailable="Not tested yet" />
                    <Stat label="Addresses tested" value={run?.addresses ?? null} hint={`${PORTS.length} ports each`} unavailable="Not tested yet" />
                  </StatRow>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                    <TestNow running={outsideRunning()} />
                    <p className="text-[13px] leading-relaxed text-text-faint">
                      {run ? <>Last test {ago(run.finishedAt, now)} ({ist(run.finishedAt)}). </> : null}
                      {notifyTo ? <>New openings are sent to {notifyTo}.</> : <>New openings are not sent anywhere yet: <Link href="/third-parties/settings" className="text-text underline">choose a contact point</Link>.</>}
                      {outside.lastTellError && <span className="text-alarm"> The last message could not be sent: {outside.lastTellError}</span>}
                    </p>
                  </div>
                  {outside.changes.length > 0 && (
                    <Card id="changes" title="What changed">
                      <Log rows={outside.changes.map((c) => ({
                        id: `${c.at}${c.ip}${c.port}${c.kind}`, at: c.at, tone: c.kind === 'closed' ? 'live' : portInfo(c.port).risk === 'never' ? 'alarm' : 'warn',
                        text: <><span className="mr-2 font-plate text-[15px] text-text">{c.name}</span>{portInfo(c.port).name} ({c.port}) {c.kind}</>,
                      }))} />
                    </Card>
                  )}
                  {skipped.length > 0 && <p className="text-[13px] leading-relaxed text-text-faint">Not tested, because they may belong to a customer and need their written permission: {skipped.join(', ')}.</p>}
                </>
              }
            />
          )
        }}
      </SecurityPage>
    </Suspense>
  )
}
