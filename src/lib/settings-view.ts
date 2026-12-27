import 'server-only'
import { getConfig, readSaved, type Source, type Value } from './config'

/**
 * What the Settings pages may show about each connection: where its values
 * come from and which secrets are set. Never a secret itself.
 */

export const SOURCE_WORDS: Record<Source, string> = {
  saved: 'Saved in MONTRA',
  env: 'Server environment',
  default: 'Built-in default',
  unset: 'Not set',
}

/** One field and where its value comes from. */
export interface FieldSource { label: string; source: Source }

/** Where a section's values come from, said plainly. Built-in defaults do not count as set. */
function sectionSource(values: Value[], none: string): string {
  const saved = values.some((v) => v.source === 'saved')
  const env = values.some((v) => v.source === 'env')
  if (saved && env) return 'Saved here, rest from the server'
  if (saved) return 'Saved in MONTRA'
  if (env) return 'From the server’s environment'
  return none
}

export async function connectionsView() {
  const { grafana: g, uptimeKuma: k, teleport: t, digitalocean: d } = await getConfig()
  const saved = readSaved()
  return {
    teleport: {
      source: sectionSource([t.proxy, t.identityFile], 'This machine’s tsh login'),
      hasSaved: Boolean(saved.teleport),
      identityFile: t.identityFile.value,
      proxy: t.proxy.value,
      tshPath: t.tshPath.value,
      fields: [
        { label: 'Identity file', source: t.identityFile.source },
        { label: 'Teleport proxy', source: t.proxy.source },
        { label: 'tsh program', source: t.tshPath.source },
      ] satisfies FieldSource[],
    },
    grafana: {
      source: sectionSource([g.url, g.token, g.metricsDatasourceUid, g.logsDatasourceUid], 'Not connected'),
      hasSaved: Boolean(saved.grafana),
      url: g.url.value,
      tokenSet: Boolean(g.token.value),
      alertsTokenSet: Boolean(g.alertsToken.value),
      metricsDatasourceUid: g.metricsDatasourceUid.value,
      logsDatasourceUid: g.logsDatasourceUid.value,
      fields: [
        { label: 'Address', source: g.url.source },
        { label: 'Service account token', source: g.token.source },
        { label: 'Alert-editing token', source: g.alertsToken.source },
        { label: 'Metrics datasource', source: g.metricsDatasourceUid.source },
        { label: 'Logs datasource', source: g.logsDatasourceUid.source },
      ] satisfies FieldSource[],
    },
    kuma: {
      source: sectionSource([k.url, k.apiKey], 'Not connected'),
      hasSaved: [k.url, k.apiKey, k.publicUrl].some((v) => v.source === 'saved'),
      url: k.url.value,
      publicUrl: k.publicUrl.value,
      keySet: Boolean(k.apiKey.value),
      /** Who MONTRA is signed in as, for adding monitors. Never the session itself. */
      session: k.session.value ? { user: k.sessionUser.value, since: k.sessionSince.value, by: k.sessionBy.value } : null,
      fields: [
        { label: 'Address', source: k.url.source },
        { label: 'API key', source: k.apiKey.source },
        { label: 'Address people open', source: k.publicUrl.source },
        { label: 'Sign-in for adding monitors', source: k.session.source },
      ] satisfies FieldSource[],
    },
    digitalocean: {
      source: sectionSource([d.token], 'Not connected'),
      hasSaved: d.token.source === 'saved',
      tokenSet: Boolean(d.token.value),
      fields: [{ label: 'Read-only token', source: d.token.source }] satisfies FieldSource[],
    },
  }
}

export type ConnectionsView = Awaited<ReturnType<typeof connectionsView>>
