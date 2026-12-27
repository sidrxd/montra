'use client'

import { useLinkStatus } from 'next/link'
import { cn } from '@/lib/utils'

/**
 * The lamp inside a menu link: lit on the page you are on, blinking on the one
 * you pressed while it is on its way. Must sit inside the Link it speaks for.
 */
export function LinkLamp({ active, className }: { active: boolean; className?: string }) {
  const { pending } = useLinkStatus()
  if (!active && !pending) return null
  return <span className={cn('led', className)} data-on="locate" data-blink={(pending && !active) || undefined} aria-hidden />
}
