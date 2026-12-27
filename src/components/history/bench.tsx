'use client'

import { createContext, useContext } from 'react'
import type { Window } from '@/lib/history/model'

/**
 * What every instrument on the bench shares: the window they all show, the moment the operator
 * is pointing at (so a spike on one display can be read on all of them at once), and zooming.
 */
export interface Bench {
  w: Window
  n: number
  /** Index of the point being pointed at, on any chart; null when nothing is. */
  hover: number | null
  setHover: (i: number | null) => void
  /** Zoom every chart to a stretch, in unix seconds. */
  zoom: (fromSec: number, toSec: number) => void
}

export const BenchContext = createContext<Bench | null>(null)

export function useBench(): Bench {
  const b = useContext(BenchContext)
  if (!b) throw new Error('Charts must sit inside the history bench.')
  return b
}

/** Seconds at a grid index. */
export const timeAt = (w: Window, i: number) => w.start + i * w.step
