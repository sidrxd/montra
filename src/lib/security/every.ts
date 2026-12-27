import 'server-only'

const g = globalThis as unknown as { __montraJobs?: Map<string, { busy: boolean }> }
const jobs = (g.__montraJobs ??= new Map())

/** Runs a job in the background again and again: never twice at once, and once per server even when code reloads. */
export function every(name: string, ms: number, firstMs: number, job: () => Promise<void>) {
  if (jobs.has(name)) return
  const j = { busy: false }
  jobs.set(name, j)
  const tick = async () => {
    if (j.busy) return
    j.busy = true
    try { await job() } catch (e) { console.error(`MONTRA ${name}:`, e instanceof Error ? e.message : e) } finally { j.busy = false }
  }
  setTimeout(() => void tick(), firstMs).unref?.()
  setInterval(() => void tick(), ms).unref?.()
}
