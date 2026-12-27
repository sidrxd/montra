import { Suspense } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { ListSkeleton } from '@/components/dashboard/skeleton'
import { Stat, StatRow } from '@/components/dashboard/stat'
import { ago, Card, ist } from '@/components/security/bits'
import { SecurityNav } from '@/components/security/nav'
import { ProgramList } from '@/components/security/program-list'
import { SecurityPage } from '@/components/security/shell'
import { WarningList } from '@/components/security/warning-list'
import { quietWatchers } from '@/lib/security/programs'
import { securityNotifyTo } from '@/lib/security/prober'
import { readPrograms, readWatch } from '@/lib/security/store'
import { together } from '@/lib/security/warnings'

export const metadata: Metadata = { title: 'Warnings' }

const SUB = 'What Wazuh and our own watcher noticed on the servers, in the last 7 days. Most low ones are strangers knocking on SSH, which every public server gets.'

const DAY = 86_400_000

export default function Page() {
  return (
    <Suspense fallback={<ListSkeleton title="Warnings" filters={['Level', 'Server', 'About']} sub={SUB} what="Wazuh" nav={<SecurityNav current="warnings" />} stats={['Serious, last day', 'Servers watched', 'Silent agents', 'Events this week']} cols={4} />}>
      <SecurityPage title="Warnings">
        {({ rows, wazuh, programs, heard, now }, { right, banner }) => {
          const watching = wazuh.agents?.filter((a) => a.state === 'watching') ?? []
          const silent = wazuh.agents?.filter((a) => a.state !== 'watching') ?? []
          const day = wazuh.serious?.filter((e) => now - e.at < DAY).length ?? null
          const serious = together(wazuh.serious ?? [])
          const no = wazuh.configured ? 'Wazuh did not answer' : 'Not connected'
          const notifyTo = securityNotifyTo()
          const watch = readWatch(), own = readPrograms(), quiet = quietWatchers(own, now), eyes = Object.keys(heard).length - quiet.length
          const empty = !wazuh.configured ? { title: 'Wazuh is not connected', body: 'This copy of MONTRA has no access to Wazuh, so nothing is known here.' }
            : !wazuh.groups ? { title: 'Wazuh could not be read', body: 'Nothing is known right now. This does not mean all is quiet.' }
            : { title: 'No warnings this week', body: watching.length ? 'The servers with an agent are watched, and nothing was reported.' : 'No server has a Wazuh agent yet, so nobody is looking.' }
          return (
            <WarningList
              rows={wazuh.groups ?? []} title="Warnings" right={right} emptyBody={empty}
              sub={SUB}
              above={
                <>
                  <SecurityNav current="warnings" />
                  {banner}
                  {wazuh.errors.length > 0 && <p role="alert" className="flex items-start gap-2.5 text-[14px] leading-relaxed text-text"><span className="led mt-[6px] shrink-0" data-on="alarm" aria-hidden />{wazuh.errors.join(' ')} What is missing here is unknown, not fine.</p>}
                  <StatRow cols={4}>
                    <Stat label="Serious, last day" value={day} tone={day ? 'alarm' : 'live'} hint="A person should look" unavailable={no} />
                    <Stat label="Servers watched" value={wazuh.agents ? watching.length : null} share={wazuh.agents && rows.length ? watching.length / rows.length : null} hint={`of ${rows.length}`} unavailable={no} />
                    <Stat label="Silent agents" value={wazuh.agents ? silent.length : null} tone={silent.length ? 'warn' : 'neutral'} hint="Installed, but not reporting" unavailable={no} />
                    <Stat label="Events this week" value={wazuh.groups ? wazuh.groups.reduce((n, g) => n + g.count, 0).toLocaleString('en-IN') : null} hint={wazuh.more ? 'More exist than are shown' : 'Grouped below'} unavailable={no} />
                  </StatRow>
                  <p className="text-[13px] leading-relaxed text-text-faint">
                    {notifyTo ? <>Serious ones and silent agents are sent to {notifyTo} within about five minutes.</> : <>Serious ones are not sent anywhere yet: <Link href="/third-parties/settings" className="text-text underline">choose a contact point</Link>.</>}
                    {watch && !watch.failingSince && <> Last looked {ago(watch.lastOk, now)}.</>}
                    {wazuh.configured && <> Known flaws in software do not count as serious here, because <Link href="/security/weaknesses" className="text-text underline">Weaknesses</Link> judges them every night. MONTRA’s own website test is left out.</>}
                    {watch?.lastTellError && <span className="text-alarm"> The last message could not be sent: {watch.lastTellError}</span>}
                  </p>
                  {wazuh.refused && wazuh.refused.count > 0 && (
                    <p className="flex items-start gap-2.5 text-[14px] leading-relaxed text-text-dim">
                      <span className="led mt-[7px] shrink-0" data-on="live" aria-hidden />
                      <span><span className="text-text">Refused:</span> strangers tried {wazuh.refused.count.toLocaleString('en-IN')} known {wazuh.refused.count === 1 ? 'attack' : 'attacks'} on our websites this week, from {wazuh.refused.addresses} {wazuh.refused.addresses === 1 ? 'address' : 'addresses'}. The websites answered “not found” or “forbidden”, so nothing happened. They are in the list below and do not count as serious.</span>
                    </p>
                  )}
                  <Card id="programs" title="Suspicious programs and new jobs" tape={`${eyes} of ${rows.length} servers`}
                    lead={`Every two minutes these servers look for crypto miners, for programs in hidden or temporary places, and for new scheduled jobs.${notifyTo ? ' A message goes out within minutes.' : ''}`}>
                    {programs.length > 0 ? <ProgramList rows={programs} named /> : eyes > 0 ? <p className="flex items-center gap-2.5 text-[14px] text-text-dim"><span className="led" data-on="live" aria-hidden />Nothing found on the servers that look.</p> : <p className="text-[14px] text-text-dim">No server looks for them yet, so nothing is known.</p>}
                    {quiet.length > 0 && <p className="mt-3 flex items-start gap-2.5 text-[14px] leading-relaxed text-text"><span className="led mt-[6px] shrink-0" data-on="warn" aria-hidden /><span>No word for three hours or more: {quiet.map((n) => `${n} (${ago(heard[n], now)})`).join(', ')}. The server may be down, or someone stopped its watcher.</span></p>}
                    {own.lastTellError && <p className="mt-3 text-[13px] text-alarm">The last message could not be sent: {own.lastTellError}</p>}
                  </Card>
                  {serious.length > 0 && (
                    <Card id="serious" title="Look at these" lead="Rated high by Wazuh, or a file changed where intruders like to hide: beside the database, in scheduled jobs, in SSH keys.">
                      <ul className="divide-y divide-line-soft rounded-[3px] bg-rail">
                        {serious.slice(0, 12).map((e) => (
                          <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-2 text-[14px]">
                            <span className="led self-center" data-on="alarm" aria-hidden />
                            <Link href={`/security/servers/${encodeURIComponent(e.server)}`} className="font-plate text-[15px] text-text hover:text-locate hover:underline">{e.server}</Link>
                            <span className="min-w-0 break-words text-text-dim">{e.title}</span>
                            <span className="tnum ml-auto text-[13px] text-text-faint">{e.count > 1 && `${e.count} ×, last `}{ist(e.at)}</span>
                          </li>
                        ))}
                      </ul>
                      {serious.length > 12 && <p className="mt-2 text-[13px] text-text-faint">The newest 12 of {serious.length}. The list below has every kind.</p>}
                    </Card>
                  )}
                  {silent.length > 0 && <p className="flex items-start gap-2.5 text-[14px] leading-relaxed text-text"><span className="led mt-[6px] shrink-0" data-on="warn" aria-hidden /><span>Not reporting: {silent.map((a) => `${a.name}${a.lastSeen ? ` (last heard ${ago(a.lastSeen, now)})` : ''}`).join(', ')}.</span></p>}
                </>
              }
            />
          )
        }}
      </SecurityPage>
    </Suspense>
  )
}
