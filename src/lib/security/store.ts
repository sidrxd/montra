import 'server-only'
import { randomBytes } from 'node:crypto'
import { appendLine, readJson, writeJson } from '../store'
import type { Snapshot } from './assess'
import { EMPTY_CLOUD, type CloudState } from './cloud'
import { EMPTY_FLAWS, withFlaws, type FlawFile, type FlawState } from './flaws'
import type { Incident } from './incident'
import { EMPTY_OPEN, type OpenState } from './open-files'
import { EMPTY_OUTSIDE, type Accepted, type OutsideFile } from './outside'
import { EMPTY_PROGRAMS, type ProgramState } from './programs'
import type { WatchState } from './warnings'
import { EMPTY_WEB, type WebFile, type WebRun, type WebState } from './websites'

/**
 * The Security section's own files, in MONTRA's data folder (0600):
 *   security-snapshot.json   scan results. Only read here.
 *   security-flaws.json      the daily flaw scan. Only read here.
 *   security-flaws-seen.json which flaws MONTRA already knew, and what changed
 *   security-web.json        the weekly website test. Only read here.
 *   security-web-run.json    when that test last ran, or that it is running. Only read here.
 *   security-web-seen.json   which of its findings MONTRA already knew, what is expected, and what changed
 *   lists/                   for those two scans: software lists our servers send once a week, and which addresses are ours
 *   security-outside.json    MONTRA's own test from outside: what is open, since when, what is expected
 *   security-incidents.json  the incident log
 *   security-wazuh.json      which Wazuh warnings were already sent
 *   security-programs.json   suspicious programs and new scheduled jobs, reported by the watcher on each server
 *   security-open.json       files our websites hand to anybody, reported once a day by each server
 *   security-cloud.json      the droplets and firewalls MONTRA last saw, and what changed
 *   security-guests.json     outside addresses in our firewall rules that somebody vouched for
 */
const SNAPSHOT = 'security-snapshot.json'
const FLAWS = 'security-flaws.json'
const FLAWS_SEEN = 'security-flaws-seen.json'
const WEB = 'security-web.json'
const WEB_RUN = 'security-web-run.json'
const WEB_SEEN = 'security-web-seen.json'
const OUTSIDE = 'security-outside.json'
const INCIDENTS = 'security-incidents.json'
const WATCH = 'security-wazuh.json'
const PROGRAMS = 'security-programs.json'
const OPEN = 'security-open.json'
const CLOUD = 'security-cloud.json'
const GUESTS = 'security-guests.json'

export function readSnapshot(): Snapshot | null {
  const s = readJson<Snapshot | null>(SNAPSHOT, null)
  return withFlaws(s && s.version === 1 && s.servers && s.at ? s : null, readFlaws())
}
export const readFlaws = () => readJson<FlawFile | null>(FLAWS, null)
export const readFlawState = () => readJson<FlawState>(FLAWS_SEEN, EMPTY_FLAWS)
export const writeFlawState = (s: FlawState) => writeJson(FLAWS_SEEN, s)
export const readWebTest = () => readJson<WebFile | null>(WEB, null)
export const readWebRun = () => readJson<WebRun | null>(WEB_RUN, null)
export const readWebState = () => readJson<WebState>(WEB_SEEN, EMPTY_WEB)
export const writeWebState = (s: WebState) => writeJson(WEB_SEEN, s)
export const readOutside = (): OutsideFile => ({ ...EMPTY_OUTSIDE, ...readJson<Partial<OutsideFile>>(OUTSIDE, {}) })
export const writeOutside = (f: OutsideFile) => writeJson(OUTSIDE, f)
export const readWatch = () => readJson<WatchState | null>(WATCH, null)
export const writeWatch = (s: WatchState) => writeJson(WATCH, s)
export const readPrograms = () => readJson<ProgramState>(PROGRAMS, EMPTY_PROGRAMS)
export const writePrograms = (s: ProgramState) => writeJson(PROGRAMS, s)
export const readOpenState = () => readJson<OpenState>(OPEN, EMPTY_OPEN)
export const writeOpenState = (s: OpenState) => writeJson(OPEN, s)
export const readCloudState = () => readJson<CloudState>(CLOUD, EMPTY_CLOUD)
export const writeCloudState = (s: CloudState) => writeJson(CLOUD, s)
export const readGuests = () => readJson<Record<string, Accepted>>(GUESTS, {})
export const writeGuests = (g: Record<string, Accepted>) => writeJson(GUESTS, g)

export const listIncidents = (): Incident[] => readJson<{ incidents?: Incident[] }>(INCIDENTS, {}).incidents ?? []
export const getIncident = (id: string) => listIncidents().find((i) => i.id === id)
export function saveIncident(i: Incident) {
  const all = listIncidents()
  const at = all.findIndex((x) => x.id === i.id)
  if (at >= 0) all[at] = i
  else all.push(i)
  writeJson(INCIDENTS, { version: 1, incidents: all })
}
export const newIncidentId = () => `in_${randomBytes(5).toString('hex')}`

export function audit(event: string, user: string, detail: Record<string, string | number>) {
  appendLine('audit.log', JSON.stringify({ t: new Date().toISOString(), event: `security.${event}`, user, ...detail }))
}
