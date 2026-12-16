'use client'

import { useEffect, useRef, type ReactNode } from 'react'

/**
 * The page header, pinned to the top of the viewport.
 *
 * It publishes its own height as --head-h so table headers can pin directly
 * beneath it, and so the page's scroll-padding keeps a focused row or an anchor
 * target from landing underneath it (WCAG 2.4.11, focus not obscured).
 */
export function StickyHead({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const root = document.documentElement
    const publish = () => root.style.setProperty('--head-h', `${el.offsetHeight}px`)
    publish()
    const ro = new ResizeObserver(publish)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  return (
    <header
      ref={ref}
      className="sticky top-0 z-30 border-b border-line-soft bg-side shadow-[0_6px_14px_-10px_var(--shade)]"
    >
      {children}
    </header>
  )
}
