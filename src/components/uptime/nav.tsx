import Link from 'next/link'
import { LinkLamp } from '@/components/dashboard/link-lamp'
import { ExternalLink } from 'lucide-react'

/** The section menu on every Uptime page, and the way to Uptime Kuma itself. */
export function UptimeNav({ current, openUrl }: { current: 'list' | 'add'; openUrl: string | null }) {
  const items = [
    { key: 'list', href: '/uptime', title: 'Monitors' },
    { key: 'add', href: '/uptime/add', title: 'Add monitors' },
  ] as const
  return (
    <nav aria-label="Uptime" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
      {items.map((i) => (
        <Link key={i.key} href={i.href} aria-current={i.key === current ? 'page' : undefined} className="switch shrink-0">
          <LinkLamp active={i.key === current} />{i.title}
        </Link>
      ))}
      {openUrl && (
        <a href={openUrl} target="_blank" rel="noreferrer" className="switch shrink-0">
          Open Uptime Kuma <ExternalLink className="size-3.5 opacity-70" aria-hidden /><span className="sr-only">(new tab)</span>
        </a>
      )}
    </nav>
  )
}
