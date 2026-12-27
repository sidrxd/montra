import { Suspense } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { PageFrame } from '@/components/dashboard/frame'
import { GhostCabs, PageSkeleton } from '@/components/dashboard/skeleton'
import { CellLamp, StatusLamp, Strip } from '@/components/reports/bits'
import { OnlyAdmins } from '@/components/reports/day-page'
import { Card, day as dayMonth, ist } from '@/components/security/bits'
import { dayNumber } from '@/lib/reports/diff'
import { bytes, minutes } from '@/lib/reports/rules'
import { readDay, readIndex } from '@/lib/reports/store'
import { SOURCE_NAME, SOURCES, STATUS_WORD, type Figure, type Finding } from '@/lib/reports/types'
import { reportAccess, shown } from '@/lib/reports/view'

export const metadata: Metadata = { title: 'Daily report' }
type Params = Promise<{ day: string; server: string }>
const UP = { href: '/analysis', label: 'Daily reports' }

export default function Page({ params }: { params: Params }) {
  return <Suspense fallback={<PageSkeleton title="Daily report" crumbs={[UP]} what="the report"><GhostCabs titles={['What was found', 'Who looked', 'Figures']} /></PageSkeleton>}><Content params={params} /></Suspense>
}

const SURE = { high: 'Cause: quite sure', medium: 'Cause: fairly sure', low: 'Cause: not sure' }
const NOT = {
  limit: 'No explanation: the day’s limit for the AI was reached before this server.', failed: 'No explanation: the AI did not answer.',
  customer: 'No explanation: this server may belong to a customer, so nothing about it is sent to the AI.', investigation: 'No explanation: nothing about a server under investigation is sent to the AI.',
}
const LED = { critical: 'alarm', attention: 'warn', info: 'locate' }

function Found({ f, day }: { f: Finding; day: string }) {
  const n = f.since ? dayNumber(f.since, day) : 1
  return (
    <li className="flex items-start gap-2.5 px-3 py-2.5 text-[14px] leading-relaxed">
      <span className="led mt-[7px] shrink-0" data-on={LED[f.level]} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="break-words"><span className="sr-only">{f.level}: </span><span className={f.level === 'info' ? 'text-text-dim' : 'text-text'}>{f.what}</span></p>
        {f.fix && <p className="break-words text-text-dim [font-variant-ligatures:none]">{f.fix}</p>}
        {f.lines && <pre className="mt-2 overflow-x-auto rounded-[2px] bg-cabinet p-2 font-mono text-[12px] leading-relaxed text-text-dim">{f.lines.join('\n')}</pre>}
      </div>
      <span className="shrink-0 text-right text-[13px] text-text-faint">{SOURCE_NAME[f.source]}{f.change && <span className="block">{f.change === 'new' ? 'New' : `Day ${n}`}</span>}</span>
    </li>
  )
}

const pct = (v: number | null) => (v === null ? null : `${v.toFixed(v < 10 ? 1 : 0)}%`)
const plain = (v: number | null) => (v === null ? null : v.toFixed(2))
const Td = ({ v }: { v: string | null }) => <td className="tnum px-3 py-2 text-right text-text">{v ?? <span className="text-text-faint">Not known</span>}</td>
const FigureRow = ({ name, f, as }: { name: string; f: Figure; as: (v: number | null) => string | null }) => (
  <tr className="face"><th scope="row" className="px-3 py-2 text-left font-normal text-text-dim">{name}</th><Td v={as(f.now)} /><Td v={as(f.day)} /><Td v={as(f.peak)} /><Td v={as(f.week)} /></tr>
)

async function Content({ params }: { params: Params }) {
  const p = await params, server = decodeURIComponent(p.server)
  const { refused, full } = await reportAccess()
  if (refused) return <OnlyAdmins title={server} />
  const r = readDay(p.day), raw = r?.servers.find((s) => s.server === server)
  if (!r || !raw) notFound()
  const s = shown(raw, full), g = s.figures
  const by = new Map(readIndex().map((d) => [d.day, d.statuses[server] ?? null]))
  const month = Array.from({ length: 30 }, (_, i) => new Date(Date.parse(p.day) - (29 - i) * 86_400_000).toISOString().slice(0, 10)).map((day) => ({ day, status: by.get(day) ?? null }))
  const hidden = !full && s.findings.length < raw.findings.length
  return (
    <PageFrame title={server} crumbs={[UP, ...(readIndex()[0]?.day === p.day ? [] : [{ href: `/analysis/day/${p.day}`, label: dayMonth(Date.parse(p.day)) }])]}
      right={<><Link href={`/hosts/${encodeURIComponent(server)}`} className="switch max-sm:hidden">Host page</Link><Link href={`/analysis/run?host=${encodeURIComponent(server)}`} className="switch border-cabinet-edge bg-cabinet text-text">Analyse further</Link></>}>
      <Card id="found" title="What was found" tape={<span className="flex items-center gap-2"><StatusLamp status={s.status} />{STATUS_WORD[s.status]}</span>}
        lead={`The 24 hours before ${ist(r.at)}.${s.before && s.before !== s.status ? ` The report before said ${STATUS_WORD[s.before].toLowerCase()}.` : ''}`}>
        {s.findings.length > 0 ? <ul className="divide-y divide-line-soft rounded-[3px] bg-rail">{s.findings.map((f) => <Found key={f.key + f.source} f={f} day={p.day} />)}</ul>
          : !hidden && <p className="text-[14px] text-text-dim">{s.status === 'good' ? 'Nothing. Below is who looked.' : 'Nothing, but not everything that should look could. Below is what is missing.'}</p>}
        {hidden && <p className="mt-3 text-[14px] text-text-dim">There are also security findings. <Link href="/settings/profile" className="text-text underline">Turn on two-step sign-in</Link> to read them.</p>}
        {s.solved.length > 0 && <div className="mt-4"><h3 className="text-[14px] font-medium text-text">Solved since the last report</h3><ul className="mt-1.5 space-y-1 text-[14px] text-text-dim">{s.solved.map((x) => <li key={x.what} className="flex items-start gap-2.5"><span className="led mt-[7px] shrink-0" data-on="live" aria-hidden />{x.what}</li>)}</ul></div>}
        {s.unchecked.length > 0 && <div className="mt-4"><h3 className="text-[14px] font-medium text-text">Reported before, and not checked this time</h3><ul className="mt-1.5 space-y-1 text-[14px] text-text-dim">{s.unchecked.map((x) => <li key={x.key} className="flex items-start gap-2.5"><span className="led mt-[7px] shrink-0" data-on="unknown" aria-hidden />{x.what}</li>)}</ul></div>}
      </Card>
      {s.explained && (
        <Card id="words" title="What it probably means" tape={`${SURE[s.explained.sure]}`}>
          <div className="max-w-[80ch] space-y-3 text-[14px] leading-relaxed">
            <p className="break-words text-text">{s.explained.summary}</p>
            <p className="break-words text-text-dim"><span className="text-text">Likely cause:</span> {s.explained.cause}</p>
            {s.explained.steps.length > 0 && <div><h3 className="font-medium text-text">What to check</h3><ol className="mt-1.5 list-decimal space-y-1.5 pl-5 text-text-dim">{s.explained.steps.map((x) => <li key={x} className="break-words [font-variant-ligatures:none]">{x}</li>)}</ol></div>}
            <p className="text-[13px] text-text-faint">Written by AI from the findings above, and it can be wrong. Read a command before you run it.{s.explained.left ? ` ${s.explained.left === 1 ? 'One suggestion' : `${s.explained.left} suggestions`} that would have changed something on the server ${s.explained.left === 1 ? 'was' : 'were'} left out.` : ''}</p>
          </div>
        </Card>
      )}
      {s.notExplained && <p className="text-[13px] text-text-faint">{NOT[s.notExplained]}</p>}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card id="looked" title="Who looked">
          <ul className="divide-y divide-line-soft rounded-[3px] bg-rail">
            {SOURCES.map((k) => <li key={k} className="flex items-start gap-3 px-3 py-2 text-[14px]"><span className="mt-[5px] w-5 shrink-0"><CellLamp c={s.cells[k]} source={k} /></span><span className="w-[116px] shrink-0 text-text" aria-hidden>{SOURCE_NAME[k]}</span><span className="min-w-0 break-words text-text-dim" aria-hidden>{s.cells[k].text}</span></li>)}
          </ul>
        </Card>
        <Card id="month" title="The last 30 days" lead={`${month.filter((d) => d.status).length} of 30 days have a report.`}><Strip days={month} /></Card>
      </div>
      {g && (
        <Card id="figures" title="Figures">
          <div className="overflow-x-auto rounded-[3px] bg-rail">
            <table className="w-full min-w-[460px] border-separate border-spacing-y-px text-[14px]">
              <thead><tr className="text-[13px] text-text-dim"><th scope="col" className="px-3 py-1.5 text-left font-medium"><span className="sr-only">What</span></th>{['Now', 'Average, 24 h', 'Highest, 24 h', 'Average, 7 days'].map((t) => <th key={t} scope="col" className="px-3 py-1.5 text-right font-medium">{t}</th>)}</tr></thead>
              <tbody><FigureRow name="CPU" f={g.cpu} as={pct} /><FigureRow name="Memory" f={g.mem} as={pct} /><FigureRow name={g.cores ? `Load, on ${g.cores} ${g.cores === 1 ? 'core' : 'cores'}` : 'Load'} f={g.load} as={plain} /></tbody>
            </table>
          </div>
          <ul className="mt-3 divide-y divide-line-soft rounded-[3px] bg-rail text-[14px]">
            {g.disks.map((d) => <li key={d.mount} className="flex flex-wrap items-baseline justify-between gap-x-4 px-3 py-2"><span className="break-all text-text">{d.mount}</span><span className="tnum text-text-dim">{Math.floor(d.usedPct)}% of {bytes(d.size)}{d.perDay && d.perDay > 1e6 ? `, fills by ${bytes(d.perDay)} a day` : ''}</span></li>)}
          </ul>
          <p className="mt-3 text-[13px] text-text-faint">{g.bootAt ? `Running for ${minutes((r.at - g.bootAt) / 60_000)}. ` : ''}{g.errors === null ? 'Its system log does not reach the log store, so errors were not counted.' : `${g.errors.toLocaleString('en-IN')} lines in its system log mention an error.`}</p>
        </Card>
      )}
      {s.sites.length > 0 && (
        <Card id="sites" title="Its websites and ports" lead="As Uptime Kuma sees them from outside.">
          <ul className="divide-y divide-line-soft rounded-[3px] bg-rail text-[14px]">
            {s.sites.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                <span className="led" data-on={x.up === false ? 'alarm' : x.up ? 'live' : 'unknown'} aria-hidden /><span className="text-text">{x.name}<span className="sr-only">{x.up === false ? ' is down' : x.up ? ' is up' : ' is not known'}</span></span><span className="min-w-0 break-all text-[13px] text-text-faint">{x.target}</span>
                <span className="tnum ml-auto text-[13px] text-text-dim">{[x.upDay !== null && `up ${(x.upDay * 100).toFixed(x.upDay === 1 ? 0 : 2)}% of the day`, x.up && x.responseMs !== null && `${Math.round(x.responseMs)} ms`, x.certDays !== null && `certificate ${Math.round(x.certDays)} days`].filter(Boolean).join(', ')}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </PageFrame>
  )
}
