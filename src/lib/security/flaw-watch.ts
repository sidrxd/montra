import 'server-only'
import { every } from './every'
import { decideFlaws, flawMessage } from './flaws'
import { readFlaws, readFlawState, writeFlawState } from './store'
import { tell } from './tell'

/** After each daily scan: tell people about flaws attackers use that were not there before. */
export async function flawWatchOnce(now = Date.now()): Promise<void> {
  const s = readFlawState()
  const next = decideFlaws(s, readFlaws(), now)
  if (next === s && !s.untold.length) return
  const message = flawMessage(next.untold)
  const error = message && await tell('Flaw scan', message)
  writeFlawState(error ? { ...next, lastTellError: error } : { ...next, untold: [], lastTellError: undefined })
}

export const startFlawWatch = () => every('flaw watch', 10 * 60_000, 75_000, () => flawWatchOnce())
