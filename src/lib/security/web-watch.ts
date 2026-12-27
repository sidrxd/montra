import 'server-only'
import { every } from './every'
import { writeForScans } from './lists'
import { ourAddresses } from './prober'
import { readWebState, readWebTest, writeWebState } from './store'
import { tell } from './tell'
import { decideWeb, webMessage } from './websites'

const HOUR = 3_600_000
const g = globalThis as unknown as { __montraSaidAddresses?: number }

/** The weekly test touches only addresses named here, and refuses to run on a list older than three days. */
async function sayAddresses(now: number): Promise<void> {
  if (now - (g.__montraSaidAddresses ?? 0) < HOUR) return
  const a = await ourAddresses()
  if (!a) throw new Error('DigitalOcean could not say which addresses are ours. The website test does not run on a list older than three days.')
  if (writeForScans('addresses.json', { at: now, ...a })) g.__montraSaidAddresses = now
}

/** After each weekly test: tell people about weak points that were not there before. */
export async function webWatchOnce(now = Date.now()): Promise<void> {
  await sayAddresses(now).catch((e) => console.error('MONTRA website test, addresses:', e instanceof Error ? e.message : e))
  const s = readWebState()
  const next = decideWeb(s, readWebTest(), now)
  // Remembered before anything is sent: meanwhile someone may mark a finding as expected.
  if (next !== s) writeWebState(next)
  if (!next.untold.length) return
  const message = webMessage(next.untold)
  const error = message && await tell('Website test', message)
  const cur = readWebState()
  writeWebState(error ? { ...cur, lastTellError: error } : { ...cur, untold: [], lastTellError: undefined })
}

export const startWebWatch = () => every('website watch', 10 * 60_000, 60_000, () => webWatchOnce())
