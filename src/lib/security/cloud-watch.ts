import 'server-only'
import { readInventory } from '../teleport'
import { cloudMessage, decideCloud, toAsk, type CloudReading } from './cloud'
import { getCloud, keyEndsAt } from './digitalocean'
import { every } from './every'
import { serverNames } from './firewall'
import { readCloudState, readSnapshot, writeCloudState } from './store'
import { tell } from './tell'
import { agentNames, wazuhConfigured } from './wazuh'

const KEY_EVERY_MS = 12 * 3_600_000

/** Who watches a droplet, or nothing at all while Teleport cannot be read. */
async function watchers(): Promise<CloudReading['watched']> {
  const enrolled = await readInventory().then((l) => new Set(l.map((h) => h.hostname))).catch(() => null)
  if (!enrolled?.size) return undefined
  const agents = wazuhConfigured() ? await agentNames().catch(() => null) : null
  const names = serverNames(readSnapshot()?.servers)
  return (d) => ({ teleport: names(d).some((n) => enrolled.has(n)), wazuh: agents && names(d).some((n) => agents.has(n)) })
}

/** Tell people about new droplets, lost firewalls, and rules that open a risky port to everyone. */
export async function cloudWatchOnce(now = Date.now()): Promise<void> {
  const cloud = await getCloud()
  if (cloud.state === 'unconfigured') return
  const s = readCloudState()
  const r: CloudReading = cloud.state === 'error' ? { droplets: null, error: cloud.message } : {
    droplets: cloud.droplets,
    keyEndsAt: now - (s.key?.checkedAt ?? 0) >= KEY_EVERY_MS ? await keyEndsAt() : undefined,
    watched: toAsk(s, now) ? await watchers() : undefined,
  }
  const next = decideCloud(s, r, now)
  const message = cloudMessage(next.untold)
  const error = message && await tell('DigitalOcean', message)
  writeCloudState(error ? { ...next, lastTellError: error } : { ...next, untold: [], lastTellError: undefined })
}

export function startCloudWatch() {
  if (process.env.MONTRA_CLOUD_WATCH !== 'off') every('DigitalOcean watch', 10 * 60_000, 45_000, () => cloudWatchOnce())
}
