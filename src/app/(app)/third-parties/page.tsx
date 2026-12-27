import { Suspense } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { Empty } from '@/components/dashboard/empty'
import { ChecksFrame, ChecksSkeleton } from '@/components/checks/frame'
import { ChecksList, type CheckRow } from '@/components/checks/list'
import { requireUser } from '@/lib/auth/dal'
import { templateFor } from '@/lib/checks/catalog'
import { describeSchedule } from '@/lib/checks/schedule'
import { listChecks, readAt, readState } from '@/lib/checks/store'
import { CATEGORY_WORDS } from '@/lib/checks/types'

export const metadata: Metadata = { title: 'Third parties' }

const SUB = 'The services the team depends on, checked on a schedule: keys still accepted, accounts active, balances and quotas not used up.'

export default function Page({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  return <Suspense fallback={<ChecksSkeleton current="list" title="Third parties" wide rows={10} sub={SUB} />}><Content searchParams={searchParams} /></Suspense>
}

async function Content({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const me = await requireUser()
  const { deleted } = await searchParams
  const defs = listChecks()
  const st = readState()
  const now = readAt()
  const rows: CheckRow[] = defs.map((d) => {
    const t = templateFor(d.template)
    const s = st.checks[d.id]
    const status: CheckRow['status'] = !d.enabled ? 'paused' : s?.confirmed ?? (s?.last ? s.last.status : 'never')
    return {
      id: d.id, name: d.name, provider: t?.provider ?? d.template, category: t?.category ?? 'generic', products: d.products,
      status, reason: s?.last?.reason ?? '', ms: s?.last?.ms ?? null, lastRunAt: s?.lastRunAt ?? null, nextRunAt: s?.nextRunAt ?? null,
      schedule: describeSchedule(d.schedule), tier: t?.tier ?? 'free',
    }
  })
  const isAdmin = me.role === 'admin'
  const failing = rows.filter((r) => r.status === 'fail').length
  return (
    <ChecksFrame current="list" title="Third parties" wide
      sub={SUB}
      right={isAdmin ? <Link href="/third-parties/new" className="switch border-cabinet-edge bg-cabinet text-text">Add a check</Link> : undefined}>
      {deleted && <p role="status" className="text-[14px] text-text"><span className="led mr-2 align-middle" data-on="live" aria-hidden />Check “{deleted}” deleted, with its history.</p>}
      {!rows.length ? (
        <Empty title="No checks yet"
          body={isAdmin ? 'Add the first one from the catalog: each kind of check says what it calls, what it costs, and the smallest key it needs.' : 'An admin adds checks; once they run, their results appear here.'}
          action={isAdmin ? <Link href="/third-parties/new" className="switch mt-2">Add a check</Link> : undefined} />
      ) : (
        <>
          {failing > 0 && <p className="text-[14px] text-text"><span className="led mr-2 align-middle" data-on="alarm" aria-hidden />{failing} check{failing === 1 ? ' is' : 's are'} failing.</p>}
          <ChecksList rows={rows} now={now} canRun={me.role !== 'viewer'} categories={CATEGORY_WORDS} />
        </>
      )}
    </ChecksFrame>
  )
}
