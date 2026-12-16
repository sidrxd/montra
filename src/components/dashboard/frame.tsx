import Link from 'next/link'
import type { ReactNode } from 'react'
import { StickyHead } from './sticky-head'

/*
  The page header and body frame. Kept apart from shell.tsx, which reads the
  session on the server, because list pages that run in the browser import these.
*/

/**
 * The page header. Pinned, so where you are, the refresh control and the page's
 * own search and filters stay in reach however far down the list you are.
 */
/** A page above this one. */
export interface Crumb { href: string; label: string }

export function TopBar({
  title, right, toolbar, crumbs,
}: {
  title: ReactNode
  right?: ReactNode
  toolbar?: ReactNode
  /** The pages above this one, outermost first, shown before the title. */
  crumbs?: Crumb[]
}) {
  return (
    <StickyHead>
      <div className="flex min-h-14 items-center gap-x-4 px-5 py-2 md:min-h-16 md:px-7">
        <div className="flex min-w-0 items-baseline gap-2">
          {crumbs && crumbs.length > 0 && (
            <nav aria-label="Breadcrumb" className="flex shrink-0 items-baseline text-[15px] text-text-dim">
              <ol className="flex items-baseline gap-2">
                {crumbs.map((c, i) => (
                  // On a phone only the nearest parent shows: one step back is what fits.
                  <li key={c.href} className={`${i < crumbs.length - 1 ? 'hidden sm:flex' : 'flex'} items-baseline gap-2`}>
                    <Link href={c.href} className="hover:text-text hover:underline">{c.label}</Link>
                    <span aria-hidden className="text-text-faint">/</span>
                  </li>
                ))}
              </ol>
            </nav>
          )}
          <h1 className="font-plate truncate text-[21px] font-semibold leading-tight tracking-[-0.005em] text-text md:text-[24px]">
            {title}
          </h1>
        </div>
        {right && <div className="ml-auto flex shrink-0 items-center gap-2">{right}</div>}
      </div>
      {toolbar && <div className="px-5 pb-3 md:px-7">{toolbar}</div>}
    </StickyHead>
  )
}

/** Header plus body, with the same gutters on every page. */
export function PageFrame({
  title, sub, right, toolbar, crumbs, children,
}: {
  title: ReactNode
  sub?: ReactNode
  right?: ReactNode
  toolbar?: ReactNode
  crumbs?: Crumb[]
  children: ReactNode
}) {
  return (
    <>
      <TopBar title={title} right={right} toolbar={toolbar} crumbs={crumbs} />
      <div className="min-w-0 space-y-5 px-5 pb-16 pt-5 md:px-7">
        {sub && <div className="max-w-[90ch] text-[14px] leading-relaxed text-text-dim">{sub}</div>}
        {children}
      </div>
    </>
  )
}
