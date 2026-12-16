import Link from 'next/link'
import { Suspense, type ReactNode } from 'react'
import { Activity, Boxes, Globe, LogOut, Radar, Server, Settings as SettingsIcon, Siren, Layers, SquareTerminal, TriangleAlert, type LucideIcon } from 'lucide-react'
import { getCurrentUser } from '@/lib/auth/dal'
import { SignOutButton } from '@/components/auth/sign-out'
import { ThemeSwitch } from './theme-switch'
import { FindButton, HostFinder } from './host-finder'

const NAV = [
  { href: '/', label: 'Overview', icon: Activity },
  { href: '/hosts', label: 'Hosts', icon: Server },
  { href: '/alerts', label: 'Alerts', icon: Siren },
  { href: '/uptime', label: 'Uptime', icon: Radar },
  { href: '/problems', label: 'Problems', icon: TriangleAlert },
  { href: '/urls', label: 'URLs', icon: Globe },
  { href: '/containers', label: 'Containers', icon: Boxes },
  { href: '/clusters', label: 'Clusters', icon: Layers },
]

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
 * The sidebar.
 *
 * It stays because an operator moves between these views constantly. Each
 * section shows how many items it holds, so the size of the estate reads from
 * the nav alone; a section that cannot be measured shows no figure rather
 * than a zero.
 *
 * The current page is marked the way a technician finds a server in a dark
 * row: its blue locate LED is on.
 */
export function Shell({
  children, current = '/', counts = {}, status,
}: {
  children: ReactNode
  current?: string
  counts?: Partial<Record<string, number | null>>
  status?: ReactNode
}) {
  return (
    <div className="flex min-h-screen">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-face-hi focus:px-3 focus:py-2 focus:text-[13px] focus:text-text"
      >
        Skip to content
      </a>

      {/* A full sidebar from md; between sm and md, a laptop window split beside
          a terminal, it narrows to an icon rail rather than disappearing. */}
      <aside className="sticky top-0 hidden h-screen w-14 shrink-0 flex-col border-r border-line-soft bg-side sm:flex md:w-[208px]">
        <Link href="/" aria-label="MONTRA overview" className="flex h-16 items-center justify-center gap-2.5 md:justify-start md:px-5">
          <Mark />
          <span className="font-plate hidden text-[19px] font-semibold tracking-[0.06em] text-text md:inline">MONTRA</span>
        </Link>

        <div className="px-2 pb-3 md:px-3">
          <FindButton variant="side" />
        </div>

        <nav className="flex flex-col gap-px px-2 pt-1 md:px-3" aria-label="Sections">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = href === current
            const n = counts[href]
            return (
              <Link
                key={href}
                href={href}
                title={label}
                aria-current={active ? 'page' : undefined}
                aria-label={typeof n === 'number' ? `${label}, ${n}` : label}
                className={[
                  'relative flex h-10 items-center justify-center gap-2.5 rounded-[3px] text-[14px] transition-colors duration-150 md:h-9 md:justify-start md:px-2.5',
                  active ? 'bg-face-hi text-text' : 'text-text-dim hover:bg-face hover:text-text',
                ].join(' ')}
              >
                <Icon className="size-4 shrink-0 opacity-80" aria-hidden />
                <span className="hidden md:inline">{label}</span>
                {active && <span className="led absolute right-1.5 top-1.5 md:static" data-on="locate" aria-hidden />}
                {typeof n === 'number' && (
                  <span className="tnum ml-auto hidden text-[13px] text-text-faint md:inline" aria-hidden>{n}</span>
                )}
              </Link>
            )
          })}
        </nav>

        <div className="mt-auto flex flex-col items-center gap-1 border-t border-line-soft py-3 md:hidden">
          <Suspense fallback={null}><TerminalLink current={current} /></Suspense>
          <SettingsLink current={current} />
          <ThemeSwitch compact />
        </div>
        <div className="mt-auto hidden border-t border-line-soft px-3 pb-5 pt-3 md:block">
          <Suspense fallback={null}><TerminalLink current={current} /></Suspense>
          <SettingsLink current={current} />
          <div className="mt-3 px-1">
            <ThemeSwitch />
            <div className="mt-3 text-[12px] leading-relaxed text-text-faint">{status}</div>
          </div>
          {/* Its own boundary: the loading skeleton draws this sidebar too, and is prerendered. */}
          <Suspense fallback={null}><SignedIn /></Suspense>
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
            {NAV.map(({ href, label }) => <StripLink key={href} href={href} label={label} active={href === current} />)}
            <Suspense fallback={null}><TerminalStripLink current={current} /></Suspense>
            <StripLink href="/settings" label="Settings" active={current === '/settings'} />
          </nav>
        </div>
        <main id="content" tabIndex={-1} className="flex min-w-0 flex-1 flex-col outline-none">{children}</main>
      </div>
      <HostFinder />
    </div>
  )
}

/** Tools sit with the room's controls at the foot of the sidebar, not among the views. */
function FootLink({ href, label, icon: Icon, active }: { href: string; label: string; icon: LucideIcon; active: boolean }) {
  return (
    <Link
      href={href}
      title={label}
      aria-current={active ? 'page' : undefined}
      className={[
        'relative flex h-10 w-10 items-center justify-center gap-2.5 rounded-[3px] text-[14px] transition-colors duration-150 md:h-9 md:w-full md:justify-start md:px-2.5',
        active ? 'bg-face-hi text-text' : 'text-text-dim hover:bg-face hover:text-text',
      ].join(' ')}
    >
      <Icon className="size-4 shrink-0 opacity-80" aria-hidden />
      <span className="hidden md:inline">{label}</span>
      {active && <span className="led absolute right-1.5 top-1.5 md:static" data-on="locate" aria-hidden />}
    </Link>
  )
}

function SettingsLink({ current }: { current: string }) {
  return <FootLink href="/settings" label="Settings" icon={SettingsIcon} active={current === '/settings'} />
}

/** Admins only: the terminal reaches servers, so it is not shown to viewers at all. */
async function TerminalLink({ current }: { current: string }) {
  const me = await getCurrentUser()
  if (me?.role !== 'admin') return null
  return <FootLink href="/terminal" label="Terminal" icon={SquareTerminal} active={current === '/terminal'} />
}

function StripLink({ href, label, active }: { href: string; label: string; active: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={[
        'flex h-9 shrink-0 items-center gap-2 rounded-[3px] px-3 text-[14px]',
        active ? 'bg-face-hi text-text' : 'text-text-dim',
      ].join(' ')}
    >
      {active && <span className="led" data-on="locate" aria-hidden />}
      {label}
    </Link>
  )
}

async function TerminalStripLink({ current }: { current: string }) {
  const me = await getCurrentUser()
  if (me?.role !== 'admin') return null
  return <StripLink href="/terminal" label="Terminal" active={current === '/terminal'} />
}

/** Who is at the console, and the way out. Reads the session, so it streams with the page. */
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

export { TopBar, PageFrame } from './frame'

/** Which sources are feeding the page, at the foot of the sidebar. The time
 *  they were read sits by the Refresh control instead, next to the act that changes it. */
export function SourceStatus({ metrics, kuma = false }: { metrics: boolean; kuma?: boolean }) {
  const read = ['Teleport', metrics && 'Grafana', kuma && 'Uptime Kuma'].filter(Boolean) as string[]
  const said = read.length === 1 ? `${read[0]} only` : `${read.slice(0, -1).join(', ')} and ${read.at(-1)}`
  return (
    <span className="flex items-center gap-2 text-text-dim">
      <span className="led" data-on={metrics ? 'live' : 'warn'} aria-hidden />
      Reading {said}
    </span>
  )
}
