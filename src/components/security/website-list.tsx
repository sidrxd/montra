'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { acceptWebsite } from '@/app/(app)/security/actions'
import { facet } from '@/components/dashboard/controls'
import { KIND_NAME, WEB_LED, type WebRow } from '@/lib/security/websites'
import { Accept } from './accept'
import { day, ist } from './bits'
import { RackList, type Column } from './rack-list'

const DEFAULTS = { q: '', verdict: '', kind: '', server: '', sort: 'verdict', dir: 'asc', page: '1', size: '25' }
const state = (r: WebRow) => (r.accepted ? 'expected' : r.verdict)
const WORD: Record<string, string> = { act: 'Fix now', look: 'Look at it', public: 'Public page', expected: 'Expected' }
const RANK: Record<string, number> = { act: 0, look: 1, public: 2, expected: 3 }
/** Equally urgent: what can hurt most comes first. */
const HURTS: WebRow['kind'][] = ['key', 'settings', 'people', 'takeover', 'setup', 'backup', 'code', 'open', 'file', 'log', 'elsewhere', 'cert', 'plain', 'api', 'login']
const idOf = (r: WebRow) => r.key
const textOf = (r: WebRow) => `${r.site} ${r.alsoAs.join(' ')} ${r.server} ${r.what} ${r.title} ${r.links.map((l) => l.text).join(' ')} ${r.accepted?.reason ?? ''}`

const State = ({ r }: { r: WebRow }) => <span className="flex items-center gap-2 whitespace-nowrap"><span className="led" data-on={WEB_LED[state(r)]} aria-hidden />{WORD[state(r)]}</span>

function Site({ r }: { r: WebRow }) {
  return (
    <>
      <span className="break-words font-plate text-[15px] font-medium text-text">{r.site}</span>
      <div className="text-[13px] text-text-faint">{/* Two words: "Not known", or a load balancer. Neither has a page of its own. */}{r.server.includes(' ') ? (r.server === 'Not known' ? 'Server not known' : r.server) : <Link href={`/security/servers/${encodeURIComponent(r.server)}`} className="hover:text-text hover:underline">{r.server}</Link>}</div>
      {r.alsoAs.length > 0 && <details className="text-[13px] text-text-faint"><summary className="cursor-pointer hover:text-text">Same site under {r.alsoAs.length} more {r.alsoAs.length === 1 ? 'name' : 'names'}</summary><div className="mt-0.5 break-words">{r.alsoAs.join(', ')}</div></details>}
    </>
  )
}
export function WebFound({ r }: { r: WebRow }) {
  return (
    <>
      <span className="text-text">{r.what}</span>{r.title && <span className="text-text-dim">: {r.title}</span>}
      <div className="max-w-[60ch] text-[13px] leading-snug text-text-faint">{r.why}</div>
      {r.links.length > 0 && <div className="flex flex-wrap gap-x-3 text-[13px]">{r.links.map((l) => <a key={l.href} href={l.href} target="_blank" rel="noreferrer nofollow" className="break-all py-0.5 text-text-dim underline hover:text-text">{l.text === '/' ? 'Front page' : l.text}<span className="sr-only"> on {r.site} (new tab)</span></a>)}</div>}
    </>
  )
}
const accept = (r: WebRow) => <Accept key={r.accepted ? 'y' : 'n'} action={acceptWebsite} about={{ key: r.key }} accepted={r.accepted} ask="Why is this fine?" says={`${r.site}, ${r.what}`} />

const COLUMNS: Column<WebRow>[] = [
  { key: 'verdict', label: 'Verdict', className: 'pl-4', sort: (a, b) => RANK[state(a)] - RANK[state(b)] || HURTS.indexOf(a.kind) - HURTS.indexOf(b.kind), cell: (r) => <State r={r} /> },
  { key: 'site', label: 'Website', className: 'w-[24%]', sort: (a, b) => a.site.localeCompare(b.site), cell: (r) => <Site r={r} /> },
  { key: 'found', label: 'What a stranger gets', sort: (a, b) => a.what.localeCompare(b.what) || a.title.localeCompare(b.title), cell: (r) => <WebFound r={r} /> },
  { key: 'since', label: 'Since', sort: (a, b) => a.since - b.since, firstDir: 'desc', cell: (r) => <span className="tnum whitespace-nowrap text-text-dim" title={ist(r.since)}>{day(r.since)}</span> },
  { key: 'accept', label: 'Expected?', className: 'pr-4', cell: accept },
]

export function WebsiteList({ rows, ...frame }: { rows: WebRow[]; title: string; sub: ReactNode; right: ReactNode; above: ReactNode; emptyBody: { title: string; body: string } }) {
  return (
    <RackList
      {...frame} rows={rows} columns={COLUMNS} defaults={DEFAULTS} noun="findings" find="Find a website or server"
      id={idOf} text={textOf}
      filters={[
        { key: 'verdict', label: 'Verdict', options: ['act', 'look', 'public', 'expected'].map((v) => ({ value: v, label: WORD[v], n: rows.filter((r) => state(r) === v).length })), test: (r, v) => state(r) === v },
        { key: 'kind', label: 'Kind', options: facet(rows, (r) => KIND_NAME[r.kind]), test: (r, v) => KIND_NAME[r.kind] === v },
        { key: 'server', label: 'Server', options: facet(rows, (r) => r.server), test: (r, v) => r.server === v },
      ]}
      card={(r) => (
        <div className="space-y-1.5 text-[14px]">
          <State r={r} />
          <div><Site r={r} /></div>
          <div><WebFound r={r} /></div>
          <p className="text-[13px] text-text-faint">Seen since {day(r.since)}</p>
          {accept(r)}
        </div>
      )}
    />
  )
}
