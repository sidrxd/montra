'use client'

import { useEffect, useSyncExternalStore } from 'react'
import { Moon, Sun, SunMoon } from 'lucide-react'
import { THEME_KEY } from '@/lib/theme-script'
import { cn } from '@/lib/utils'

type Pref = 'auto' | 'day' | 'night'

const ORDER: Pref[] = ['auto', 'day', 'night']
const LABEL: Record<Pref, string> = { auto: 'Auto', day: 'Day', night: 'Night' }
const ICON = { auto: SunMoon, day: Sun, night: Moon }
const EVENT = 'fleet:theme'
const LIGHT = '(prefers-color-scheme: light)'

function apply(pref: Pref) {
  const day = pref === 'day' || (pref === 'auto' && window.matchMedia(LIGHT).matches)
  const el = document.documentElement
  el.dataset.theme = day ? 'day' : 'night'
  el.dataset.themePref = pref
  el.classList.toggle('dark', !day)
}

function choose(pref: Pref) {
  try {
    if (pref === 'auto') localStorage.removeItem(THEME_KEY)
    else localStorage.setItem(THEME_KEY, pref)
  } catch {
    // Storage refused (private mode): the choice still holds for this page.
  }
  apply(pref)
  window.dispatchEvent(new Event(EVENT))
}

const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb)
  return () => window.removeEventListener(EVENT, cb)
}
const read = (): Pref => {
  const p = document.documentElement.dataset.themePref
  return p === 'day' || p === 'night' ? p : 'auto'
}

/**
 * Hall lights. Night is the dim room the dashboard was drawn in; Day turns the
 * lights on for a sunlit desk or a phone outdoors; Auto follows the device,
 * and keeps following it if the device switches while the page is open.
 *
 * `compact` is a single key that steps through the three, for the icon rail
 * and the phone strip where three labelled keys will not fit.
 */
export function ThemeSwitch({ compact }: { compact?: boolean }) {
  const pref = useSyncExternalStore(subscribe, read, () => 'auto' as Pref)

  useEffect(() => {
    if (pref !== 'auto') return
    const mq = window.matchMedia(LIGHT)
    const follow = () => apply('auto')
    mq.addEventListener('change', follow)
    return () => mq.removeEventListener('change', follow)
  }, [pref])

  if (compact) {
    const next = ORDER[(ORDER.indexOf(pref) + 1) % ORDER.length]
    const Icon = ICON[pref]
    return (
      <button
        type="button"
        onClick={() => choose(next)}
        className="grid size-10 place-items-center rounded-[3px] text-text-dim hover:bg-face hover:text-text"
        aria-label={`Lights: ${LABEL[pref]}. Switch to ${LABEL[next]}`}
        title={`Lights: ${LABEL[pref]} (switch to ${LABEL[next]})`}
      >
        <Icon className="size-[18px]" aria-hidden />
      </button>
    )
  }

  return (
    <div role="group" aria-label="Lights" className="field flex h-auto gap-px p-[3px]">
      {ORDER.map((p) => {
        const Icon = ICON[p]
        return (
          <button
            key={p}
            type="button"
            aria-pressed={pref === p}
            onClick={() => choose(p)}
            className={cn('switch h-7 flex-1 justify-center gap-1.5 px-1.5 text-[13px]', pref !== p && 'border-transparent')}
          >
            <Icon className="size-3.5 shrink-0" aria-hidden />
            {LABEL[p]}
          </button>
        )
      })}
    </div>
  )
}
