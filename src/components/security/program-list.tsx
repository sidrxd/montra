import Link from 'next/link'
import { acceptProgram } from '@/app/(app)/security/actions'
import { adviceFor, SIGN, whoAndWhere, type ProgramRow } from '@/lib/security/programs'
import { Accept } from './accept'
import { ist } from './bits'

/** Suspicious programs and new scheduled jobs, one row each. `named` says which server it was, where a list has several. */
export function ProgramList({ rows, named }: { rows: ProgramRow[]; named?: boolean }) {
  return (
    <ul className="divide-y divide-line-soft rounded-[3px] bg-rail">
      {rows.map((p) => {
        const job = p.sign === 'job'
        return (
          <li key={p.key} className="flex flex-wrap items-start gap-x-3 gap-y-2 px-3 py-2.5 text-[14px] leading-relaxed">
            <span className="led mt-[7px] shrink-0" data-on={p.accepted ? 'live' : job ? 'warn' : 'alarm'} data-blink={p.running && !p.accepted ? '' : undefined} aria-hidden />
            <div className="min-w-0 flex-1 basis-[240px]">
              {named && <Link href={`/security/servers/${encodeURIComponent(p.server)}`} className="mr-2 font-plate text-[15px] text-text hover:text-locate hover:underline">{p.server}</Link>}
              <span className="text-text">{SIGN[p.sign].what}{!job && (p.running ? ', running now' : ', no longer running')}</span>
              <code className="block break-all font-mono text-[13px] text-text">{p.file}</code>
              <span className="block text-[13px] text-text-faint">
                {[whoAndWhere(p), job ? ist(p.first) : `first seen ${ist(p.first)}`, !job && !p.running && `last seen ${ist(p.last)}`].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase())}
              </span>
              {!p.accepted && <span className="block text-[13px] text-text-dim">{SIGN[p.sign].why} {adviceFor(p.sign)}</span>}
            </div>
            <Accept action={acceptProgram} about={{ key: p.key }} accepted={p.accepted} ask="Why is this meant to be there?" says={`${p.file} on ${p.server}`} />
          </li>
        )
      })}
    </ul>
  )
}
