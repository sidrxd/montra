import Link from 'next/link'
import { LinkLamp } from '@/components/dashboard/link-lamp'

const ITEMS = [
  { key: 'daily', href: '/analysis', title: 'Daily reports' },
  { key: 'run', href: '/analysis/run', title: 'Run an analysis' },
  { key: 'settings', href: '/analysis/settings', title: 'Settings' },
] as const

export function AnalysisNav({ current }: { current: (typeof ITEMS)[number]['key'] }) {
  return (
    <nav aria-label="Analysis" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
      {ITEMS.map((i) => <Link key={i.key} href={i.href} aria-current={i.key === current ? 'page' : undefined} className="switch shrink-0"><LinkLamp active={i.key === current} />{i.title}</Link>)}
    </nav>
  )
}
