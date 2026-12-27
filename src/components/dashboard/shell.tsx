import Link from 'next/link'
import { Suspense, type ReactNode } from 'react'
import { LogOut, Settings as SettingsIcon, SquareTerminal } from 'lucide-react'
import { getCurrentUser } from '@/lib/auth/dal'
import { configuredSources } from '@/lib/config'
import { sidebarFigures } from '@/lib/fleet'
import { SignOutButton } from '@/components/auth/sign-out'
import { ThemeSwitch } from './theme-switch'
import { FindButton, HostFinder } from './host-finder'
import { ReportFigures } from './nav-figures'
import { FootItem, FootLink, SideList, SideNav, StripItem, StripLink, StripList, StripNav } from './side-nav'

/** The mark: a cabinet front with three units, one LED lit. */
export function Mark() {
  return (
    <svg width="18" height="22" viewBox="0 0 18 22" aria-hidden className="shrink-0">
      <rect x="0.5" y="0.5" width="17" height="21" rx="1.5" fill="var(--cabinet)" stroke="var(--cabinet-edge)" />
      {[4, 9, 14].map((y) => (
        <rect key={y} x="3" y={y} width="12" height="4" rx="0.5" fill="var(--face-hi)" />
      ))}
      <circle cx="5" cy="11" r="1.1" fill="var(--live-lamp)" />
    </svg>
  )
}

/**
 * The sidebar, drawn once by app/(app)/layout.tsx around every signed-in page.
 *
 * It stays because an operator moves between these views constantly, and it
 * stays the same element: pages and their loading plates render beside it and
 * never redraw it. Which section is lit comes from the address (side-nav.tsx),
 * so no page can light the wrong one.
 *
 * Everything that reads the session sits in its own boundary, so the rest of
 * the sidebar is there before the session has been read.
 */
export function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-face-hi focus:px-3 focus:py-2 focus:text-[13px] focus:text-text"
      >
        Skip to content
      </a>

      {/* A full sidebar from md; between sm and md, a laptop window split beside
          a terminal, it narrows to an icon rail rather than disappearing. On a short
          window its rows tighten, and past that it scrolls: Sign out is never cut off. */}
      <aside className="sticky top-0 hidden h-screen w-14 shrink-0 flex-col overflow-y-auto border-r border-line-soft bg-side [scrollbar-width:none] sm:flex md:w-[208px]">
        <Link href="/" aria-label="MONTRA overview" className="flex h-16 shrink-0 items-center justify-center gap-2.5 md:justify-start md:px-5 short:h-14">
          <Mark />
          <span className="font-plate hidden text-[19px] font-semibold tracking-[0.06em] text-text md:inline">MONTRA</span>
        </Link>

        <div className="px-2 pb-3 md:px-3">
          <FindButton variant="side" />
        </div>

        <nav className="flex flex-col gap-px px-2 pt-1 md:px-3" aria-label="Sections">
          <Suspense fallback={<SideList current={null} />}><SideNav /></Suspense>
        </nav>

        <div className="mt-auto flex flex-col items-center gap-1 border-t border-line-soft py-3 md:block md:px-3 md:pb-5 md:pt-3 md:short:pb-3">
          <Suspense fallback={null}><TerminalLink /></Suspense>
          <Suspense fallback={<FootItem {...SETTINGS} />}><FootLink {...SETTINGS} /></Suspense>
          <div className="md:hidden"><ThemeSwitch compact /></div>
          <div className="hidden md:block">
            <div className="mt-3 px-1">
              <ThemeSwitch />
              <div className="mt-3 min-h-[20px] text-[12px] leading-relaxed text-text-faint">
                <Suspense fallback={null}><SourceStatus /></Suspense>
              </div>
            </div>
            <Suspense fallback={<div className="mt-4 h-[41px] border-t border-line-soft" />}><SignedIn /></Suspense>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* On a phone the sidebar folds into this strip so an on-call engineer
            can still reach every section. */}
        <div className="border-b border-line-soft bg-side sm:hidden">
          <div className="flex h-14 items-center justify-between gap-2 pl-4 pr-2">
            <Link href="/" className="flex h-11 items-center gap-2">
              <Mark />
              <span className="font-plate text-[18px] font-semibold tracking-[0.06em] text-text">MONTRA</span>
            </Link>
            <div className="flex items-center">
              <ThemeSwitch compact />
              <FindButton variant="strip" />
            </div>
          </div>
          <nav aria-label="Sections" className="flex gap-1 overflow-x-auto px-3 pb-2">
            <Suspense fallback={<StripList current={null} />}><StripNav /></Suspense>
            <Suspense fallback={null}><TerminalStripLink /></Suspense>
            <Suspense fallback={<StripItem href="/settings" label="Settings" />}><StripLink href="/settings" label="Settings" /></Suspense>
          </nav>
        </div>
        <main id="content" tabIndex={-1} className="flex min-w-0 flex-1 flex-col outline-none">{children}</main>
      </div>
      <HostFinder />
      <Suspense fallback={null}><FirstFigures /></Suspense>
    </div>
  )
}

const SETTINGS = { href: '/settings', label: 'Settings', icon: <SettingsIcon className="size-4 shrink-0 opacity-80" aria-hidden /> }

/** Admins only: the terminal reaches servers, so it is not shown to viewers at all. */
async function TerminalLink() {
  const me = await getCurrentUser()
  if (me?.role !== 'admin') return null
  return <FootLink href="/terminal" label="Terminal" icon={<SquareTerminal className="size-4 shrink-0 opacity-80" aria-hidden />} />
}

async function TerminalStripLink() {
  const me = await getCurrentUser()
  if (me?.role !== 'admin') return null
  return <StripLink href="/terminal" label="Terminal" />
}

/** Figures for the pages that do not read the fleet themselves. Never redirects: the page decides that. */
async function FirstFigures() {
  if (!(await getCurrentUser())) return null
  const r = await sidebarFigures()
  return r && <ReportFigures {...r} />
}

/** Who is at the console, and the way out. */
async function SignedIn() {
  const me = await getCurrentUser()
  if (!me) return null
  return (
    <div className="mt-4 flex items-center gap-2 border-t border-line-soft px-1 pt-3">
      <span className="min-w-0 flex-1 truncate text-[12.5px] text-text-faint">
        <span className="sr-only">Signed in as </span>
        <span className="font-plate text-[14px] text-text-dim">{me.username}</span>
      </span>
      <SignOutButton title="Sign out" className="switch h-7 px-2 text-[13px]">
        <LogOut className="size-3.5" aria-hidden /> Sign out
      </SignOutButton>
    </div>
  )
}

/** Which sources are connected, at the foot of the sidebar. The time they were
 *  read sits by the Refresh control instead, next to the act that changes it. */
async function SourceStatus() {
  if (!(await getCurrentUser())) return null
  const { metrics, uptimeKuma } = await configuredSources()
  const read = ['Teleport', metrics && 'Grafana', uptimeKuma && 'Uptime Kuma'].filter(Boolean) as string[]
  const said = read.length === 1 ? `${read[0]} only` : `${read.slice(0, -1).join(', ')} and ${read.at(-1)}`
  return (
    <span className="flex items-center gap-2 text-text-dim">
      <span className="led" data-on={metrics ? 'live' : 'warn'} aria-hidden />
      Reading {said}
    </span>
  )
}
