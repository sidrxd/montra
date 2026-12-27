import Link from 'next/link'
import type { ReactNode } from 'react'
import { PageFrame, type Crumb } from '@/components/dashboard/frame'
import { LinkLamp } from '@/components/dashboard/link-lamp'
import { GhostCabs, GhostRows, Reading } from '@/components/dashboard/skeleton'

/**
 * Every Alerts page: breadcrumbs, and on wide screens
 * the alerting menu beside the content. One ordered list feeds menu and crumbs.
 */

export type AlertingKey = 'overview' | 'rules' | 'silences' | 'contacts' | 'routing' | 'mute' | 'templates' | 'changes' | 'settings'

export const ALERTING_MENU: Array<{ group: string; items: Array<{ key: AlertingKey; title: string; href: string }> }> = [
  { group: 'Alerts', items: [
    { key: 'overview', title: 'Overview', href: '/alerts' },
    { key: 'rules', title: 'Rules', href: '/alerts/rules' },
    { key: 'silences', title: 'Silences', href: '/alerts/silences' },
  ] },
  { group: 'Notifications', items: [
    { key: 'contacts', title: 'Contact points', href: '/alerts/contact-points' },
    { key: 'routing', title: 'Routing', href: '/alerts/routing' },
    { key: 'mute', title: 'Mute timings', href: '/alerts/mute-timings' },
    { key: 'templates', title: 'Message templates', href: '/alerts/templates' },
  ] },
  { group: 'Control', items: [
    { key: 'changes', title: 'Changes', href: '/alerts/changes' },
    { key: 'settings', title: 'Alerting settings', href: '/alerts/settings' },
  ] },
]

export const crumb = (key: AlertingKey): Crumb => {
  const i = ALERTING_MENU.flatMap((g) => g.items).find((x) => x.key === key)!
  return { href: i.href, label: i.title }
}
export const ALERTS_ROOT: Crumb = { href: '/alerts', label: 'Alerts' }

export function AlertingFrame({
  current, title, crumbs, sub, right, children, wide = false,
}: {
  current: AlertingKey
  title: ReactNode
  crumbs?: Crumb[]
  sub?: ReactNode
  right?: ReactNode
  children: ReactNode
  /** Lists and editors that need the full width. */
  wide?: boolean
}) {
  return (
    <PageFrame title={title} crumbs={crumbs} sub={sub} right={right}>
      <div className="lg:grid lg:grid-cols-[196px_minmax(0,1fr)] lg:gap-7">
        <nav aria-label="Alerts" className="sticky top-[calc(var(--head-h)+20px)] hidden self-start lg:block">
          <div className="space-y-5">
            {ALERTING_MENU.map((g) => (
              <div key={g.group}>
                <p className="font-plate px-2.5 pb-1.5 text-[14px] font-semibold text-text-faint">{g.group}</p>
                <ul className="flex flex-col gap-px">
                  {g.items.map((i) => {
                    const active = i.key === current
                    return (
                      <li key={i.key}>
                        <Link
                          href={i.href}
                          aria-current={active ? 'page' : undefined}
                          className={['flex h-9 items-center gap-2.5 rounded-[3px] px-2.5 text-[14px] transition-colors duration-150',
                            active ? 'bg-face-hi text-text' : 'text-text-dim hover:bg-face hover:text-text'].join(' ')}
                        >
                          {i.title}
                          <LinkLamp active={active} className="ml-auto" />
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </div>
        </nav>
        {/* On narrower screens the same sections as a strip of switches. */}
        <nav aria-label="Alerts sections" className="-mx-1 mb-4 flex gap-1 overflow-x-auto px-1 pb-1 lg:hidden">
          {ALERTING_MENU.flatMap((g) => g.items).map((i) => (
            <Link key={i.key} href={i.href} aria-current={i.key === current ? 'page' : undefined} className="switch shrink-0">{i.title}</Link>
          ))}
        </nav>
        <div className={`min-w-0 space-y-5 ${wide ? '' : 'max-w-[980px]'}`}>{children}</div>
      </div>
    </PageFrame>
  )
}

/** The same frame while Grafana is asked: the menu works already. */
export function AlertingSkeleton({ rows, titles, n, what = 'Grafana', ...frame }: Omit<Parameters<typeof AlertingFrame>[0], 'children' | 'right'> & {
  /** A list of this many rows; otherwise cabinets. */
  rows?: number
  titles?: string[]
  n?: number
  what?: string
}) {
  return (
    <AlertingFrame {...frame} right={<Reading what={what} />}>
      {rows ? <GhostRows n={rows} /> : <GhostCabs titles={titles} n={n} />}
    </AlertingFrame>
  )
}
