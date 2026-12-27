import 'server-only'
import { every } from './every'
import { readWatch, writeWatch } from './store'
import { tell } from './tell'
import { decide, lookFrom, startWatch } from './warnings'
import { readForWatch, wazuhConfigured } from './wazuh'

/** Tell people about serious warnings, agents that went silent, and Wazuh itself failing. */
export async function watchOnce(now = Date.now()): Promise<void> {
  const s = readWatch() ?? startWatch(now)
  const { next, message } = decide(s, await readForWatch(lookFrom(s)), now)
  const error = message && await tell('Wazuh', message)
  // Not said, so not remembered as said: the next round tries again.
  writeWatch(error ? { ...s, failingSince: next.failingSince, lastTellError: error } : next)
}

export function startWazuhWatch() {
  if (wazuhConfigured() && process.env.MONTRA_WAZUH_WATCH !== 'off') every('Wazuh watch', 2 * 60_000, 30_000, () => watchOnce())
}
