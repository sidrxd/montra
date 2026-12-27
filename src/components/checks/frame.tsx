import Link from 'next/link'
import type { ReactNode } from 'react'
import { PageFrame, type Crumb } from '@/components/dashboard/frame'
import { LinkLamp } from '@/components/dashboard/link-lamp'
import { GhostCabs, GhostRows, Reading } from '@/components/dashboard/skeleton'
import { hostOverrides } from '@/lib/checks/http'

export type ChecksKey = 'list' | 'new' | 'settings'

export const CHECKS_MENU: Array<{ key: ChecksKey; title: string; href: string }> = [
  { key: 'list', title: 'Checks', href: '/third-parties' },
  { key: 'new', title: 'Add a check', href: '/third-parties/new' },
  { key: 'settings', title: 'Settings', href: '/third-parties/settings' },
]

export const CHECKS_ROOT: Crumb = { href: '/third-parties', label: 'Third parties' }

/** Every Third parties page: crumbs and the short section menu. */
export function ChecksFrame({ current, title, crumbs, sub, right, children, wide = false }: {
  current: ChecksKey | null
  title: ReactNode
  crumbs?: Crumb[]
  sub?: ReactNode
  right?: ReactNode
  children: ReactNode
  wide?: boolean
}) {
  const overrides = [...hostOverrides().entries()]
  return (
    <PageFrame title={title} crumbs={crumbs} sub={sub} right={right}>
      <nav aria-label="Third parties" className="-mx-1 mb-5 flex gap-1 overflow-x-auto px-1 pb-1">
        {CHECKS_MENU.map((i) => (
          <Link key={i.key} href={i.href} aria-current={i.key === current ? 'page' : undefined} className="switch shrink-0">
            <LinkLamp active={i.key === current} />{i.title}
          </Link>
        ))}
      </nav>
      {overrides.length > 0 && (
        <p role="alert" className="mb-5 rounded-[3px] border border-[color-mix(in_srgb,var(--warn)_45%,transparent)] px-3 py-2 text-[13.5px] text-text">
          <span className="led mr-2 align-middle" data-on="warn" aria-hidden />
          Lab mode: requests to {overrides.map(([h]) => h).join(', ')} go to a mock, not the real provider (CHECKS_HOST_OVERRIDE is set).
        </p>
      )}
      <div className={`min-w-0 space-y-5 ${wide ? '' : 'max-w-[980px]'}`}>{children}</div>
    </PageFrame>
  )
}

/** The same frame while the checks are read: the menu works already. */
export function ChecksSkeleton({ rows, titles, n, ...frame }: Omit<Parameters<typeof ChecksFrame>[0], 'children' | 'right'> & { rows?: number; titles?: string[]; n?: number }) {
  return (
    <ChecksFrame {...frame} right={<Reading what="the checks" />}>
      {rows ? <GhostRows n={rows} /> : <GhostCabs titles={titles} n={n} />}
    </ChecksFrame>
  )
}
