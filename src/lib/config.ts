import 'server-only'
import { decrypt, encrypt, readJson, writeJson } from './store'

/**
 * All external access is configured here, and every value is optional.
 *
 * Design rule for this app: a missing credential must degrade one panel, never
 * break the page. The fleet work this dashboard reports on was repeatedly misled
 * by tools that reported "healthy" when they simply could not see - so anything
 * unknown is rendered as unknown, never as zero.
 *
 * Where a value comes from, in order:
 *   1. Saved in MONTRA, through Settings (stored in the data dir, secrets encrypted).
 *   2. The server's environment (.env.local and friends), so an existing setup keeps working.
 *   3. A built-in default, for the few values that have one.
 *
 * Two values are environment-only on purpose: TSH_PATH (which program MONTRA
 * runs) and MONTRA_SECRET. A web form must never be able to point the server at
 * a different executable.
 */

export type Source = 'saved' | 'env' | 'default' | 'unset'

export interface Value { value: string; source: Source }

export interface ResolvedConfig {
  grafana: { url: Value; token: Value; metricsDatasourceUid: Value; logsDatasourceUid: Value; alertsToken: Value }
  alerting: {
    /** '1' once Grafana's own UI is locked for alerting (Phase 5): writes then set provenance. */
    lockGrafanaUI: Value
    /** MONTRA's address as Grafana can reach it, for the trial-mode webhook. */
    publicUrl: Value
    /** Contact point that hears a one-line summary of every alerting change (decision D7). */
    announceTo: Value
  }
  uptimeKuma: {
    url: Value
    apiKey: Value
    /** The address people open in a browser, when it differs from the one this server uses. */
    publicUrl: Value
    /** Uptime Kuma's own session, for adding monitors. From signing in, never typed or set by hand. */
    session: Value
    sessionUser: Value
    sessionSince: Value
    sessionBy: Value
  }
  teleport: {
    /** From TSH_PATH only. */
    tshPath: Value
    /** The Teleport proxy, e.g. teleport.example.com:443. Needed with an identity file. */
    proxy: Value
    /** A Machine ID (tbot) identity file. Empty means: use this machine's `tsh login`. */
    identityFile: Value
  }
  /** Read-only: which droplets exist and what their firewalls allow. */
  digitalocean: { token: Value }
}

/** What Settings writes. Secrets are stored sealed; the rest as typed. */
export interface SavedSettings {
  version: 1
  grafana?: { url?: string; token?: string; metricsDatasourceUid?: string; logsDatasourceUid?: string; alertsToken?: string }
  alerting?: { lockGrafanaUI?: string; publicUrl?: string; announceTo?: string }
  uptimeKuma?: {
    url?: string; apiKey?: string; publicUrl?: string
    session?: string; sessionUser?: string; sessionSince?: string; sessionBy?: string
  }
  teleport?: { proxy?: string; identityFile?: string }
  digitalocean?: { token?: string }
  updatedAt?: string
  updatedBy?: string
}

export type Section = 'grafana' | 'uptimeKuma' | 'teleport' | 'alerting' | 'digitalocean'

const FILE = 'settings.json'
const SECRET_FIELDS = new Set(['grafana.token', 'grafana.alertsToken', 'uptimeKuma.apiKey', 'uptimeKuma.session', 'digitalocean.token'])

export function readSaved(): SavedSettings {
  return readJson<SavedSettings>(FILE, { version: 1 })
}

function pick(saved: string | undefined, envName: string, fallback = '', secret = false): Value {
  if (saved) {
    const v = secret ? decrypt(saved) : saved
    // A sealed value that no longer opens (the secret changed) reads as unset,
    // so the page says "not set" rather than sending a garbled token.
    if (v) return { value: v, source: 'saved' }
  }
  const env = process.env[envName]
  if (env) return { value: env, source: 'env' }
  if (fallback) return { value: fallback, source: 'default' }
  return { value: '', source: 'unset' }
}

/** A value only MONTRA itself writes: there is no environment variable for it. */
function kept(saved: string | undefined, secret = false): Value {
  const value = saved ? (secret ? decrypt(saved) ?? '' : saved) : ''
  return { value, source: value ? 'saved' : 'unset' }
}

export async function getConfig(): Promise<ResolvedConfig> {
  const s = readSaved()
  return {
    grafana: {
      url: pick(s.grafana?.url, 'GRAFANA_URL'),
      token: pick(s.grafana?.token, 'GRAFANA_TOKEN', '', true),
      metricsDatasourceUid: pick(s.grafana?.metricsDatasourceUid, 'GRAFANA_METRICS_DS_UID'),
      logsDatasourceUid: pick(s.grafana?.logsDatasourceUid, 'GRAFANA_LOGS_DS_UID'),
      alertsToken: pick(s.grafana?.alertsToken, 'GRAFANA_ALERTS_TOKEN', '', true),
    },
    alerting: {
      lockGrafanaUI: pick(s.alerting?.lockGrafanaUI, 'ALERTING_LOCK_GRAFANA_UI'),
      publicUrl: pick(s.alerting?.publicUrl, 'MONTRA_PUBLIC_URL'),
      announceTo: pick(s.alerting?.announceTo, 'ALERTING_ANNOUNCE_TO'),
    },
    uptimeKuma: {
      url: pick(s.uptimeKuma?.url, 'UPTIME_KUMA_URL', 'http://127.0.0.1:3001'),
      apiKey: pick(s.uptimeKuma?.apiKey, 'UPTIME_KUMA_API_KEY', '', true),
      publicUrl: pick(s.uptimeKuma?.publicUrl, 'UPTIME_KUMA_PUBLIC_URL'),
      session: kept(s.uptimeKuma?.session, true),
      sessionUser: kept(s.uptimeKuma?.sessionUser),
      sessionSince: kept(s.uptimeKuma?.sessionSince),
      sessionBy: kept(s.uptimeKuma?.sessionBy),
    },
    teleport: {
      tshPath: pick(undefined, 'TSH_PATH', 'tsh'),
      proxy: pick(s.teleport?.proxy, 'TELEPORT_PROXY'),
      identityFile: pick(s.teleport?.identityFile, 'TELEPORT_IDENTITY_FILE'),
    },
    digitalocean: { token: pick(s.digitalocean?.token, 'DIGITALOCEAN_TOKEN', '', true) },
  }
}

/**
 * Save one section. A secret left blank keeps the saved one; every other field
 * is written exactly as given, and an empty string removes it (falling back to
 * the environment).
 */
export function saveSection<S extends Section>(
  section: S,
  values: Record<string, string | undefined>,
  by: string,
) {
  const s = readSaved()
  const current = { ...((s[section] as Record<string, string> | undefined) ?? {}) }
  for (const [k, raw] of Object.entries(values)) {
    const v = (raw ?? '').trim()
    if (SECRET_FIELDS.has(`${section}.${k}`)) {
      if (v) current[k] = encrypt(v)
      continue
    }
    if (v) current[k] = v
    else delete current[k]
  }
  writeJson(FILE, { ...s, version: 1, [section]: current, updatedAt: new Date().toISOString(), updatedBy: by })
}

/** Forget some of a section's values and keep the rest. */
export function forgetFields(section: Section, fields: readonly string[], by: string) {
  const s = readSaved()
  const current = { ...((s[section] as Record<string, string> | undefined) ?? {}) }
  for (const f of fields) delete current[f]
  const next: SavedSettings = { ...s, updatedAt: new Date().toISOString(), updatedBy: by }
  if (Object.keys(current).length) Object.assign(next, { [section]: current })
  else delete next[section]
  writeJson(FILE, next)
}

/** Forget everything saved for one section, so it falls back to the environment. */
export function forgetSection(section: Section, by: string) {
  const s = readSaved()
  const next: SavedSettings = { ...s, updatedAt: new Date().toISOString(), updatedBy: by }
  delete next[section]
  writeJson(FILE, next)
}

/** Seconds. Teleport inventory changes slowly; metrics do not. Environment only. */
export const cacheTtl = {
  inventory: Number(process.env.INVENTORY_TTL ?? 60),
  metrics: Number(process.env.METRICS_TTL ?? 20),
}

export async function configuredSources() {
  const c = await getConfig()
  return {
    teleport: true, // the CLI is probed at call time, not here
    grafana: Boolean(c.grafana.url.value && c.grafana.token.value),
    metrics: Boolean(c.grafana.url.value && c.grafana.token.value && c.grafana.metricsDatasourceUid.value),
    uptimeKuma: Boolean(c.uptimeKuma.url.value && c.uptimeKuma.apiKey.value),
    /** Alert editing needs its own token (Editor role); reads never use it. */
    alertWrites: Boolean(c.grafana.url.value && c.grafana.alertsToken.value),
  }
}
