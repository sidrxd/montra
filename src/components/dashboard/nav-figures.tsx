'use client'

import { useEffect, useSyncExternalStore } from 'react'

/*
  The sidebar's figures. The sidebar stays put between pages, so it cannot be
  handed new figures the way a page is: every page that reads the fleet reports
  what it read here, and the sidebar shows the newest report.
*/

export type Figures = Record<string, number | null>
interface Report { figures: Figures; at: number }

const NONE: Report = { figures: {}, at: 0 }
let latest = NONE
const listeners = new Set<() => void>()

const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
/** On the server and while hydrating nothing has been reported, so no figure is shown. */
export const useNavFigures = () => useSyncExternalStore(subscribe, () => latest, () => NONE).figures

/** Draws nothing. An older page shown again (Back) does not overwrite newer figures. */
export function ReportFigures({ figures, at }: Report) {
  useEffect(() => {
    if (at <= latest.at) return
    latest = { figures, at }
    listeners.forEach((f) => f())
  }, [figures, at])
  return null
}
