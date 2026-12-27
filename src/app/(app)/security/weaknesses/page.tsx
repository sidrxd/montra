import { Suspense } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { ListSkeleton } from '@/components/dashboard/skeleton'
import { Stat, StatRow } from '@/components/dashboard/stat'
import { ago, Card, ist, Log } from '@/components/security/bits'
import { SecurityNav } from '@/components/security/nav'
import { SecurityPage } from '@/components/security/shell'
import { WeaknessList } from '@/components/security/weakness-list'
import { weaknesses } from '@/lib/security/assess'
import { flawSentence, flawTone } from '@/lib/security/flaws'
import { securityNotifyTo } from '@/lib/security/prober'
import { readFlaws, readFlawState } from '@/lib/security/store'

export const metadata: Metadata = { title: 'Weaknesses' }

/** Servers send their list of software once a week. */
const LATE_MS = 9 * 86_400_000

const SUB = 'Only flaws that attackers are known to use already, from the US government’s list. Each has a fix. The scan finds thousands more; these come first.'

export default function Page() {
  return (
    <Suspense fallback={<ListSkeleton title="Weaknesses" filters={['Where', 'Ransomware']} sub={SUB} what="Teleport and the last checks" nav={<SecurityNav current="weaknesses" />} stats={['Servers with such a flaw', 'In the kernel', 'System too old', 'Account without password', 'Cache without password', 'Restart waiting']} />}>
      <SecurityPage title="Weaknesses">
        {({ snapshot, now }, { right, banner }) => {
          const all = Object.values(snapshot?.servers ?? {})
          const daily = readFlaws()
          const watch = readFlawState()
          const notifyTo = securityNotifyTo()
          const sent = Object.values(daily?.servers ?? {}).map((s) => Date.parse(s.listAt ?? ''))
          const late = sent.filter((t) => now - t > LATE_MS).length
          const rows = weaknesses(snapshot?.servers ?? {})
          const has = (f: (s: (typeof all)[number]) => unknown) => (snapshot ? all.filter((s) => Boolean(f(s))).length : null)
          const no = 'No scan loaded'
          return (
            <WeaknessList
              rows={rows} title="Weaknesses" right={right}
              sub={SUB}
              emptyBody={snapshot ? { title: 'None that attackers use', body: 'The last scan found no flaw on the known-exploited list.' } : { title: 'No scan loaded', body: 'Nothing is known about flaws on these servers. Load a scan into MONTRA first.' }}
              above={
                <>
                  <SecurityNav current="weaknesses" />
                  {banner}
                  <StatRow>
                    <Stat label="Servers with such a flaw" value={has((s) => s.exploited?.length || s.kernel?.exploited?.length)} tone="alarm" hint={`of ${has((s) => s.flaws)} scanned`} unavailable={no} />
                    <Stat label="In the kernel" value={has((s) => s.kernel?.exploited?.length)} tone="warn" hint="Update, then restart" unavailable={no} />
                    <Stat label="System too old" value={has((s) => s.osUnsupported)} tone="warn" hint="No free security updates" unavailable={no} />
                    <Stat label="Account without password" value={has((s) => s.emptyPasswords?.length)} tone="warn" hint={`of ${has((s) => s.emptyPasswords)} checked as root`} unavailable={no} />
                    <Stat label="Cache without password" value={has((s) => s.openCaches?.length)} tone="warn" hint={`of ${has((s) => s.openCaches)} checked as root`} unavailable={no} />
                    <Stat label="Restart waiting" value={has((s) => s.restartNeeded)} hint="Updates not active yet" unavailable={no} />
                  </StatRow>
                  {snapshot && (
                    <p className="text-[13px] leading-relaxed text-text-faint">
                      {daily ? <>Trivy compares each server’s list of software with the known flaws every night, last {ago(Date.parse(daily.builtAt), now)}. </> : <>Scanned with Trivy {ist(snapshot.at.flaws)}. </>}
                      {late > 0 && <>{late} of {sent.length} servers have not sent a new list for more than 9 days, so what was installed or updated there since is not counted. </>}
                      {daily && (notifyTo ? <>New flaws that attackers use are sent to {notifyTo}. </> : <>New flaws are not sent anywhere yet: <Link href="/third-parties/settings" className="text-text underline">choose a contact point</Link>. </>)}
                      A system too old for updates can look clean here only because no fixes are published for it any more.
                      {watch.lastTellError && <span className="text-alarm"> The last message could not be sent: {watch.lastTellError}</span>}
                    </p>
                  )}
                  {watch.changes.length > 0 && <Card id="changes" title="What changed"><Log rows={watch.changes.map((c, i) => ({ id: `${c.at} ${i}`, at: c.at, tone: flawTone(c), text: flawSentence(c) }))} /></Card>}
                </>
              }
            />
          )
        }}
      </SecurityPage>
    </Suspense>
  )
}
