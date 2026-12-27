import Link from 'next/link'
import type { ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { PageFrame, type Crumb } from '@/components/dashboard/frame'
import { LinkLamp } from '@/components/dashboard/link-lamp'
import { Ghost, GhostCabs, Reading } from '@/components/dashboard/skeleton'
import { visibleGroups, type SettingsGroup, type SettingsKey } from './sections'

/**
 * Every Settings page: a header with its breadcrumbs, and on wide screens the settings menu beside the content. The
 * hub passes no `current` and gets no menu, because it is the menu.
 */
export function SettingsFrame({
  current, isAdmin, title, crumbs, sub, right, children,
}: {
  current?: SettingsKey
  /** Null while the session is being read: admin-only entries keep their place unnamed. */
  isAdmin: boolean | null
  title: ReactNode
  crumbs?: Crumb[]
  sub?: ReactNode
  right?: ReactNode
  children: ReactNode
}) {
  return (
    <PageFrame title={title} crumbs={crumbs} sub={sub} right={right}>
      {current ? (
        <div className="lg:grid lg:grid-cols-[208px_minmax(0,1fr)] lg:gap-7">
          <SettingsMenu groups={visibleGroups(isAdmin ?? true)} hideAdmin={isAdmin === null} current={current} />
          <div className="min-w-0 max-w-[880px] space-y-5">{children}</div>
        </div>
      ) : (
        <div className="max-w-[880px] space-y-5">{children}</div>
      )}
    </PageFrame>
  )
}

/** The settings menu, wide screens only: on a phone the hub is the menu and the breadcrumb leads back to it. */
function SettingsMenu({ groups, current, hideAdmin }: { groups: SettingsGroup[]; current: SettingsKey; hideAdmin: boolean }) {
  return (
    <nav aria-label="Settings" className="sticky top-[calc(var(--head-h)+20px)] hidden self-start lg:block">
      <div className="space-y-5">
        {groups.map((g) => (
          <div key={g.key}>
            <p className="font-plate px-2.5 pb-1.5 text-[14px] font-semibold text-text-faint">
              {g.href ? <Link href={g.href} className="hover:text-text">{g.title}</Link> : g.title}
            </p>
            <ul className="flex flex-col gap-px">
              {g.items.map((i) => {
                const active = i.key === current
                if (i.adminOnly && hideAdmin && !active) return <li key={i.key} className="flex h-9 items-center px-2.5"><Ghost className="h-3 w-20" /></li>
                return (
                  <li key={i.key}>
                    <Link
                      href={i.href}
                      aria-current={active ? 'page' : undefined}
                      className={[
                        'flex h-9 items-center gap-2.5 rounded-[3px] px-2.5 text-[14px] transition-colors duration-150',
                        active ? 'bg-face-hi text-text' : 'text-text-dim hover:bg-face hover:text-text',
                      ].join(' ')}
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
  )
}

/**
 * A group drawn as a cabinet: its stencil title, a line on what it holds, then
 * one faceplate per setting. Each faceplate opens that setting's page.
 */
export function SettingsCabinet({
  group, tapes = {}, showTitle = true,
}: { group: SettingsGroup; tapes?: Partial<Record<SettingsKey, string>>; showTitle?: boolean }) {
  return (
    <section aria-labelledby={showTitle ? `group-${group.key}` : undefined} aria-label={showTitle ? undefined : group.title} className="cabinet rounded-[4px] p-[5px]">
      {showTitle && (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-2 pb-2.5 pt-1.5">
          <h2 id={`group-${group.key}`} className="font-plate text-[17px] font-semibold tracking-[0.01em] text-text">
            {group.href ? <Link href={group.href} className="hover:underline">{group.title}</Link> : group.title}
          </h2>
          <p className="text-[13px] leading-relaxed text-text-dim">{group.blurb}</p>
        </div>
      )}
      <ul className="flex flex-col gap-px overflow-hidden rounded-[2px] bg-rail">
        {group.items.map((i) => (
          <li key={i.key}>
            <Link href={i.href} className="row-hover face flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-face-hi">
              <span className="min-w-0 flex-1">
                <span className="font-plate block text-[16px] leading-tight text-text">{i.title}</span>
                <span className="mt-0.5 block text-[13px] leading-snug text-text-dim">{i.blurb}</span>
                {/* On a phone the tape moves under the line instead of off the edge. */}
                {tapes[i.key] && <span className="tape mt-1.5 sm:hidden">{tapes[i.key]}</span>}
              </span>
              {tapes[i.key] && <span className="tape hidden sm:inline-flex">{tapes[i.key]}</span>}
              <ChevronRight className="size-4 shrink-0 text-text-faint" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The same frame while the settings are read: the menu works already. */
export function SettingsSkeleton({ titles, n, ...frame }: Omit<Parameters<typeof SettingsFrame>[0], 'children' | 'right' | 'isAdmin'> & { titles?: string[]; n?: number }) {
  return (
    <SettingsFrame {...frame} isAdmin={null} right={<Reading what="settings" />}>
      <GhostCabs titles={titles} n={n} />
    </SettingsFrame>
  )
}
