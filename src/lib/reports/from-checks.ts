import 'server-only'
import { flawSentence } from '../security/flaws'
import { portKey } from '../security/outside'
import { portInfo } from '../security/ports'
import { adviceFor, programRows, SIGN } from '../security/programs'
import { readFlawState, readOpenState, readOutside, readPrograms, readSnapshot } from '../security/store'
import type { Finding } from './types'

/**
 * What MONTRA's own security checks found in the last day. Only news: the Security section lists what stands open, and
 * repeating it here every morning would bury the rest.
 */
export function checksFor(now: number) {
  const since = now - 86_400_000
  const snapshot = readSnapshot(), programs = readPrograms(), outside = readOutside(), open = readOpenState()
  const running = programRows(programs, now).filter((p) => !p.accepted && p.last >= since)
  const flaws = readFlawState().changes.filter((c) => c.kind === 'found' && c.at >= since)
  const opened = outside.changes.filter((c) => c.kind === 'opened' && c.at >= since && outside.results[c.ip]?.open[c.port] && !outside.accepted[portKey(c.ip, c.port)])
  const files = open.changes.filter((c) => c.kind === 'found' && c.at >= since && c.verdict !== 'public')
  const f = (key: string, level: Finding['level'], what: string, fix?: string): Finding => ({ key, source: 'montra', level, what, ...(fix ? { fix } : {}) })

  return {
    scan: (server: string) => snapshot?.servers[server],
    /** Null when none of the checks covers this server. */
    of: (server: string): Finding[] | null => {
      if (!snapshot?.servers[server] && !programs.heard[server] && !open.heard[server]) return null
      return [
        ...running.filter((p) => p.server === server).slice(0, 5).map((p) => f(`program:${p.sign}:${p.file.replace(/[0-9a-f]{6,}|\d+/gi, '#')}`, p.sign === 'miner' || p.sign === 'memory' ? 'critical' : 'attention', `${SIGN[p.sign].what}: ${p.file}`, adviceFor(p.sign))),
        ...opened.filter((c) => c.name === server).map((c) => f(`port:${c.ip}:${c.port}`, portInfo(c.port).risk === 'never' ? 'critical' : 'attention', `${portInfo(c.port).name} (port ${c.port}) is newly open to the internet.`, 'Close it in the cloud firewall, or mark it as expected under Security, Open ports.')),
        ...flaws.filter((c) => c.servers.includes(server)).map((c) => f(`flaw:${c.ids[0]}`, 'attention', flawSentence({ ...c, servers: [server] }), 'Install the fixed version: see Security, Weaknesses.')),
        ...files.filter((c) => c.server === server).slice(0, 5).map((c) => f(`open:${c.site}${c.detail}`, 'attention', `${c.what}: ${c.site}${c.detail}`, 'See Security, Websites.')),
      ]
    },
  }
}
