'use client'

import { useEffect, useState } from 'react'
import { Activity, AlertTriangle, Check, CheckCircle2, Copy, ChevronRight, CircleSlash, Clock, Gauge, Loader2, Play, ShieldAlert, Siren, XCircle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { PageFrame } from '@/components/dashboard/frame'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { HostSelect } from './host-select'
import { dmhm } from '@/components/history/format'
import { Badge } from '@/components/ui/badge'
import { KIND_WORDS, type AnalysisKind, type AnalysisRun, type Evidence, type RunSummary, type Stage } from '@/lib/analysis/types'

const KIND_ICON: Record<AnalysisKind, typeof Activity> = {
  triage: Siren,
  incident: Activity,
  security: ShieldAlert,
  capacity: Gauge,
}

const STAGES: Array<{ id: Stage; label: string }> = [
  { id: 'queued', label: 'Queued' },
  { id: 'collecting', label: 'Gathering evidence' },
  { id: 'reasoning', label: 'Reasoning' },
  { id: 'done', label: 'Done' },
]

const ago = (ms: number) => {
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`
}

/**
 * Running an analysis, and reading one.
 *
 * The shape of this page follows the shape of the work: you choose what to
 * analyse, it gathers evidence, then it reasons. Those three are shown as three
 * things rather than one spinner, because the gathering is the part that fails
 * in interesting ways and the part an operator can act on without the model
 * having said anything at all.
 *
 * A source that could not be read is shown as prominently as one that could.
 * That is the whole point: monitoring is full of checks that
 * cannot tell their own failure from the condition they test, and a dashboard
 * that renders a missing source as blank space makes exactly that mistake.
 */
/** Whether this admin's own Teleport sign-in is live, and for how long. */
export interface TeleportSignIn {
  signedIn: boolean
  user?: string
  minutesLeft?: number
}

export function AnalysisView({
  hosts, initialRuns, initialHost, canRun, teleport, title, sub, right, banner,
}: {
  hosts: Array<{ hostname: string; product?: string | null }>
  initialRuns: RunSummary[]
  /** From a daily report's "Analyse further". */
  initialHost?: string
  canRun: boolean
  teleport: TeleportSignIn
  title: string
  sub: React.ReactNode
  right: React.ReactNode
  banner: React.ReactNode
}) {
  const [kind, setKind] = useState<AnalysisKind>('incident')
  const [host, setHost] = useState(initialHost ?? '')
  const [login, setLogin] = useState('ops')
  const [question, setQuestion] = useState('')
  const [evidenceOnly, setEvidenceOnly] = useState(false)
  const [allowTrivyContainer, setAllowTrivyContainer] = useState(false)
  const [starting, setStarting] = useState(false)
  const [problem, setProblem] = useState('')
  const [runId, setRunId] = useState<string | null>(null)
  const [run, setRun] = useState<AnalysisRun | null>(null)
  const [runs, setRuns] = useState<RunSummary[]>(initialRuns)

  const busy = run != null && run.stage !== 'done' && run.stage !== 'failed'

  /**
   * Follow one run until it stops. Keyed on the id, so opening another run
   * cancels this one rather than leaving two pollers writing to the same state.
   */
  useEffect(() => {
    if (!runId) return
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined

    const tick = async () => {
      try {
        const res = await fetch(`/api/analysis/${runId}`, { cache: 'no-store' })
        const data = (await res.json()) as { run?: AnalysisRun; error?: string }
        if (!alive) return
        if (data.error) { setProblem(data.error); return }
        if (!data.run) return
        setRun(data.run)
        if (data.run.stage === 'done' || data.run.stage === 'failed') {
          const list = await fetch('/api/analysis', { cache: 'no-store' }).then((r) => r.json()).catch(() => null)
          if (alive && list?.runs) setRuns(list.runs as RunSummary[])
          return
        }
        timer = setTimeout(() => void tick(), 2000)
      } catch {
        if (alive) setProblem('The run could not be read. It may still be going; reopen it from the list below.')
      }
    }
    void tick()

    return () => { alive = false; if (timer) clearTimeout(timer) }
  }, [runId])

  async function begin() {
    setProblem('')
    setStarting(true)
    try {
      const res = await fetch('/api/analysis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, target: host.trim(), login, question, evidenceOnly, allowTrivyContainer }),
      })
      const data = (await res.json()) as { id?: string; error?: string }
      if (!res.ok || !data.id) {
        setProblem(data.error ?? `The run was refused (${res.status}).`)
        return
      }
      setRun(null)
      setRunId(data.id)
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'The run could not be started.')
    } finally {
      setStarting(false)
    }
  }

  return (
    <PageFrame title={title} sub={sub} right={right}>
      {banner}

      {/* ---------- what to analyse ---------- */}
      <section className="space-y-4">
        <h2 className="text-[13px] font-medium uppercase tracking-wide text-text-dim">What to analyse</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {(Object.keys(KIND_WORDS) as AnalysisKind[]).map((k) => {
            const Icon = KIND_ICON[k]
            const on = kind === k
            return (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                aria-pressed={on}
                className={cn(
                  'rounded-lg border p-4 text-left transition-colors',
                  on ? 'border-accent bg-accent/5 ring-1 ring-accent/30' : 'border-line-soft hover:border-line hover:bg-face-hi/40',
                )}
              >
                <div className="flex items-center gap-2">
                  <Icon className={cn('size-4 shrink-0', on ? 'text-accent' : 'text-text-dim')} aria-hidden />
                  <span className="text-[14px] font-medium">{KIND_WORDS[k].label}</span>
                </div>
                <p className="mt-2 text-[12.5px] leading-relaxed text-text-dim">{KIND_WORDS[k].blurb}</p>
              </button>
            )
          })}
        </div>
      </section>

      {/* ---------- the target ---------- */}
      <section className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-3">
          <label className="block text-[13px] font-medium" htmlFor="an-host">Host</label>
          {hosts.length > 0 ? (
            <HostSelect
              id="an-host"
              value={host}
              onChange={setHost}
              hosts={hosts}
              describedBy="an-host-help"
              disabled={!canRun || busy}
            />
          ) : (
            /* Teleport did not answer, so there is no list to choose from.
               Falling back to a plain field beats blocking an operator who
               knows the name. */
            <Input
              id="an-host"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder="grafana-1"
              autoComplete="off"
              aria-describedby="an-host-help"
              disabled={!canRun || busy}
            />
          )}
          <p id="an-host-help" className="text-[12px] text-text-dim">
            The server to look at. Its journal, processes and disks are read there as you; metrics and alerts come from Grafana.
          </p>
        </div>

        <div className="space-y-3">
          <label className="block text-[13px] font-medium" htmlFor="an-login">Login</label>
          <Input id="an-login" value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="off" />
          <p className="text-[12px] text-text-dim">The account used on that server. Reading its journal uses sudo, only where sudo asks for no password.</p>
        </div>
      </section>

      {/* ---------- the question ---------- */}
      <section className="space-y-3">
        <label className="block text-[13px] font-medium" htmlFor="an-q">Question <span className="font-normal text-text-dim">— optional</span></label>
        <textarea
          id="an-q"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          rows={3}
          maxLength={2000}
          placeholder="Why did gunicorn restart at 14:02, and is it still happening?"
          className="w-full rounded-md border border-line-soft bg-face px-3 py-2 text-[14px] outline-none placeholder:text-text-dim/60 focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/20"
        />
        <div className="flex flex-wrap items-center gap-4 text-[12.5px]">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={evidenceOnly} onChange={(e) => setEvidenceOnly(e.target.checked)} className="size-3.5 accent-[var(--accent)]" />
            <span>Evidence only — gather, do not reason. Free, and often enough.</span>
          </label>
          {kind === 'security' && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={allowTrivyContainer} onChange={(e) => setAllowTrivyContainer(e.target.checked)} className="size-3.5 accent-[var(--accent)]" />
              <span>Allow the containerised scanner <span className="text-text-dim">(mounts the Docker socket — effectively root)</span></span>
            </label>
          )}
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={begin} disabled={!canRun || starting || busy || !host.trim()}>
          {starting || busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Play className="size-4" aria-hidden />}
          {busy ? 'Running' : 'Analyse'}
        </Button>
        {!canRun && <span className="text-[12.5px] text-text-dim">Only an admin can start an analysis: it runs commands on fleet hosts.</span>}
        {canRun && teleport.signedIn && (
          <span className="text-[12.5px] text-text-dim">
            Running as <span className="font-mono text-text">{teleport.user}</span> in Teleport
            {typeof teleport.minutesLeft === 'number' && <> — {hoursLeft(teleport.minutesLeft)} left</>}.
          </span>
        )}
        {problem && <span className="text-[12.5px] text-alarm">{problem}</span>}
      </div>

      {canRun && !teleport.signedIn && (
        /*
          Said before the button is pressed, not after everything fails.
          An analysis runs on fleet hosts as the operator, because MONTRA's own
          Teleport identity carries no logins and can reach nothing. The button
          stays enabled: this state is read when the page renders, and someone
          who signed in since would be stuck looking at a stale refusal.
        */
        <div className="flex gap-3 rounded-md border border-warn/40 bg-warn/5 p-3">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
          <p className="text-[12.5px] leading-relaxed text-text-dim">
            You are not signed in to Teleport, so there is nothing to gather evidence with. An analysis reaches hosts as{' '}
            <span className="text-text">you</span>, never as MONTRA — MONTRA&rsquo;s own identity can list the fleet and
            reach none of it. Open the <a href="/terminal" className="text-live underline underline-offset-2">Terminal</a>{' '}
            and run <code className="font-mono text-text">tsh login --user=&lt;you&gt;</code>; it lasts up to 12 hours.
          </p>
        </div>
      )}

      {run && <RunPanel run={run} />}

      {canRun ? (
        <History runs={runs} onOpen={(id) => { setRun(null); setProblem(''); setRunId(id) }} />
      ) : (
        <p className="text-[13px] text-text-dim">Past analyses are shown to admins only: they hold log lines and process lists from fleet hosts.</p>
      )}
    </PageFrame>
  )
}

function RunPanel({ run }: { run: AnalysisRun }) {
  const reached = STAGES.findIndex((s) => s.id === run.stage)
  const failed = run.stage === 'failed'
  const running = !run.finishedAt

  // Reading the clock during render is impure: two renders of the same run
  // would disagree. It is ticked here instead, and only while something moves.
  const [now, setNow] = useState(run.startedAt)
  useEffect(() => {
    if (!running) return
    // Seeded on the next tick rather than inline: setting state straight from an
    // effect body is what React 19 warns about, and a 0ms timeout is close enough
    // that nobody sees the difference.
    const seed = setTimeout(() => setNow(Date.now()), 0)
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => { clearTimeout(seed); clearInterval(t) }
  }, [running, run.id])
  const elapsed = (run.finishedAt ?? Math.max(now, run.startedAt)) - run.startedAt

  return (
    <section className="space-y-5 rounded-lg border border-line-soft p-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-medium">
            {KIND_WORDS[run.kind].label} — <span className="font-mono">{run.target}</span>
          </h2>
          <p className="mt-1 text-[12.5px] text-text-dim">
            Started by {run.owner}, {ago(elapsed)} {run.finishedAt ? 'in total' : 'ago and still running'}
            {run.via ? ` · ${run.via}` : ''}
          </p>
        </div>
        <Badge variant={failed ? 'destructive' : run.stage === 'done' ? 'secondary' : 'outline'}>{run.stage}</Badge>
      </header>

      {/* stage stepper */}
      <ol className="flex flex-wrap items-center gap-2 text-[12.5px]">
        {STAGES.map((s, i) => {
          const done = !failed && (reached > i || run.stage === 'done')
          const now = run.stage === s.id && run.stage !== 'done'
          return (
            <li key={s.id} className="flex items-center gap-2">
              <span className={cn('flex items-center gap-1.5 rounded px-2 py-1', now && 'bg-accent/10 text-accent', done && 'text-text-dim', !now && !done && 'text-text-dim/50')}>
                {now ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : done ? <CheckCircle2 className="size-3.5" aria-hidden /> : <Clock className="size-3.5" aria-hidden />}
                {s.label}
              </span>
              {i < STAGES.length - 1 && <ChevronRight className="size-3.5 text-text-dim/40" aria-hidden />}
            </li>
          )
        })}
      </ol>

      {run.blocker && <BlockerPanel blocker={run.blocker} />}

      {run.error && !run.blocker && (
        <div className="flex gap-3 rounded-md border border-alarm/40 bg-alarm/5 p-4">
          <XCircle className="mt-0.5 size-4 shrink-0 text-alarm" aria-hidden />
          <p className="text-[13px] leading-relaxed">{run.error}</p>
        </div>
      )}

      {run.evidence.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-[13px] font-medium uppercase tracking-wide text-text-dim">Evidence</h3>
          {run.evidence.map((e) => <EvidenceRow key={e.id} e={e} />)}
        </div>
      )}

      {run.answer && (
        <div className="space-y-2">
          <h3 className="text-[13px] font-medium uppercase tracking-wide text-text-dim">Analysis</h3>
          <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap break-words rounded-md border border-line-soft bg-face px-4 py-3 font-mono text-[12.5px] leading-relaxed">{run.answer}</pre>
          <p className="text-[12px] text-text-dim">
            Written by a model from the evidence above. It was told to say &quot;I cannot tell&quot; rather than infer from a missing source — check the claims against the evidence before acting on them.
          </p>
        </div>
      )}
    </section>
  )
}

function BlockerPanel({ blocker }: { blocker: NonNullable<AnalysisRun['blocker']> }) {
  const note = blocker.remedyKind === 'note'
  return (
    <div className="space-y-3 rounded-md border border-warn/40 bg-warn/5 p-4">
      <div className="flex gap-3">
        <CircleSlash className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
        <div className="min-w-0 space-y-1">
          <p className="text-[13px] font-medium">This analysis cannot run yet</p>
          <p className="text-[13px] leading-relaxed text-text-dim">{blocker.reason}</p>
        </div>
      </div>
      <div className="space-y-2 pl-7">
        <p className="text-[12.5px] text-text-dim">
          {note ? (
            <>About <span className="font-mono">{blocker.where}</span>:</>
          ) : (
            <>On <span className="font-mono">{blocker.where}</span>, an admin would run:</>
          )}
        </p>
        <pre className="overflow-auto whitespace-pre rounded border border-line-soft bg-face px-3 py-2 font-mono text-[12px] leading-relaxed">{blocker.remedy}</pre>
        <CopyBlock text={blocker.remedy} label={note ? 'Copy this' : 'Copy these commands'} />
        {!note && (
          <p className="text-[12px] text-text-dim">
            MONTRA does not apply this itself. It changes what a login may do on a server, which is a decision for a person.
          </p>
        )}
      </div>
    </div>
  )
}

/**
 * A copy button with no inline echo of the text. CopyCommand renders its
 * command as one line of <code>, which is right for `tsh ssh host` and wrong
 * for a four-line remedy: it collapses the newlines and repeats what the block
 * above already shows.
 */
/** "3 h 20 min left" reads better on a button row than "200 minutes". */
function hoursLeft(minutes: number): string {
  if (minutes < 90) return `${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `${h} h ${m} min` : `${h} h`
}

function CopyBlock({ text, label = 'Copy these commands' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setCopied(true)
          setTimeout(() => setCopied(false), 1600)
        } catch {
          setCopied(false)
        }
      }}
      className="inline-flex items-center gap-1.5 rounded border border-line-soft px-2.5 py-1.5 text-[12px] text-text-dim hover:border-line hover:text-text"
    >
      {copied ? <Check className="size-3.5 text-live" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
      {copied ? 'Copied' : label}
      <span className="sr-only" aria-live="polite">{copied ? 'Copied to clipboard' : ''}</span>
    </button>
  )
}

function EvidenceRow({ e }: { e: Evidence }) {
  const [open, setOpen] = useState(false)
  return (
    <div className={cn('rounded-md border', e.ok ? 'border-line-soft' : 'border-warn/40 bg-warn/5')}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={!e.text}
        aria-expanded={open}
        className="flex w-full items-start gap-3 px-4 py-3 text-left disabled:cursor-default"
      >
        {e.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-live" aria-hidden /> : <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />}
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-2">
            <span className="text-[13.5px] font-medium">{e.label}</span>
            <span className="text-[11.5px] uppercase tracking-wide text-text-dim">{e.source}</span>
            {!e.ok && <span className="text-[11.5px] font-medium uppercase tracking-wide text-warn">unavailable</span>}
            {e.ms > 0 && <span className="text-[11.5px] text-text-dim/70">{e.ms < 1000 ? `${e.ms}ms` : `${(e.ms / 1000).toFixed(1)}s`}</span>}
          </span>
          <span className="mt-1 block text-[12.5px] leading-relaxed text-text-dim">{e.detail}</span>
          {!e.ok && (
            <span className="mt-1 block text-[12px] leading-relaxed text-warn/90">
              Nothing was read from this source. Do not read that as healthy.
            </span>
          )}
        </span>
        {e.text && <ChevronRight className={cn('mt-0.5 size-4 shrink-0 text-text-dim transition-transform', open && 'rotate-90')} aria-hidden />}
      </button>
      {open && e.text && (
        <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words border-t border-line-soft px-4 py-3 font-mono text-[12px] leading-relaxed text-text-dim">{e.text}</pre>
      )}
    </div>
  )
}

function History({ runs, onOpen }: { runs: RunSummary[]; onOpen: (id: string) => void }) {
  if (runs.length === 0) {
    return (
      <section className="space-y-2">
        <h2 className="text-[13px] font-medium uppercase tracking-wide text-text-dim">Recent analyses</h2>
        <p className="text-[13px] text-text-dim">Nothing has been analysed yet.</p>
      </section>
    )
  }
  return (
    <section className="space-y-2">
      <h2 className="text-[13px] font-medium uppercase tracking-wide text-text-dim">Recent analyses</h2>
      <ul className="divide-y divide-line-soft rounded-md border border-line-soft">
        {runs.map((r) => {
          const Icon = KIND_ICON[r.kind]
          return (
            <li key={r.id}>
              <button type="button" onClick={() => onOpen(r.id)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-face-hi/40">
                <Icon className="mt-0.5 size-4 shrink-0 text-text-dim" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-baseline gap-2">
                    <span className="font-mono text-[13px]">{r.target}</span>
                    <span className="text-[12px] text-text-dim">{KIND_WORDS[r.kind].label}</span>
                    <span className="text-[11.5px] text-text-dim/70">{dmhm(r.startedAt / 1000)} UTC</span>
                    {r.stage === 'failed' && <span className="text-[11.5px] font-medium uppercase tracking-wide text-alarm">failed</span>}
                  </span>
                  <span className="mt-1 block truncate text-[12.5px] text-text-dim">{r.headline}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
