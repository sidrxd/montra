'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { RotateCw } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Manual refresh, with optional polling, and the time the sources were read.
 *
 * Polling is off by default and the switch says so. An operator reading a
 * figure needs it to hold still while they read it; a page that silently
 * reorders itself mid-sentence is worse than a stale one, and a stale one that
 * admits its age is honest. The time beside the button is that age.
 */
export function Refresh({ at, intervalMs = 30_000 }: { at?: string; intervalMs?: number }) {
  const router = useRouter()
  const [auto, setAuto] = useState(false)
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    if (!auto) return
    const t = setInterval(() => startTransition(() => router.refresh()), intervalMs)
    return () => clearInterval(t)
  }, [auto, intervalMs, router])

  return (
    <div className="flex items-center gap-1">
      {at && (
        <span className="mr-1.5 hidden text-[13px] text-text-faint lg:inline">
          Read at{' '}
          <time dateTime={at} suppressHydrationWarning className="tnum text-text-dim">
            {new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
          </time>
        </span>
      )}
      <button
        type="button"
        onClick={() => startTransition(() => router.refresh())}
        className="switch"
        aria-label={pending ? 'Reading the sources' : 'Refresh now'}
        aria-busy={pending}
      >
        <RotateCw className={cn('size-4', pending && 'animate-spin')} aria-hidden />
        <span className="hidden sm:inline">{pending ? 'Reading' : 'Refresh'}</span>
      </button>
      <button
        type="button"
        onClick={() => setAuto((v) => !v)}
        aria-pressed={auto}
        className="switch"
        title={`Read the sources again every ${Math.round(intervalMs / 1000)} seconds`}
      >
        <span className="led" data-on={auto ? 'live' : undefined} aria-hidden />
        Auto<span className="hidden text-text-faint sm:inline">{Math.round(intervalMs / 1000)}s</span>
      </button>
    </div>
  )
}
