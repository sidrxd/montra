import Link from 'next/link'
import { LinkLamp } from '@/components/dashboard/link-lamp'

const ITEMS = [
  { key: 'coverage', href: '/security', title: 'Servers' },
  { key: 'exposure', href: '/security/exposure', title: 'Open ports' },
  { key: 'websites', href: '/security/websites', title: 'Websites' },
  { key: 'weaknesses', href: '/security/weaknesses', title: 'Weaknesses' },
  { key: 'firewalls', href: '/security/firewalls', title: 'Cloud firewalls' },
  { key: 'warnings', href: '/security/warnings', title: 'Warnings' },
  { key: 'incidents', href: '/security/incidents', title: 'Incidents' },
] as const
export type SecurityKey = (typeof ITEMS)[number]['key']

export function SecurityNav({ current }: { current: SecurityKey }) {
  return (
    <nav aria-label="Security" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
      {ITEMS.map((i) => (
        <Link key={i.key} href={i.href} aria-current={i.key === current ? 'page' : undefined} className="switch shrink-0">
          <LinkLamp active={i.key === current} />{i.title}
        </Link>
      ))}
    </nav>
  )
}
