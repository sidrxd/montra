import 'server-only'
import { listInstances } from '../alerting/am'
import { candidateNames } from '../fleet'
import { query } from '../grafana'
import type { Host } from '../types'
import { HOST, remote, type Operator } from './exec'
import { centralLogs, MAX_ERRORS, type JournalRead } from './logs'
import type { Evidence } from './types'

/**
 * Gathering the evidence an analysis reasons over.
 *
 * Every collector returns an Evidence rather than throwing, because a run with
 * four of five sources is still worth reading, and because a missing source is
 * itself a finding — "systemd state is not collected here" is the correct
 * answer to a question about failed units on a host whose exporter is down, and
 * an analysis that silently omitted it would instead imply all units are fine.
 *
 * Each `ok: false` therefore carries WHY, and the reasoner is shown the gap
 * explicitly so it can say "I cannot tell" instead of inferring from absence.
 */

async function timed(label: string, id: string, source: Evidence['source'], fn: () => Promise<{ detail: string; text?: string }>): Promise<Evidence> {
  const started = Date.now()
  try {
    const { detail, text } = await fn()
    return { id, label, source, ok: true, detail, text, ms: Date.now() - started }
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e)
    return { id, label, source, ok: false, detail: why.split('\n')[0].slice(0, 300), ms: Date.now() - started }
  }
}

/** Shell-literal, from this repo only. See the injection note in exec.ts. */
const HOST_FACTS = [
  'echo "### uptime"; uptime -s; uptime -p',
  'echo "### failed units"; systemctl --failed --no-legend --plain 2>&1 | head -40',
  'echo "### filesystems"; df -hP 2>/dev/null | sort -k5 -hr | head -15',
  'echo "### memory"; free -m',
  'echo "### load"; cat /proc/loadavg',
  'echo "### top processes by memory"; ps -eo pid,comm,pmem,pcpu --sort=-pmem 2>/dev/null | head -12',
  'echo "### containers"; (docker ps --format "{{.Names}}\t{{.Status}}\t{{.Image}}" 2>/dev/null || echo "docker not readable by this login")',
  'echo "### listening"; (ss -ltn 2>/dev/null | head -25 || echo "ss unavailable")',
].join('; ')

export function hostFacts(op: Operator, host: string, login: string): Promise<Evidence> {
  return timed('Host facts', 'facts', 'host', async () => {
    const r = await remote(op, host, login, HOST_FACTS, 'host facts')
    // Some output is not enough: with a login the host does not have, Teleport's
    // own complaint arrives as output, and used to be shown as the host's facts.
    if (!r.stdout.includes('### uptime')) throw new Error(r.problem || 'The host returned nothing.')
    const failed = (r.stdout.match(/^\S+\.(service|timer|mount|socket)\s/gm) || []).length
    return {
      detail: `Read from ${host}${failed ? `; ${failed} failed unit${failed === 1 ? '' : 's'} listed` : ''}.`,
      text: r.stdout.slice(0, 20_000),
    }
  })
}

/** The metric view of the same host, which is what the reasoner can also query itself. */
/**
 * Every name a host may go by in the metrics, alert and log stores, best first:
 * what it calls itself, then MONTRA's own name map, then the Teleport name.
 */
export function namesOf(host: string, osName: string): string[] {
  const known = candidateNames({ hostname: host, teleportName: host } as Host)
  return [...new Set([osName, ...known])].filter((n) => HOST.test(n))
}

export function hostMetrics(names: string[]): Promise<Evidence> {
  return timed('Metrics', 'metrics', 'metrics', async () => {
    const seen = await Promise.all(names.map((n) => query(`up{instance="${n}"}`)))
    const hit = seen.findIndex((r) => r.length > 0)
    if (hit < 0) throw new Error(`No metrics are stored under ${names.join(' or ')}. The host may report under another name, or not at all.`)
    const sel = `{instance="${names[hit]}"}`
    const up = seen[hit]
    const [load, memAvail, memTotal, disk] = await Promise.all([
      query(`node_load1${sel}`),
      query(`node_memory_MemAvailable_bytes${sel}`),
      query(`node_memory_MemTotal_bytes${sel}`),
      query(`100 - (node_filesystem_avail_bytes${sel.slice(0, -1)},fstype!~"tmpfs|overlay"} / node_filesystem_size_bytes${sel.slice(0, -1)},fstype!~"tmpfs|overlay"} * 100)`),
    ])
    const one = (a: Array<{ value: number }>) => (a.length ? a[0].value : null)
    const gb = (b: number | null) => (b == null ? '?' : (b / 1024 ** 3).toFixed(1))
    const worst = disk.length ? Math.max(...disk.map((d) => d.value)) : null

    const lines = [
      `metrics instance: ${names[hit]}`,
      `load1: ${one(load) ?? 'no data'}`,
      `memory available: ${gb(one(memAvail))} GiB of ${gb(one(memTotal))} GiB`,
      `fullest filesystem: ${worst == null ? 'no data' : `${worst.toFixed(1)}%`}`,
      `scrape targets up: ${up.filter((u) => u.value === 1).length} of ${up.length}`,
      '',
      'per-filesystem used %:',
      ...disk.map((d) => `  ${d.metric.mountpoint ?? d.metric.device ?? '?'}: ${d.value.toFixed(1)}%`),
    ]
    return {
      detail: `load ${one(load) ?? '?'}, ${gb(one(memAvail))} GiB free${worst != null ? `, fullest disk ${worst.toFixed(0)}%` : ''}.`,
      text: lines.join('\n'),
    }
  })
}

/**
 * Logs, fetched by MONTRA and handed over as text. See logs.ts for where they
 * come from and why the reasoner does not read them itself.
 */
export async function logEvidence(journal: JournalRead, names: string[], minutes: number): Promise<Evidence> {
  const e = await timed('Logs', 'logs', 'logs', async () => {
    const count = (n: number, what: string) => `${n === MAX_ERRORS ? `the last ${n}` : n} ${what}${n === 1 ? '' : 's'}`
    const body = (errors: string[], recent: string[], what: string) =>
      `### ${what}, last ${minutes} minutes (${errors.length})\n${errors.join('\n') || '(none)'}\n\n### most recent lines (${recent.length})\n${recent.join('\n') || '(none)'}`

    if (journal.read) {
      return {
        detail: `From the host’s own journal, last ${minutes} minutes: ${count(journal.errors.length, 'error-level line')}, and ${count(journal.recent.length, 'recent line')}.`,
        text: body(journal.errors, journal.recent, 'error-level lines'),
      }
    }
    const c = await centralLogs(names, minutes)
    if (!c) throw new Error(`${journal.problem} The central log store has nothing under ${names.join(' or ')} for the last ${minutes} minutes either.`)
    return {
      detail: `From the central log store, as ${c.name}, last ${minutes} minutes: ${count(c.errors.length, 'line')} mentioning an error, and ${count(c.recent.length, 'recent line')}. System log only; web server logs there do not say which host they came from.`,
      text: body(c.errors, c.recent, 'lines mentioning an error'),
    }
  })
  return { ...e, ms: e.ms + journal.ms }
}

/**
 * What Grafana says is firing right now. Read from its alert API: Grafana's own
 * alerts are never written to the metrics store, so the ALERTS series this used
 * to query does not exist here.
 */
export function firingNow(names: string[]): Promise<Evidence> {
  return timed('Firing alerts', 'firing', 'grafana', async () => {
    const all = await listInstances()
    const active = all.filter((a) => a.status.state === 'active')
    const mine = active.filter((a) =>
      [a.labels.instance, a.labels.server, a.labels.host].some((v) => v && names.includes(v.replace(/:\d+$/, ''))),
    )
    return {
      detail: `${mine.length} firing for this host, ${active.length} across the fleet.`,
      text:
        mine
          .map((a) => `${a.labels.alertname ?? '?'} severity=${a.labels.severity ?? '?'} since ${a.startsAt} ${a.annotations.summary ?? a.annotations.description ?? ''}`.trim().slice(0, 400))
          .join('\n') || '(none for this host)',
    }
  })
}
