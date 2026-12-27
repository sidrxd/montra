import { Suspense } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { Empty } from '@/components/dashboard/empty'
import { ChecksFrame, ChecksSkeleton, CHECKS_ROOT } from '@/components/checks/frame'
import { CheckForm } from '@/components/checks/check-form'
import { Cab } from '@/components/alerting/bits'
import { requireUser } from '@/lib/auth/dal'
import { CATALOG, templateFor, templateInfo } from '@/lib/checks/catalog'
import { CATEGORY_WORDS, type Category } from '@/lib/checks/types'

export const metadata: Metadata = { title: 'Add a check' }
type Search = Promise<{ kind?: string }>

export default function Page({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<ChecksSkeleton current="new" title="Add a check" crumbs={[CHECKS_ROOT]} n={3} />}><Content searchParams={searchParams} /></Suspense>
}

const TIER_WORD = { free: 'free', metered: 'costs per run', canary: 'sends or writes' } as const

async function Content({ searchParams }: { searchParams: Search }) {
  const me = await requireUser()
  const { kind } = await searchParams
  const crumbs = [CHECKS_ROOT]
  if (me.role !== 'admin') return <ChecksFrame current="new" title="Add a check" crumbs={crumbs}><Empty title="Only an admin can add checks" body="Checks hold service keys, so adding one is an admin's job." /></ChecksFrame>

  const t = kind ? templateFor(kind) : undefined
  if (t) {
    const info = templateInfo(t)
    return (
      <ChecksFrame current="new" title={t.name} crumbs={[...crumbs, { href: '/third-parties/new', label: 'Add a check' }]} sub={t.what}>
        <Cab title="About this check">
          <ul className="space-y-1.5 text-[14px] text-text-dim">
            <li><span className="text-text-faint">Calls:</span> {t.what} <a className="underline" href={t.docs} target="_blank" rel="noreferrer">Provider docs</a></li>
            <li><span className="text-text-faint">Cost:</span> {t.tier === 'free' ? 'free, read-only' : t.unitCost}</li>
            {t.leastPrivilege && <li><span className="text-text-faint">Key to use:</span> {t.leastPrivilege} To catch a revoked production key, use that same key here; a separate read-only key only proves the account works.</li>}
            {t.caveat && <li><span className="text-text-faint">Note:</span> {t.caveat}</li>}
          </ul>
        </Cab>
        <Cab>
          <CheckForm t={info} initial={{ name: '', products: [], values: {}, secretsSet: [], schedule: t.defaultSchedule, enabled: true, notify: true, costAccepted: false }} />
        </Cab>
      </ChecksFrame>
    )
  }

  const groups = new Map<Category, typeof CATALOG>()
  for (const x of CATALOG) groups.set(x.category, [...(groups.get(x.category) ?? []), x])
  return (
    <ChecksFrame current="new" title="Add a check" crumbs={crumbs} sub="Choose what to check. Every entry was matched to the provider's own documentation; anything else can be watched with a generic HTTP, TLS or DNS check at the end.">
      {[...groups.entries()].map(([cat, list]) => (
        <Cab key={cat} title={CATEGORY_WORDS[cat]}>
          <ul className="grid gap-px sm:grid-cols-2">
            {list.map((x) => (
              <li key={x.id}>
                <Link href={`/third-parties/new?kind=${x.id}`} className="face flex h-full flex-col gap-1 rounded-[3px] px-3 py-2.5 hover:bg-face-hi">
                  <span className="flex flex-wrap items-center gap-2"><span className="font-plate text-[15px] font-medium text-text">{x.name}</span><span className="tape">{TIER_WORD[x.tier]}</span></span>
                  <span className="text-[13px] leading-relaxed text-text-dim">{x.what}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Cab>
      ))}
    </ChecksFrame>
  )
}
