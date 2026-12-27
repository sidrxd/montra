import 'server-only'
import { hostFacts, hostMetrics, logEvidence, firingNow, namesOf } from './collect'
import { readJournal } from './logs'
import { holmesTarget, holmesPreflight, reason } from './holmes'
import { trivyPath, runningImages, scanImage, summarise as summariseScan } from './trivy'
import { put, finish, newRunId } from './store'
import type { Operator } from './exec'
import type { AnalysisKind, AnalysisRun, Evidence } from './types'

/**
 * Orchestration: gather, then reason, then record.
 *
 * A run is started and left to finish in the background, because a Holmes
 * answer takes minutes and an HTTP request that waits for it would be killed by
 * every proxy between here and the browser. The page polls the run by id, the
 * way the terminal polls a session.
 *
 * Evidence is gathered CONCURRENTLY but reasoning is strictly after it, and the
 * run is written to the store at each stage change so a page watching it shows
 * real progress rather than a spinner.
 */

/** What each kind gathers. Kept here, as data, so the page can describe a run before starting it. */
export const PLAN: Record<AnalysisKind, { sources: string[]; logMinutes: number; reasons: boolean }> = {
  triage: { sources: ['Firing alerts', 'Metrics', 'Logs', 'Host facts'], logMinutes: 30, reasons: true },
  incident: { sources: ['Host facts', 'Logs', 'Metrics', 'Firing alerts'], logMinutes: 120, reasons: true },
  security: { sources: ['Vulnerability scan', 'Host facts'], logMinutes: 0, reasons: true },
  capacity: { sources: ['Metrics', 'Host facts'], logMinutes: 0, reasons: true },
}

export interface StartOptions {
  kind: AnalysisKind
  target: string
  login: string
  question: string
  owner: string
  /**
   * Whose Teleport sign-in gathers the evidence. Held only for the life of the
   * run: `start` copies named fields into the stored record, so the path to
   * someone's Teleport folder never reaches disk or the run history.
   */
  operator: Operator
  /** Security only: allow the Docker-socket-mounting containerised scanner. */
  allowTrivyContainer: boolean
  /** Skip the reasoning step and return evidence only. Cheap, and sometimes all you need. */
  evidenceOnly: boolean
}

export function start(o: StartOptions): AnalysisRun {
  const run: AnalysisRun = {
    id: newRunId(),
    kind: o.kind,
    target: o.target,
    question: o.question,
    owner: o.owner,
    startedAt: Date.now(),
    stage: 'queued',
    evidence: [],
  }
  put(run)
  void drive(run, o)
  return run
}

async function drive(run: AnalysisRun, o: StartOptions) {
  try {
    run.stage = 'collecting'
    put(run)

    run.evidence = o.kind === 'security' ? await securityEvidence(run, o) : await standardEvidence(run, o)
    put(run)

    if (o.evidenceOnly) {
      run.stage = 'done'
      run.finishedAt = Date.now()
      finish(run)
      return
    }

    // A run whose every source failed has nothing to reason about, and asking
    // anyway would spend money to be told "I cannot tell" — which is the right
    // answer, just an expensive way to hear it.
    if (run.evidence.length > 0 && run.evidence.every((e) => !e.ok)) {
      run.stage = 'done'
      run.error = 'Every source failed, so there was nothing to analyse. The gaps are listed above; fix one and run it again.'
      run.finishedAt = Date.now()
      finish(run)
      return
    }

    const t = holmesTarget()
    const ready = await holmesPreflight(o.operator, t)
    if ('blocker' in ready) {
      run.blocker = ready.blocker
      run.stage = 'done'
      run.finishedAt = Date.now()
      finish(run)
      return
    }

    run.stage = 'reasoning'
    put(run)
    const out = await reason(o.operator, t, ready.docker, o.kind, run.target, o.question, run.evidence)
    run.via = out.via
    run.answer = out.answer
    if (out.problem && !out.answer) run.error = out.problem
    run.stage = out.answer ? 'done' : 'failed'
    run.finishedAt = Date.now()
    finish(run)
  } catch (e) {
    run.error = e instanceof Error ? e.message : String(e)
    run.stage = 'failed'
    run.finishedAt = Date.now()
    finish(run)
  }
}

async function standardEvidence(run: AnalysisRun, o: StartOptions): Promise<Evidence[]> {
  const plan = PLAN[o.kind]
  const facts = hostFacts(o.operator, o.target, o.login)
  // First, because it also says what the host calls itself, and that is the name
  // the metrics, the alerts and the central logs know it by.
  const journal = await readJournal(o.operator, o.target, o.login, plan.logMinutes)
  const names = namesOf(o.target, journal.osName)
  const jobs: Array<Promise<Evidence>> = [hostMetrics(names), facts]
  if (plan.logMinutes) jobs.push(logEvidence(journal, names, plan.logMinutes))
  if (plan.sources.includes('Firing alerts')) jobs.push(firingNow(names))
  return Promise.all(jobs)
}

async function securityEvidence(run: AnalysisRun, o: StartOptions): Promise<Evidence[]> {
  const path = await trivyPath(o.operator, o.target, o.login, o.allowTrivyContainer)
  if (path.how === 'blocked') {
    run.blocker = path.blocker
    return [
      {
        id: 'trivy',
        label: 'Vulnerability scan',
        source: 'trivy',
        ok: false,
        detail: path.blocker.reason,
        ms: 0,
      },
      await hostFacts(o.operator, o.target, o.login),
    ]
  }

  const { images, problem } = await runningImages(o.operator, o.target, o.login, path.prefix)
  if (images.length === 0) {
    return [
      {
        id: 'trivy',
        label: 'Vulnerability scan',
        source: 'trivy',
        ok: false,
        detail: problem ?? 'This host runs no containers, so there are no images to scan.',
        ms: 0,
      },
      await hostFacts(o.operator, o.target, o.login),
    ]
  }

  // Serially, and capped. Trivy is CPU-hungry, and a parallel scan would contend with
  // whatever else the host does, a nightly backup for one.
  const started = Date.now()
  const reports = []
  for (const image of images.slice(0, 12)) {
    reports.push(await scanImage(o.operator, o.target, o.login, image, path.how, path.prefix))
  }
  const scan = summariseScan(reports)
  scan.ms = Date.now() - started
  if (images.length > 12) {
    scan.detail += `; only the first 12 of ${images.length} images were scanned`
  }
  return [scan, await hostFacts(o.operator, o.target, o.login)]
}
