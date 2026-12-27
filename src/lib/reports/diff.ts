import type { ServerReport } from './types'

/** What changed since the report before. Pure. */
export function compare(today: ServerReport, before: ServerReport | undefined, day: string): ServerReport {
  if (!before) return { ...today, findings: today.findings.map((f) => ({ ...f, since: day })) }
  const had = new Map([...before.findings, ...before.unchecked].map((f) => [f.key, f]))
  const now = new Set(today.findings.map((f) => f.key))
  const gone = [...had.values()].filter((f) => !now.has(f.key) && f.level !== 'info')
  // A source that was not read, or no longer covers this server, cannot say that a problem is over.
  const read = (f: { source: keyof ServerReport['cells'] }) => { const c = today.cells[f.source]; return c.state !== 'none' && c.state !== 'failed' && !c.partial }
  return {
    ...today,
    before: before.status,
    findings: today.findings.map((f) => { const b = had.get(f.key); return { ...f, since: b?.since ?? (b ? undefined : day), change: b ? 'still' : 'new' } }),
    solved: gone.filter(read).map(({ source, what }) => ({ source, what })),
    unchecked: gone.filter((f) => !read(f)),
  }
}

/** Whole days between two `YYYY-MM-DD`, counting the first: seen today for the first time is day 1. */
export const dayNumber = (since: string, day: string) => Math.round((Date.parse(day) - Date.parse(since)) / 86_400_000) + 1
