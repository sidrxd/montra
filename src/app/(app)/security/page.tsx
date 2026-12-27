import { Suspense } from 'react'
import type { Metadata } from 'next'
import { ListSkeleton } from '@/components/dashboard/skeleton'
import { Stat, StatRow } from '@/components/dashboard/stat'
import { SecurityNav } from '@/components/security/nav'
import { ServerList } from '@/components/security/server-list'
import { SecurityPage } from '@/components/security/shell'
import { ago, ist } from '@/components/security/bits'

export const metadata: Metadata = { title: 'Security' }

const SUB = 'Every server, worst first. A lamp means someone looked; a hatched slot means nobody has, so it is never counted as safe.'

const DAY = 86_400_000

export default function Page() {
  return (
    <Suspense fallback={<ListSkeleton title="Security" filters={['State', 'Not covered by', 'Product']} sub={SUB} what="Teleport and the last checks" nav={<SecurityNav current="coverage" />} stats={['Act now', 'Fix soon', 'Nothing found', 'Checked for intruders', 'Scanned for flaws', 'Watched by Wazuh']} />}>
      <SecurityPage title="Security">
        {({ rows, snapshot, outside, wazuh, now }, { right, banner }) => {
          const n = (l: string) => rows.filter((r) => r.level === l).length
          const covered = (k: 'traces') => rows.filter((r) => r.layers[k].state !== null).length
          const of = (x: number) => (rows.length ? x / rows.length : null)
          const age = snapshot ? now - Date.parse(snapshot.at.flaws) : null
          return (
            <ServerList
              rows={rows} title="Security" right={right}
              sub={SUB}
              above={
                <>
                  <SecurityNav current="coverage" />
                  {banner}
                  {age !== null && age > 7 * DAY && <p role="status" className="flex items-start gap-2.5 text-[14px] text-text"><span className="led mt-[6px] shrink-0" data-on="warn" aria-hidden />The server scans are {Math.floor(age / DAY)} days old. New flaws appear every day, so scan again.</p>}
                  <StatRow>
                    <Stat label="Act now" value={n('act')} tone={n('act') ? 'alarm' : 'live'} hint="Intruder, or a door left open" />
                    <Stat label="Fix soon" value={n('soon')} tone={n('soon') ? 'warn' : 'live'} hint="Known weak points" />
                    <Stat label="Nothing found" value={n('ok')} hint={n('unknown') ? `${n('unknown')} more not fully checked` : 'All three checks looked'} />
                    <Stat label="Checked for intruders" value={snapshot ? covered('traces') : null} share={of(covered('traces'))} hint={`of ${rows.length}`} unavailable="No scan loaded" />
                    <Stat label="Scanned for flaws" value={snapshot ? rows.filter((r) => r.scanned).length : null} share={of(rows.filter((r) => r.scanned).length)} hint={`of ${rows.length}`} unavailable="No scan loaded" />
                    <Stat label="Watched by Wazuh" value={wazuh.agents ? wazuh.agents.filter((a) => a.state === 'watching').length : null} share={wazuh.agents ? of(wazuh.agents.filter((a) => a.state === 'watching').length) : null} hint={`of ${rows.length}, day and night`} unavailable={wazuh.configured ? 'Wazuh did not answer' : 'Not connected'} />
                  </StatRow>
                  <p className="text-[13px] leading-relaxed text-text-faint">
                    {snapshot ? <>Server scans: intruder check {ist(snapshot.at.intrusion)}, flaws {ist(snapshot.at.flaws)}. </> : 'No server scan has been loaded into this copy of MONTRA. '}
                    {outside.lastRun ? <>Outside test: {ago(outside.lastRun.finishedAt, now)}, repeated every 6 hours.</> : 'Outside test: not run yet.'}
                  </p>
                </>
              }
            />
          )
        }}
      </SecurityPage>
    </Suspense>
  )
}
