import 'server-only'
import { hearOpen, openMessage, readOpen } from './open-files'
import { readOpenState, writeOpenState } from './store'
import { tell } from './tell'

/** Takes in what one server says its websites hand to anybody, and tells people what is new. False when it is no report. */
export async function takeOpen(server: string, text: string): Promise<boolean> {
  const r = readOpen(text)
  if (!r) return false
  const s = hearOpen(readOpenState(), server, r, Date.now())
  // Off the list before it is sent: another server may report meanwhile, and it must not go out twice.
  writeOpenState({ ...s, untold: [] })
  const message = openMessage(s.untold.map((k) => s.found[k]))
  if (!message) return true
  const error = await tell('Open files', message)
  const cur = readOpenState()
  // Not sent: tried again with the next report of any server.
  writeOpenState(error ? { ...cur, untold: [...new Set([...s.untold, ...cur.untold])], lastTellError: error } : { ...cur, lastTellError: undefined })
  return true
}
