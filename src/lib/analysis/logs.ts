import 'server-only'
import { getConfig } from '../config'
import { HOST, remote, type Operator } from './exec'
import { SourceError } from '../teleport'

/**
 * Logs for an analysis: the host's own journal, read there as the operator, or
 * failing that the central store, read through Grafana's datasource proxy.
 *
 * Either way MONTRA does the reading and the reasoner gets an excerpt as text.
 * That is what lets an analysis see logs without weakening the HolmesGPT
 * container's network isolation: it should reach the metrics store and nothing
 * else, so it cannot query logs or pivot through them. Do not "fix" this by
 * opening the log store to it.
 */

interface LogLine {
  time: string
  message: string
  fields: Record<string, string>
}

async function logsUid(): Promise<string> {
  const uid = (await getConfig()).grafana.logsDatasourceUid.value
  if (!uid) {
    throw new SourceError(
      'logs',
      'No logs datasource is chosen, so logs cannot be read. An admin can set it under Settings, Connections, Grafana.',
    )
  }
  return uid
}

/**
 * Run one LogsQL query. `limit` is applied by the query itself AND re-applied
 * here: a datasource that ignores the limit would otherwise stream a whole
 * day's logs into a prompt.
 */
export async function logsQuery(logsql: string, limit = 200): Promise<LogLine[]> {
  const { grafana } = await getConfig()
  if (!grafana.url.value || !grafana.token.value) {
    throw new SourceError('logs', 'Grafana is not connected, so logs cannot be read.')
  }
  const uid = await logsUid()
  const body = new URLSearchParams({ query: `${logsql} | limit ${limit}` })

  const res = await fetch(
    `${grafana.url.value.replace(/\/$/, '')}/api/datasources/proxy/uid/${uid}/select/logsql/query`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${grafana.token.value}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
      cache: 'no-store',
      signal: AbortSignal.timeout(25_000),
    },
  )
  if (res.status === 401 || res.status === 403) {
    throw new SourceError('logs', 'Grafana rejected the token when reading logs (401/403).')
  }
  if (!res.ok) {
    throw new SourceError('logs', `The logs datasource returned ${res.status}.`)
  }

  // VictoriaLogs answers newline-delimited JSON, one object per line.
  const text = await res.text()
  const out: LogLine[] = []
  for (const line of text.split('\n')) {
    if (!line.trim() || out.length >= limit) break
    try {
      const o = JSON.parse(line) as Record<string, string>
      const { _time, _msg, ...rest } = o
      out.push({ time: _time ?? '', message: _msg ?? '', fields: rest })
    } catch {
      // A line that is not JSON is data, not a crash: keep it as the message.
      out.push({ time: '', message: line, fields: {} })
    }
  }
  return out
}

/** Escape a value for a LogsQL exact-match filter. */
const q = (v: string) => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

export interface JournalRead {
  /** What the host calls itself: the name in its syslog lines and, usually, its metrics. Empty if it was not reached. */
  osName: string
  /** The system journal was opened and read to the end, so an empty list really is empty. */
  read: boolean
  errors: string[]
  recent: string[]
  problem: string
  ms: number
}

/** Asked for at most this many of each, and the evidence says so when it hits the cap. */
export const MAX_ERRORS = 120
const MAX_RECENT = 60

/**
 * The host's own journal, read there as the operator.
 *
 * First choice because it is complete, carries real priorities, and belongs to
 * this host beyond doubt. A login outside the adm and systemd-journal groups
 * sees only its own messages, and journalctl still exits 0, so "no errors" from
 * such a login means nothing. That case is detected and goes through sudo, only
 * where sudo needs no password, or is reported as closed.
 */
export async function readJournal(op: Operator, host: string, login: string, minutes: number): Promise<JournalRead> {
  const window = Math.max(0, Math.floor(minutes))
  const read = (args: string) => `$J -q --no-pager -o short-iso ${args} --since "${window} min ago" 2>/dev/null | cut -c1-400`
  const command =
    'echo "os=$(hostname)"' +
    (window === 0
      ? ''
      : '; J=""; ' +
        'if journalctl -n 1 --no-pager >/dev/null 2>&1 && ! journalctl -n 1 --no-pager 2>&1 | grep -q "not seeing messages"; then J="journalctl"; ' +
        'elif sudo -n journalctl -n 1 --no-pager >/dev/null 2>&1; then J="sudo -n journalctl"; fi; ' +
        `if [ -n "$J" ]; then echo "=errors="; ${read(`-p err -n ${MAX_ERRORS}`)}; echo "=recent="; ${read(`-n ${MAX_RECENT}`)}; echo "=end="; else echo "=closed="; fi`)
  const r = await remote(op, host, login, command, 'journal', 45_000)

  const lines = r.stdout.split('\n').map((l) => l.trimEnd())
  const osName = lines.find((l) => l.startsWith('os='))?.slice(3).trim() ?? ''
  const at = (mark: string) => lines.indexOf(mark)
  const complete = at('=errors=') >= 0 && at('=end=') > 0
  return {
    osName: HOST.test(osName) ? osName : '',
    read: complete,
    errors: complete ? lines.slice(at('=errors=') + 1, at('=recent=')).filter(Boolean) : [],
    recent: complete ? lines.slice(at('=recent=') + 1, at('=end=')).filter(Boolean) : [],
    problem: complete ? '' : r.problem || (at('=closed=') >= 0 ? `${login} cannot open the system journal there without a password.` : 'The journal could not be read.'),
    ms: r.ms,
  }
}

/**
 * The same host's lines in the central store, for when its journal is closed.
 *
 * The store may keep only `job` and `filename`, so nothing labels a line with the
 * host it came from. What does identify the host is the
 * hostname inside each syslog line, so that is matched, and in the header only,
 * because other hosts' lines mention this one too. nginx lines name no host at
 * all and cannot be attributed, so they are left out rather than guessed at.
 *
 * Sorted explicitly: `limit` alone returns any N lines, not the newest N.
 */
export async function centralLogs(names: string[], minutes: number): Promise<{ name: string; errors: string[]; recent: string[] } | null> {
  const header = 'extract_regexp "^(?:[A-Z][a-z][a-z] +[0-9]+ [0-9:]+|[0-9-]+T[^ ]+) (?P<h>[^ ]+) "'
  const text = (rows: LogLine[]) => rows.reverse().map((l) => l.message.slice(0, 400))
  for (const name of names) {
    const scope = `_time:${Math.floor(minutes)}m {filename=~"/var/log/(syslog|messages)"} ${q(name)} | ${header} | filter h:=${q(name)}`
    const recent = await logsQuery(`${scope} | sort by (_time desc)`, MAX_RECENT)
    if (recent.length === 0) continue
    const errors = await logsQuery(`${scope} | filter _msg:~"(?i)(error|fatal|panic|traceback|exception|critical)" | sort by (_time desc)`, MAX_ERRORS)
    return { name, errors: text(errors), recent: text(recent) }
  }
  return null
}
