'use client'

import { useActionState, type ReactNode } from 'react'
import Link from 'next/link'
import { acceptPort, runOutsideNow, type SecState } from '@/app/(app)/security/actions'
import { Outcome, Submit } from '@/components/auth/form-bits'
import { facet } from '@/components/dashboard/controls'
import type { OpenPort } from '@/lib/security/outside'
import { Accept } from './accept'
import { ist } from './bits'
import { RackList, type Column } from './rack-list'

const DEFAULTS = { q: '', risk: '', service: '', server: '', sort: 'risk', dir: 'asc', page: '1', size: '25' }
const kind = (p: OpenPort) => (p.accepted ? 'expected' : p.risk)
const WORD: Record<string, string> = { never: 'Close it', review: 'Look at it', expected: 'Expected' }
const LED: Record<string, string> = { never: 'alarm', review: 'warn', expected: 'live' }
const RANK: Record<string, number> = { never: 0, review: 1, expected: 2 }
const idOf = (p: OpenPort) => `${p.name} ${p.ip}:${String(p.port).padStart(5, '0')}`
const textOf = (p: OpenPort) => `${p.name} ${p.ip} ${p.port} ${p.service} ${p.accepted?.reason ?? ''}`

function State({ p }: { p: OpenPort }) {
  return <span className="flex items-center gap-2 whitespace-nowrap"><span className="led" data-on={LED[kind(p)]} aria-hidden />{WORD[kind(p)]}</span>
}

const accept = (p: OpenPort) => <Accept key={p.accepted ? 'y' : 'n'} action={acceptPort} about={{ ip: p.ip, port: p.port }} accepted={p.accepted} ask="Why must the internet reach it?" says={`${p.name} port ${p.port}`} />

const server = (p: OpenPort) => <Link href={`/security/servers/${encodeURIComponent(p.name)}`} className="font-plate text-[15px] font-medium text-text hover:text-locate hover:underline">{p.name}</Link>

const COLUMNS: Column<OpenPort>[] = [
  { key: 'risk', label: 'Verdict', className: 'pl-4', sort: (a, b) => RANK[kind(a)] - RANK[kind(b)], cell: (p) => <State p={p} /> },
  { key: 'server', label: 'Server', sort: (a, b) => a.name.localeCompare(b.name), cell: (p) => <>{server(p)}<div className="tnum text-[13px] text-text-faint">{p.ip}</div></> },
  { key: 'port', label: 'Port', sort: (a, b) => a.port - b.port, cell: (p) => <span className="tnum text-text">{p.port}</span> },
  { key: 'service', label: 'Usually', sort: (a, b) => a.service.localeCompare(b.service), cell: (p) => <>{p.service}<div className="max-w-[44ch] text-[13px] leading-snug text-text-faint">{p.why}</div></> },
  { key: 'since', label: 'Open since', sort: (a, b) => a.since - b.since, firstDir: 'desc', cell: (p) => <span className="tnum whitespace-nowrap text-text-dim">{ist(p.since)}</span> },
  { key: 'accept', label: 'Expected?', className: 'pr-4', cell: accept },
]

export function PortList({ rows, ...frame }: { rows: OpenPort[]; title: string; sub: ReactNode; right: ReactNode; above: ReactNode; emptyBody: { title: string; body: string } }) {
  return (
    <RackList
      {...frame} rows={rows} columns={COLUMNS} defaults={DEFAULTS} noun="open ports" find="Find a server, port or service"
      id={idOf} text={textOf}
      filters={[
        { key: 'risk', label: 'Verdict', options: ['never', 'review', 'expected'].map((v) => ({ value: v, label: WORD[v], n: rows.filter((r) => kind(r) === v).length })), test: (r, v) => kind(r) === v },
        { key: 'service', label: 'Service', options: facet(rows, (r) => r.service), test: (r, v) => r.service === v },
        { key: 'server', label: 'Server', options: facet(rows, (r) => r.name), test: (r, v) => r.name === v },
      ]}
      card={(p) => (
        <div className="space-y-1.5 text-[14px]">
          <div className="flex items-center justify-between gap-3">{server(p)}<State p={p} /></div>
          <p className="text-text-dim"><span className="tnum text-text">{p.port}</span> {p.service} <span className="tnum text-[13px] text-text-faint">{p.ip}</span></p>
          <p className="text-[13px] leading-snug text-text-faint">{p.why} Open since {ist(p.since)}.</p>
          {accept(p)}
        </div>
      )}
    />
  )
}

export function TestNow({ running }: { running: boolean }) {
  const [state, action] = useActionState<SecState>(runOutsideNow, {})
  return (
    <form action={() => action()} className="flex flex-wrap items-center gap-3">
      {running ? <span className="flex items-center gap-2 text-[14px] text-text-dim"><span className="led" data-on="locate" data-blink aria-hidden />Testing now. This takes about ten minutes.</span> : <Submit main busy="Starting">Test now</Submit>}
      {!running && <Outcome ok={state.ok} error={state.error} />}
    </form>
  )
}
