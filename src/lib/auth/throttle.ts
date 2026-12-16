import 'server-only'
import { headers } from 'next/headers'

/**
 * Slows down password and setup-code guessing: five failures for the same
 * account, or from the same address, within 15 minutes locks that key for the
 * rest of the window. In memory, so a restart clears it; that is acceptable for
 * a single small server and needs no store.
 */

const WINDOW_MS = 15 * 60 * 1000
const LIMIT = 5
const failures = new Map<string, number[]>()

function recent(key: string, now: number): number[] {
  const list = (failures.get(key) ?? []).filter((t) => now - t < WINDOW_MS)
  if (list.length) failures.set(key, list)
  else failures.delete(key)
  return list
}

export async function clientAddress(): Promise<string> {
  const h = await headers()
  return h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || 'direct'
}

/** Minutes until these keys may try again, or 0. */
export function lockedFor(keys: string[]): number {
  const now = Date.now()
  let until = 0
  for (const k of keys) {
    const list = recent(k, now)
    if (list.length >= LIMIT) until = Math.max(until, list[0] + WINDOW_MS)
  }
  return until ? Math.max(1, Math.ceil((until - now) / 60000)) : 0
}

export function recordFailure(keys: string[]) {
  const now = Date.now()
  for (const k of keys) failures.set(k, [...recent(k, now), now])
}

export function clearFailures(keys: string[]) {
  for (const k of keys) failures.delete(k)
}
