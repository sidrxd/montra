'use client'

import { useCallback, useState } from 'react'
import { useSearchParams } from 'next/navigation'

/**
 * Filters, sort and page live in the address bar, so a filtered view can be
 * pasted into an incident channel and reloads to the same rows.
 *
 * The URL is written with history.replaceState, which Next folds into its
 * router without a server round trip: typing in a search box must not re-run
 * `tsh ls` on every keystroke. Replace, not push, so Back leaves the page
 * instead of stepping through every letter typed.
 *
 * Values are read from the URL once, on mount, and held locally after that.
 * Syncing back from the URL on every change would race the typing.
 */
export function writeParams(patch: Record<string, string | null>) {
  const sp = new URLSearchParams(window.location.search)
  for (const [k, v] of Object.entries(patch)) {
    if (v == null || v === '') sp.delete(k)
    else sp.set(k, v)
  }
  const qs = sp.toString()
  window.history.replaceState(null, '', qs ? `?${qs}` : window.location.pathname)
}

/** `defaults` must be a module-level constant: its identity keys the setter. */
export function useUrlState<T extends Record<string, string>>(defaults: T) {
  const sp = useSearchParams()
  const [state, setState] = useState<T>(() => {
    const out: Record<string, string> = { ...defaults }
    for (const k of Object.keys(defaults)) {
      const v = sp.get(k)
      if (v != null) out[k] = v
    }
    return out as T
  })

  const set = useCallback((patch: Partial<T>) => {
    setState((s) => ({ ...s, ...patch }))
    const w: Record<string, string | null> = {}
    for (const [k, v] of Object.entries(patch)) w[k] = v === defaults[k] ? null : (v as string)
    writeParams(w)
  }, [defaults])

  return [state, set] as const
}
