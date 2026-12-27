import { Suspense } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { ListSkeleton } from '@/components/dashboard/skeleton'
import { Stat, StatRow } from '@/components/dashboard/stat'
import { ago, Card, ist, Log } from '@/components/security/bits'
import { SecurityNav } from '@/components/security/nav'
import { SecurityPage } from '@/components/security/shell'
import { WebsiteList } from '@/components/security/website-list'
import { quietLooks } from '@/lib/security/open-files'
import { securityNotifyTo } from '@/lib/security/prober'
import { readOpenState, readWebRun, readWebState, readWebTest } from '@/lib/security/store'
import { ELSEWHERE, webRunning, webSentence, webTone } from '@/lib/security/websites'

export const metadata: Metadata = { title: 'Websites' }

const SUB = 'What a stranger gets from our websites: settings, backups, people’s documents, tools without a sign-in. MONTRA only asks and reads. It tries no password and changes nothing.'

export default function Page() {
  return (
    <Suspense fallback={<ListSkeleton title="Websites" filters={['Verdict', 'Kind', 'Server']} sub={SUB} what="Teleport and the last checks" nav={<SecurityNav current="websites" />} stats={['Fix now', 'Look at these', 'Public pages', 'Sites tested']} cols={4} />}>
      <SecurityPage title="Websites">
        {({ web, now }, { right, banner }) => {
          const test = readWebTest(), run = readWebRun(), watch = readWebState(), open = readOpenState()
          const running = webRunning(run, now)
          const notifyTo = securityNotifyTo()
          const looked = Object.keys(open.heard).length, quiet = quietLooks(open, now)
          const changes = [...watch.changes, ...open.changes].sort((a, b) => b.at - a.at)
          const error = watch.lastTellError ?? open.lastTellError
          const count = (v: string) => (test || looked ? web.filter((r) => r.verdict === v && !r.accepted).length : null)
          const names = test ? Object.values(test.sites).reduce((n, s) => n + 1 + (s.alsoAs?.length ?? 0), 0) : 0
          const left = Object.entries(test?.notTested ?? {}).filter(([, x]) => x.why !== ELSEWHERE)
          const why = [...new Set(left.map(([, x]) => x.why))].sort()
          const no = running ? 'First test is running' : 'Not tested yet'
          return (
            <WebsiteList
              rows={web} title="Websites" sub={SUB} right={right}
              emptyBody={test ? { title: 'Nothing found', body: 'The last checks found nothing on our websites that a stranger should not get.' } : { title: no, body: 'The websites are tested every Sunday at 02:00. Until the first test has finished, nothing here is known.' }}
              above={
                <>
                  <SecurityNav current="websites" />
                  {banner}
                  <StatRow cols={4}>
                    <Stat label="Fix now" value={count('act')} tone={count('act') ? 'alarm' : 'live'} hint="Secrets, or open doors" unavailable={no} />
                    <Stat label="Look at these" value={count('look')} tone={count('look') ? 'warn' : 'live'} hint="A person has to judge" unavailable={no} />
                    <Stat label="Public pages" value={count('public')} hint="Sign-in pages and API plans" unavailable={no} />
                    <Stat label="Sites tested" value={test ? Object.keys(test.sites).length : null} hint={`${names} names lead to them`} unavailable={no} />
                  </StatRow>
                  {running && <p role="status" className="flex items-center gap-2.5 text-[14px] text-text-dim"><span className="led" data-on="locate" data-blink aria-hidden />Testing now, since {ist(run!.startedAt)}. It asks slowly, so this takes about two and a half hours.</p>}
                  <p className="text-[13px] leading-relaxed text-text-faint">
                    {test && <>Last test {ago(Date.parse(test.finishedAt), now)} ({ist(test.finishedAt)}), {test.requests.toLocaleString('en-IN')} questions, repeated every Sunday at 02:00. </>}
                    {looked > 0 && <>Every night {looked} servers also check for themselves which files their websites hand out. </>}
                    {quiet.length > 0 && <span className="text-warn">Not heard for two days: {quiet.join(', ')}. </span>}
                    {notifyTo ? <>New weak points are sent to {notifyTo}.</> : <>New weak points are not sent anywhere yet: <Link href="/third-parties/settings" className="text-text underline">choose a contact point</Link>.</>}
                    {error && <span className="text-alarm"> The last message could not be sent: {error}</span>}
                  </p>
                  {changes.length > 0 && <Card id="changes" title="What changed"><Log rows={changes.map((c, i) => ({ id: `${c.at} ${i}`, at: c.at, tone: webTone(c), text: webSentence(c) }))} /></Card>}
                  {left.length > 0 && (
                    <details className="text-[13px] leading-relaxed text-text-faint">
                      <summary className="cursor-pointer hover:text-text">{left.length} {left.length === 1 ? 'name was' : 'names were'} not tested</summary>
                      <ul className="mt-1.5 space-y-1">
                        {why.map((w) => <li key={w}><span className="text-text-dim">{w.charAt(0).toUpperCase() + w.slice(1)}:</span> {left.filter(([, x]) => x.why === w).map(([n, x]) => (x.to ? `${n} (${x.to})` : n)).join(', ')}</li>)}
                      </ul>
                    </details>
                  )}
                </>
              }
            />
          )
        }}
      </SecurityPage>
    </Suspense>
  )
}
