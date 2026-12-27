import type { Finding } from './types'

/** Grafana's alerts, by server: what fires now, and what fired in the last day and stopped. Pure. */

export interface AlertOn { name: string; level: Finding['level']; firing: boolean; times: number; /** The service, disk or port it is about. */ about: string[] }
export interface Instance { labels: Record<string, string>; status: { state: string } }
export interface Annotation { alertName?: string; newState?: string; time: number; text?: string }

/** Announcements, and alerts about Grafana itself. */
const NOT_A_PROBLEM = /^(new service deployed|new server appeared|datasourcenodata|datasourceerror)$/i
/** Whatever severity a rule carries: with these the server is not there. */
export const GONE = /^host is down$/i

/**
 * "Major" here covers everything from a stopped timer to a dead host, and some have been firing for weeks. Calling them
 * all critical would hide the few that are.
 */
export function levelOf(name: string, severity = ''): Finding['level'] {
  const s = severity.toLowerCase()
  if (GONE.test(name) || s === 'disaster' || s.startsWith('crit')) return 'critical'
  return s === 'major' || s === 'high' || s === 'average' || s === 'warning' ? 'attention' : 'info'
}

/** Grafana writes the labels into the annotation as `Name {a=b, c=d} - A=1`. */
export function labelsIn(text = ''): Record<string, string> {
  const open = text.indexOf('{'), close = text.lastIndexOf('} - ')
  const body = open < 0 ? '' : text.slice(open + 1, close > open ? close : text.lastIndexOf('}'))
  return Object.fromEntries(body.split(/, (?=[A-Za-z_][A-Za-z0-9_]*=)/).map((p) => [p.slice(0, p.indexOf('=')).trim(), p.slice(p.indexOf('=') + 1)] as const).filter(([k]) => k))
}

/** The name a server goes by in an alert, without a port. */
const whose = (l: Record<string, string>) => [l.instance, l.server, l.host].filter((v): v is string => Boolean(v)).map((v) => v.replace(/:\d+$/, ''))
const about = (l: Record<string, string>) => (/^https?:|:443$/.test(l.instance ?? '') ? l.instance : undefined) ?? l.name ?? l.process ?? l.service ?? l.mountpoint ?? l.port ?? ''

/** Keyed by the name in the alert. A web address is no server, so those never match one and stay in Uptime Kuma's column. */
export function alertsByName(now: Instance[], day: Annotation[]): Map<string, AlertOn[]> {
  const by = new Map<string, Map<string, AlertOn>>()
  const at = (l: Record<string, string>, name: string) => {
    const out: AlertOn[] = []
    for (const w of new Set(whose(l))) {
      const own = by.get(w) ?? new Map<string, AlertOn>()
      by.set(w, own)
      const a = own.get(name) ?? { name, level: levelOf(name, l.severity), firing: false, times: 0, about: [] }
      own.set(name, a)
      const what = about(l)
      if (what && !a.about.includes(what)) a.about.push(what)
      out.push(a)
    }
    return out
  }
  for (const i of now) {
    const name = i.labels.alertname ?? ''
    // A silenced alert was looked at by a person, so it is not news.
    if (!name || NOT_A_PROBLEM.test(name) || i.status.state !== 'active') continue
    for (const a of at(i.labels, name)) a.firing = true
  }
  for (const x of day) {
    if (x.newState !== 'Alerting' || !x.alertName || NOT_A_PROBLEM.test(x.alertName)) continue
    for (const a of at(labelsIn(x.text), x.alertName)) a.times++
  }
  return new Map([...by].map(([k, v]) => [k, [...v.values()]]))
}
