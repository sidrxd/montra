import 'server-only'
import { randomUUID } from 'node:crypto'
import { readJson, writeJson, appendLine } from '../store'
import type { AnalysisRun, RunSummary } from './types'

/**
 * Where runs live.
 *
 * In memory while running, on disk once finished. A run is a few hundred
 * kilobytes of evidence and an answer, and keeping every one forever would turn
 * the data directory into a log nobody reads, so only a summary is persisted
 * plus the last HISTORY full runs. The full text of older runs is dropped
 * deliberately: it is reproducible by running the analysis again, and holding
 * log excerpts from the whole estate indefinitely is a liability, not a feature.
 */

const INDEX = 'analysis-index.json'
const RUNS = 'analysis-runs.json'
const HISTORY = 40

const live = new Map<string, AnalysisRun>()

export const newRunId = () => randomUUID()

export function put(run: AnalysisRun) {
  live.set(run.id, run)
}

export function get(id: string): AnalysisRun | undefined {
  if (live.has(id)) return live.get(id)
  return readJson<AnalysisRun[]>(RUNS, []).find((r) => r.id === id)
}

export function headline(run: AnalysisRun): string {
  if (run.blocker) return run.blocker.reason
  if (run.error) return run.error
  if (run.answer) {
    // The first real sentence. Answers open with a heading such as "Answer", which says nothing in a list.
    const line = run.answer.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('#'))
    return line?.replace(/\*\*|`/g, '').slice(0, 180) ?? 'Analysed.'
  }
  return run.stage === 'done' ? 'Evidence gathered; no answer was produced.' : 'Running.'
}

export function summarise(run: AnalysisRun): RunSummary {
  return {
    id: run.id,
    kind: run.kind,
    target: run.target,
    question: run.question,
    owner: run.owner,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    stage: run.stage,
    headline: headline(run),
  }
}

/** Called once a run reaches a terminal stage. */
export function finish(run: AnalysisRun) {
  live.set(run.id, run)

  const index = readJson<RunSummary[]>(INDEX, [])
  writeJson(INDEX, [summarise(run), ...index.filter((r) => r.id !== run.id)].slice(0, 400))

  const runs = readJson<AnalysisRun[]>(RUNS, [])
  writeJson(RUNS, [run, ...runs.filter((r) => r.id !== run.id)].slice(0, HISTORY))

  // One line per run, so there is an audit trail of who analysed what even
  // after the run itself ages out of the history above.
  appendLine(
    'analysis-audit.log',
    JSON.stringify({
      at: new Date(run.startedAt).toISOString(),
      id: run.id,
      who: run.owner,
      kind: run.kind,
      target: run.target,
      stage: run.stage,
      ms: (run.finishedAt ?? Date.now()) - run.startedAt,
      blocked: run.blocker?.reason,
      error: run.error,
    }),
  )

  // Keep memory bounded: finished runs are on disk now.
  if (live.size > HISTORY) {
    for (const [id, r] of live) {
      if (r.stage === 'done' || r.stage === 'failed') live.delete(id)
      if (live.size <= HISTORY) break
    }
  }
}

export function recent(limit = 30): RunSummary[] {
  const fromDisk = readJson<RunSummary[]>(INDEX, [])
  const running = [...live.values()].filter((r) => r.stage !== 'done' && r.stage !== 'failed').map(summarise)
  const seen = new Set(running.map((r) => r.id))
  return [...running, ...fromDisk.filter((r) => !seen.has(r.id))].slice(0, limit)
}

/** How many runs are in flight, so the API can refuse a pile-up. */
export const inFlight = () => [...live.values()].filter((r) => r.stage === 'collecting' || r.stage === 'reasoning' || r.stage === 'queued').length
