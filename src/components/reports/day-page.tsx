import type { ReactNode } from 'react'
import { Empty } from '@/components/dashboard/empty'
import { PageFrame } from '@/components/dashboard/frame'
import { Stat, StatRow } from '@/components/dashboard/stat'
import { day as dayMonth, ist } from '@/components/security/bits'
import { runningSince } from '@/lib/reports/scheduler'
import { readDay, readIndex, readSettings, readState } from '@/lib/reports/store'
import { STATUSES, type Status } from '@/lib/reports/types'
import { reportAccess, rowsOf } from '@/lib/reports/view'
import { DayPicker, MakeNow } from './act'
import { AnalysisNav } from './nav'
import { ReportList } from './report-list'

export const DAILY_SUB = 'Every server, each morning: what Grafana, Wazuh, Uptime Kuma and MONTRA’s own security checks say about its last 24 hours, and what changed since the report before.'

export const OnlyAdmins = ({ title }: { title: ReactNode }) => (
  <PageFrame title={title}><Empty title="For admins" body="These reports hold log lines and findings from every server, so only admins can read them." /></PageFrame>
)

/** One day's report. Without a day: the newest. */
export async function DayPage({ day }: { day?: string }) {
  const { refused, full } = await reportAccess()
  if (refused) return <OnlyAdmins title="Daily reports" />
  const index = readIndex(), wanted = day ?? index[0]?.day
  const r = wanted ? readDay(wanted) : null
  const running = runningSince() !== null, set = readSettings(), st = readState()
  const failed = st.lastError && (!r || (st.lastErrorAt ?? 0) > r.at) ? <p role="status" className="text-[14px] text-text"><span className="led mr-2 align-middle" data-on="alarm" aria-hidden />The last try{st.lastErrorAt ? `, ${ist(st.lastErrorAt)},` : ''} did not finish. {st.lastError}</p> : null

  if (!r) {
    return (
      <PageFrame title="Daily reports" sub={DAILY_SUB} right={<MakeNow running={running} />}>
        <AnalysisNav current="daily" />
        {failed}
        <Empty title={day ? `No report for ${dayMonth(Date.parse(day))}` : 'No report yet'} body={day ? 'None was made that day, or it is older than 90 days.' : set.on ? `The first one is made at ${set.at} IST. You can also make one now.` : 'The morning report is switched off under Settings. You can make one now.'} />
      </PageFrame>
    )
  }
  const n = (s: Status) => r.servers.filter((x) => x.status === s).length
  const [critical, attention, nodata, good] = STATUSES.map(n)
  return (
    <ReportList
      key={r.day} rows={rowsOf(r, full)} day={r.day} title="Daily reports" sub={DAILY_SUB}
      right={<><DayPicker day={r.day} days={index.map((d) => ({ day: d.day, label: dayMonth(Date.parse(d.day)) }))} />{(!day || day === index[0]?.day) && <MakeNow running={running} />}</>}
      above={<>
        <AnalysisNav current="daily" />
        {failed}
        <StatRow cols={4}>
          <Stat label="Critical" value={critical} tone={critical ? 'alarm' : 'neutral'} hint="Look today" />
          <Stat label="Attention" value={attention} tone={attention ? 'warn' : 'neutral'} hint="Fix soon" />
          <Stat label="Not enough data" value={nodata} hint="Nobody knows how they are" />
          <Stat label="Good" value={good} tone="live" hint="Nothing found by what covers them" />
        </StatRow>
        <p className="text-[13px] text-text-faint">Made {ist(r.at)}{r.how === 'now' ? ' by hand' : ''}{r.previous ? `, compared with ${dayMonth(Date.parse(r.previous))}` : ', the first one, so nothing to compare with yet'}.{r.ai && ` The AI explained ${r.ai.written} of ${r.ai.wanted} servers with problems.${r.ai.limit ? ' The day’s limit was reached.' : ''}${r.ai.problem ? ` ${r.ai.problem}` : ''}`}{running && set.ai && !r.ai ? ' The explanations are being written.' : ''}</p>
        {r.problems.length > 0 && <ul className="space-y-1 text-[14px] leading-relaxed text-text-dim">{r.problems.map((p) => <li key={p} className="flex items-start gap-2.5"><span className="led mt-[7px] shrink-0" data-on="unknown" aria-hidden /><span className="min-w-0 break-words">{p}</span></li>)}</ul>}
        {full && r.everywhere?.map((e) => <p key={e.title} className="flex items-start gap-2.5 text-[14px] leading-relaxed text-text-dim"><span className="led mt-[7px] shrink-0" data-on={e.keys ? 'alarm' : 'warn'} aria-hidden /><span className="min-w-0 break-words"><span className="text-text">{e.keys && 'SSH keys were changed. '}Wazuh saw the same thing on {e.servers} servers,</span> last {ist(e.last)}: {e.title}. If nobody on the team did it, open an incident.</span></p>)}
        {r.unmatched.length > 0 && (
          // Folded away when all is well: it is about no server on this list.
          <details open={r.unmatched.some((s) => s.up === false)} className="text-[14px] text-text-dim">
            <summary className="cursor-pointer hover:text-text">{r.unmatched.length} {r.unmatched.length === 1 ? 'monitor belongs' : 'monitors belong'} to no server on this list</summary>
            <p className="mt-2 max-w-[76ch] leading-relaxed">Uptime Kuma watches these, and MONTRA cannot tell which server they run on: they are in the Kubernetes cluster, or behind Cloudflare or a load balancer.</p>
            <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5">{r.unmatched.map((s) => <li key={s.id} className="flex items-center gap-2" title={s.target}><span className="led" data-on={s.up === false ? 'alarm' : s.up ? 'live' : 'unknown'} aria-hidden />{s.name}{s.up === false && <span className="text-text"> is down</span>}</li>)}</ul>
          </details>
        )}
      </>}
    />
  )
}
