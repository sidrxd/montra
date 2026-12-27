import 'server-only'
import { hear, programMessage, readFound } from './programs'
import { readPrograms, writePrograms } from './store'
import { tell } from './tell'

/** Takes in one report from a server's watcher and tells people what is new. False when it is no report. */
export async function takeReport(server: string, text: string): Promise<boolean> {
  const found = readFound(text)
  if (!found) return false
  const s = hear(readPrograms(), server, found, Date.now())
  // Off the list before it is sent: another server may report meanwhile, and it must not go out twice.
  writePrograms({ ...s, untold: [] })
  const message = programMessage(s.untold.map((k) => s.programs[k]))
  if (!message) return true
  const error = await tell('Suspicious program', message)
  const cur = readPrograms()
  // Not sent: tried again with the next report of any server, some minutes at most.
  writePrograms(error ? { ...cur, untold: [...new Set([...s.untold, ...cur.untold])], lastTellError: error } : { ...cur, lastTellError: undefined })
  return true
}
