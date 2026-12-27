/**
 * What an analysis is, as data. No I/O, so the shapes can be read on their own.
 *
 * An analysis is: gather evidence, then reason over it. The two are kept apart
 * deliberately — evidence collection is cheap, repeatable and auditable, while
 * reasoning costs money and is not reproducible. When the reasoning step fails
 * or is unavailable, the evidence is still worth showing, so every run carries
 * its evidence whether or not an answer was ever produced.
 */

export type AnalysisKind = 'triage' | 'incident' | 'security' | 'capacity'

export const KIND_WORDS: Record<AnalysisKind, { label: string; blurb: string }> = {
  triage: {
    label: 'Alert triage',
    blurb: 'Why is this alert firing, is it real, and what changed just before it.',
  },
  incident: {
    label: 'Incident analysis',
    blurb: 'Something is wrong on this host. Gather logs, units, metrics and recent changes, then reason over all of it.',
  },
  security: {
    label: 'Security scan',
    blurb: 'Known vulnerabilities in the container images and packages on this host, scanned with Trivy, then summarised by severity and reachability.',
  },
  capacity: {
    label: 'Capacity review',
    blurb: 'Disk, memory and CPU headroom on this host, with the trend rather than the instant.',
  },
}

/** How far a run has got. A run that never reaches `reasoning` still has evidence. */
export type Stage = 'queued' | 'collecting' | 'reasoning' | 'done' | 'failed'

/** Why a run could not proceed, with the exact thing an admin would change. */
export interface Blocker {
  /** One line the operator reads. */
  reason: string
  /** The precise change that would unblock it, for an admin to run themselves. */
  remedy: string
  /**
   * Whether `remedy` is commands to run or an explanation to read. A blocker
   * that cannot name a command — "we could not reach the host at all" — must
   * not be presented under "an admin would run", which invites someone to
   * paste prose into a shell.
   */
  remedyKind?: 'commands' | 'note'
  /** Where that change lands, so nobody applies it to the wrong box. */
  where: string
}

/**
 * One piece of gathered evidence. `text` is the raw material handed to the
 * reasoner; `detail` is the one line a human reads in the UI.
 */
export interface Evidence {
  id: string
  label: string
  /** Which system it came from, so a gap is attributable. */
  source: 'metrics' | 'logs' | 'host' | 'grafana' | 'trivy' | 'holmes'
  ok: boolean
  detail: string
  text?: string
  /** Milliseconds this piece took, so a slow source is visible. */
  ms: number
}

export interface AnalysisRun {
  id: string
  kind: AnalysisKind
  /** Hostname as Teleport knows it, or an alert name for triage. */
  target: string
  /** What the operator typed, if anything. */
  question: string
  owner: string
  startedAt: number
  finishedAt?: number
  stage: Stage
  evidence: Evidence[]
  /** The reasoner's answer, in markdown-ish plain text. */
  answer?: string
  /** Set when the run could not run at all. Not an error: a missing prerequisite. */
  blocker?: Blocker
  /** Set when something genuinely broke. */
  error?: string
  /** Model and gateway actually used, recorded because both are configurable. */
  via?: string
}

/** The trimmed form kept on disk, so history does not grow without bound. */
export interface RunSummary {
  id: string
  kind: AnalysisKind
  target: string
  question: string
  owner: string
  startedAt: number
  finishedAt?: number
  stage: Stage
  headline: string
}
