/**
 * Where does an alert go? The same matching Alertmanager does, so MONTRA can say it
 * before anything is saved. Pure functions, usable on the server and in the browser.
 *
 *  - A rule that names a contact point (notification_settings) goes straight there.
 *  - Otherwise the tree: the root always matches; children are tried in order; the
 *    first child that matches is entered, and the search stops there unless that child
 *    has `continue: true`. If no child matches, the current route delivers.
 *  - Settings a route leaves empty are inherited from its parent.
 */
import type { Route, Silence } from './model'

export interface Delivery {
  receiver: string
  path: string[]
  groupBy: string[]
  groupWait?: string
  groupInterval?: string
  repeatInterval?: string
  muteTimings: string[]
}

type M = [string, string, string]

export function matchOne(m: M, labels: Record<string, string>): boolean {
  const [name, op, value] = m
  const v = labels[name] ?? ''
  switch (op) {
    case '=': return v === value
    case '!=': return v !== value
    case '=~': try { return new RegExp(`^(?:${value})$`).test(v) } catch { return false }
    case '!~': try { return !new RegExp(`^(?:${value})$`).test(v) } catch { return true }
    default: return false
  }
}

/** Old-style string matchers ("instance=~app-.*") into [name, op, value]. */
export function parseMatcher(s: string): M | null {
  const m = /^\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*(=~|!~|!=|=)\s*"?(.*?)"?\s*$/.exec(s)
  return m ? [m[1], m[2], m[3]] : null
}

export function matchersOf(r: Route): M[] {
  return [
    ...((r.object_matchers ?? []) as M[]),
    ...((r.matchers ?? []).map(parseMatcher).filter(Boolean) as M[]),
  ]
}

/**
 * Everything that picks alerts by their severity label: routes and live silences. Renaming
 * severities (e.g. "High" to "major") silently changes what those match, so a bulk severity
 * change is refused while any exist.
 */
export function severityMatchers(tree: Route, silences: Silence[]): string[] {
  const out: string[] = []
  const walk = (r: Route, path: string) => {
    for (const [n, o, v] of matchersOf(r)) if (n === 'severity') out.push(`Route ${path}: severity ${o} ${v}`)
    ;(r.routes ?? []).forEach((c, i) => walk(c, path ? `${path}.${i + 1}` : String(i + 1)))
  }
  walk(tree, '')
  for (const s of silences) {
    if (s.status.state === 'expired') continue
    for (const m of s.matchers) if (m.name === 'severity') out.push(`Silence by ${s.createdBy}: severity ${m.isEqual === false ? '!' : ''}${m.isRegex ? '=~' : '='} ${m.value}`)
  }
  return out
}

export function describeMatchers(r: Route): string {
  const ms = matchersOf(r)
  return ms.length ? ms.map(([n, o, v]) => `${n} ${o} ${v}`).join(', ') : 'everything'
}

export function routeAlert(tree: Route, labels: Record<string, string>): Delivery[] {
  const out: Delivery[] = []
  const visit = (r: Route, inherited: Omit<Delivery, 'path'>, path: string[]) => {
    const here: Omit<Delivery, 'path'> = {
      receiver: r.receiver || inherited.receiver,
      groupBy: r.group_by ?? inherited.groupBy,
      groupWait: r.group_wait ?? inherited.groupWait,
      groupInterval: r.group_interval ?? inherited.groupInterval,
      repeatInterval: r.repeat_interval ?? inherited.repeatInterval,
      muteTimings: r.mute_time_intervals ?? inherited.muteTimings,
    }
    let matchedChild = false
    for (const [i, c] of (r.routes ?? []).entries()) {
      if (!matchersOf(c).every((m) => matchOne(m, labels))) continue
      matchedChild = true
      visit(c, here, [...path, `route ${i + 1} (${describeMatchers(c)})`])
      if (!c.continue) break
    }
    if (!matchedChild) out.push({ ...here, path })
  }
  visit(tree, { receiver: tree.receiver ?? '', groupBy: tree.group_by ?? [], groupWait: tree.group_wait, groupInterval: tree.group_interval, repeatInterval: tree.repeat_interval, muteTimings: [] }, ['default'])
  return out
}

/** The effective destination for a rule's alert, honouring a contact point named on the rule. */
export function deliveriesFor(tree: Route | null, labels: Record<string, string>, receiverOnRule: string | null | undefined): Delivery[] {
  if (receiverOnRule) return [{ receiver: receiverOnRule, path: ['named on the rule'], groupBy: ['alertname', 'grafana_folder'], muteTimings: [] }]
  return tree ? routeAlert(tree, labels) : []
}

/** Routes that can never be reached because an earlier sibling without `continue` matches everything they match. */
export function shadowedRoutes(tree: Route): string[] {
  const out: string[] = []
  const walk = (r: Route, path: string) => {
    const kids = r.routes ?? []
    kids.forEach((c, i) => {
      if (!matchersOf(c).length && !c.continue && i < kids.length - 1) {
        out.push(`${path} › route ${i + 1} matches everything without "continue", so routes ${i + 2}–${kids.length} below it are never reached.`)
      }
      walk(c, `${path} › route ${i + 1}`)
    })
  }
  walk(tree, 'Top')
  return out
}
