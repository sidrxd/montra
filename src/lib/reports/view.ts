import 'server-only'
import { io } from 'next/cache'
import { requireUser } from '../auth/dal'
import { TERMINAL_ROLE } from '../terminal/gate'
import type { DayReport, ServerReport, Source } from './types'

/**
 * Who reads a daily report: admins, as with a single analysis. What Wazuh and the security checks found is behind the
 * Security section's own rule as well, two-step sign-in, so a report is not a way around it.
 */
const GUARDED: Source[] = ['wazuh', 'montra']

export async function reportAccess() {
  await io()
  const user = await requireUser()
  return { user, refused: user.role !== TERMINAL_ROLE, full: user.twoStep }
}

const HIDDEN = 'Turn on two-step sign-in to read this'
export function shown(s: ServerReport, full: boolean): ServerReport {
  if (full) return s
  // "Do not restart it" has to reach everyone who might.
  const open = (f: { source: Source; key?: string }) => !GUARDED.includes(f.source) || f.key === 'investigation'
  const cells = Object.fromEntries(Object.entries(s.cells).map(([k, c]) => [k, GUARDED.includes(k as Source) && (c.state === 'critical' || c.state === 'attention') ? { ...c, text: HIDDEN } : c])) as ServerReport['cells']
  // The words were written from all findings, the guarded ones too.
  const words = s.findings.some((f) => !open(f)) ? { explained: undefined } : {}
  return { ...s, ...words, cells, findings: s.findings.filter(open), solved: s.solved.filter(open), unchecked: s.unchecked.filter(open) }
}

/** One line of the list. */
export interface ReportRow { server: string; product?: string; status: ServerReport['status']; before?: ServerReport['status']; cells: ServerReport['cells']; first: string; urgent: boolean; more: number; fresh: number; solved: number; compared: boolean }
export function rowsOf(r: DayReport, full: boolean): ReportRow[] {
  return r.servers.map((x) => shown(x, full)).map((s) => {
    const found = s.findings.filter((f) => f.level !== 'info')
    const hidden = Object.values(s.cells).filter((c) => c.text === HIDDEN), louder = found[0]?.level !== 'critical' && (!found.length || hidden.some((c) => c.state === 'critical'))
    return {
      server: s.server, product: s.product, status: s.status, before: s.before, cells: s.cells, compared: s.before !== undefined,
      first: hidden.length && louder ? 'A security finding. Turn on two-step sign-in to read it.' : found[0]?.what ?? (s.status === 'nodata' ? (s.cells.grafana.state === 'none' ? s.cells.grafana.text : Object.values(s.cells).find((c) => c.state === 'failed')?.text ?? '') : ''),
      urgent: found[0]?.level === 'critical', more: Math.max(0, found.length - (hidden.length && louder ? 0 : 1)), fresh: found.filter((f) => f.change === 'new').length, solved: s.solved.length,
    }
  })
}
