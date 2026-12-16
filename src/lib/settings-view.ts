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
  const { grafana: g, uptimeKuma: k, teleport: t } = await getConfig()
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
      metricsDatasourceUid: g.metricsDatasourceUid.value,
      logsDatasourceUid: g.logsDatasourceUid.value,
      fields: [
        { label: 'Address', source: g.url.source },
        { label: 'Service account token', source: g.token.source },
        { label: 'Metrics datasource', source: g.metricsDatasourceUid.source },
        { label: 'Logs datasource', source: g.logsDatasourceUid.source },
      ] satisfies FieldSource[],
    },
    kuma: {
      source: sectionSource([k.url, k.apiKey], 'Not connected'),
      hasSaved: Boolean(saved.uptimeKuma),
      url: k.url.value,
      keySet: Boolean(k.apiKey.value),
      fields: [
        { label: 'Address', source: k.url.source },
        { label: 'API key', source: k.apiKey.source },
      ] satisfies FieldSource[],
    },
  }
}

export type ConnectionsView = Awaited<ReturnType<typeof connectionsView>>
