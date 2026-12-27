import 'server-only'
import { runCheck } from './run'
import { listChecks, patchMeta, readState, writeState } from './store'
import { nextRun, spreadMs } from './schedule'
import { maybeSummary, tellChanges } from './notify'
import type { Run } from './store'

/**
 * The checks scheduler, inside MONTRA's server process (started from instrumentation.ts).
 * Every 30 s: queue each enabled check whose next run has come, move its next run on
 * BEFORE it runs (so a restart or a slow run never runs it twice), run at most four at
 * once, then tell people about confirmed changes and send the daily summary when due.
 * A check that came due while MONTRA was down runs once, not once per missed slot.
 */

const TICK_MS = 30_000
const MAX_PARALLEL = 4

const g = globalThis as unknown as { __montraChecks?: { started: boolean; running: Set<string>; queue: Array<{ id: string; how: Run }> } }
const S = (g.__montraChecks ??= { started: false, running: new Set(), queue: [] })

export function startChecksScheduler() {
  if (S.started || process.env.MONTRA_CHECKS_SCHEDULER === 'off') return
  S.started = true
  setTimeout(() => void tick(), 15_000).unref?.()
  setInterval(() => void tick(), TICK_MS).unref?.()
}

export const schedulerStatus = () => ({ started: S.started, running: [...S.running], queued: S.queue.map((q) => q.id), off: process.env.MONTRA_CHECKS_SCHEDULER === 'off' })

export const isRunning = (id: string) => S.running.has(id) || S.queue.some((q) => q.id === id)

async function tick() {
  const now = Date.now()
  try {
    const defs = listChecks()
    const st = readState()
    let changed = false
    for (const d of defs) {
      const s = (st.checks[d.id] ??= {})
      if (!d.enabled) { if (s.nextRunAt) { s.nextRunAt = undefined; changed = true } continue }
      if (!s.nextRunAt) { s.nextRunAt = nextRun(d.schedule, now, spreadMs(d.id)); changed = true; continue }
      if (s.nextRunAt <= now && !isRunning(d.id)) {
        s.nextRunAt = nextRun(d.schedule, now, spreadMs(d.id))
        S.queue.push({ id: d.id, how: 'schedule' })
        changed = true
      } else if (s.confirmAt && s.confirmAt <= now && !isRunning(d.id)) {
        s.confirmAt = undefined
        S.queue.push({ id: d.id, how: 'confirm' })
        changed = true
      }
    }
    st.meta.lastTick = now
    writeState(st)
    void changed
    pump()
    await tellChanges(now)
    await maybeSummary(now)
  } catch (e) {
    console.error('MONTRA checks scheduler:', e instanceof Error ? e.message : e)
    patchMeta((m) => ({ ...m, lastTick: now }))
  }
}

function pump() {
  while (S.running.size < MAX_PARALLEL && S.queue.length) {
    const job = S.queue.shift()!
    if (S.running.has(job.id)) continue
    S.running.add(job.id)
    runCheck(job.id, job.how)
      .catch((e) => console.error(`MONTRA check ${job.id}:`, e instanceof Error ? e.message : e))
      .finally(() => {
        S.running.delete(job.id)
        pump()
        // A run that ended between ticks may have a change to tell; do not wait for the next tick.
        void tellChanges().catch(() => {})
      })
  }
}

/** Run one check now, for a person waiting on the result. Null when it is already running. */
export async function runNow(id: string) {
  if (isRunning(id)) return null
  S.running.add(id)
  try {
    return await runCheck(id, 'now')
  } finally {
    S.running.delete(id)
    pump()
  }
}
