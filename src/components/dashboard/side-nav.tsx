'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { useSelectedLayoutSegment } from 'next/navigation'
import { Activity, Boxes, Globe, Layers, Microscope, PlugZap, Radar, Server, ShieldAlert, Siren, TriangleAlert } from 'lucide-react'
import { LinkLamp } from './link-lamp'
import { useNavFigures } from './nav-figures'

const NAV = [
  { href: '/', label: 'Overview', icon: Activity },
  { href: '/hosts', label: 'Hosts', icon: Server },
  { href: '/alerts', label: 'Alerts', icon: Siren },
  { href: '/security', label: 'Security', icon: ShieldAlert },
  { href: '/uptime', label: 'Uptime', icon: Radar },
  { href: '/third-parties', label: 'Third parties', icon: PlugZap },
  { href: '/analysis', label: 'Analysis', icon: Microscope },
  { href: '/problems', label: 'Problems', icon: TriangleAlert },
  { href: '/urls', label: 'URLs', icon: Globe },
  { href: '/containers', label: 'Containers', icon: Boxes },
  { href: '/clusters', label: 'Clusters', icon: Layers },
]

/** Only hovering fades: the section you moved to lights at once. */
const LIT = 'bg-face-hi text-text'
const UNLIT = 'text-text-dim transition-colors duration-150 hover:bg-face hover:text-text'

/** The section the address is in. Read from the address, never passed by a page, so it cannot be wrong while a page loads. */
const useSection = () => `/${useSelectedLayoutSegment() ?? ''}`

/** The views, with how many items each holds. A section that cannot be measured shows no figure. */
export function SideNav() {
  return <SideList current={useSection()} />
}

/** `current` is null only while the address is not known yet: nothing is lit rather than the wrong thing. */
export function SideList({ current }: { current: string | null }) {
  const figures = useNavFigures()
  return NAV.map(({ href, label, icon: Icon }) => {
    const active = href === current
    const n = figures[href]
    return (
      <Link
        key={href}
        href={href}
        title={label}
        aria-current={active ? 'page' : undefined}
        aria-label={typeof n === 'number' ? `${label}, ${n}` : label}
        className={[
          'relative flex h-10 items-center justify-center gap-2.5 rounded-[3px] text-[14px] md:h-9 short:h-8 md:short:h-8 md:justify-start md:px-2.5',
          active ? LIT : UNLIT,
        ].join(' ')}
      >
        <Icon className="size-4 shrink-0 opacity-80" aria-hidden />
        <span className="hidden md:inline">{label}</span>
        <LinkLamp active={active} className="absolute right-1.5 top-1.5 md:static" />
        {typeof n === 'number' && (
          <span className="tnum ml-auto hidden text-[13px] text-text-faint md:inline" aria-hidden>{n}</span>
        )}
      </Link>
    )
  })
}

/** Tools sit with the room's controls at the foot of the sidebar, not among the views. */
export function FootLink(p: { href: string; label: string; icon: ReactNode }) {
  return <FootItem {...p} active={useSection() === p.href} />
}

export function FootItem({ href, label, icon, active = false }: { href: string; label: string; icon: ReactNode; active?: boolean }) {
  return (
    <Link
      href={href}
      title={label}
      aria-current={active ? 'page' : undefined}
      className={[
        'relative flex h-10 w-10 items-center justify-center gap-2.5 rounded-[3px] text-[14px] md:h-9 short:h-8 md:short:h-8 md:w-full md:justify-start md:px-2.5',
        active ? LIT : UNLIT,
      ].join(' ')}
    >
      {icon}
      <span className="hidden md:inline">{label}</span>
      <LinkLamp active={active} className="absolute right-1.5 top-1.5 md:static" />
    </Link>
  )
}

/** The same views as a strip, on a phone. */
export function StripNav() {
  return <StripList current={useSection()} />
}

export function StripList({ current }: { current: string | null }) {
  return NAV.map(({ href, label }) => <StripItem key={href} href={href} label={label} active={href === current} />)
}

export function StripLink({ href, label }: { href: string; label: string }) {
  return <StripItem href={href} label={label} active={useSection() === href} />
}

export function StripItem({ href, label, active = false }: { href: string; label: string; active?: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={[
        'flex h-9 shrink-0 items-center gap-2 rounded-[3px] px-3 text-[14px]',
        active ? 'bg-face-hi text-text' : 'text-text-dim',
      ].join(' ')}
    >
      <LinkLamp active={active} />
      {label}
    </Link>
  )
}
