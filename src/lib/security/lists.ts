import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { dataDir } from '../store'

/**
 * Lists of installed software, sent once a week by our own servers.
 *
 * Each server has its own pass, worked out from MONTRA_LISTS_KEY and the server's name, so a pass
 * taken from one server can only replace that server's list. MONTRA stores the text and never reads
 * inside it: the flaw scan does that, as a separate user with no access to anything else here.
 */
const FOLDER = 'lists'
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const MOST = 8_000_000
const AGAIN_MS = 10 * 60_000

const passFor = (server: string) => createHmac('sha256', process.env.MONTRA_LISTS_KEY!).update(`software-list:${server}`).digest()

export function listAuthorized(server: string, authorization: string | null): boolean {
  const given = /^Bearer ([0-9a-f]{64})$/.exec(authorization ?? '')?.[1]
  if (!given || !NAME.test(server) || (process.env.MONTRA_LISTS_KEY ?? '').length < 32) return false
  return timingSafeEqual(Buffer.from(given, 'hex'), passFor(server))
}

/** A file for the scans, in the folder they may read. False when no scan is set up here. */
export function writeForScans(name: string, value: unknown): boolean {
  const dir = path.join(/* turbopackIgnore: true */ dataDir(), FOLDER)
  if (!existsSync(/* turbopackIgnore: true */ dir)) return false
  const file = path.join(/* turbopackIgnore: true */ dir, name)
  writeFileSync(/* turbopackIgnore: true */ `${file}.new`, JSON.stringify(value), { mode: 0o640 })
  renameSync(/* turbopackIgnore: true */ `${file}.new`, file)
  return true
}

/** Null when it is larger than allowed. */
export async function readBody(body: ReadableStream<Uint8Array>, most: number): Promise<Buffer | null> {
  const parts: Uint8Array[] = []
  let size = 0
  for (const reader = body.getReader(); ;) {
    const { done, value } = await reader.read()
    if (done) return Buffer.concat(parts)
    size += value.length
    if (size > most) { await reader.cancel(); return null }
    parts.push(value)
  }
}

/** The answer's HTTP status. */
export async function saveList(server: string, body: ReadableStream<Uint8Array> | null): Promise<200 | 400 | 413 | 429> {
  const dir = path.join(/* turbopackIgnore: true */ dataDir(), FOLDER)
  const file = path.join(/* turbopackIgnore: true */ dir, `${server}.txt`)
  const last = statSync(/* turbopackIgnore: true */ file, { throwIfNoEntry: false })
  if (last && Date.now() - last.mtimeMs < AGAIN_MS) return 429
  if (!body) return 400
  const text = await readBody(body, MOST)
  if (!text) return 413
  if (!text.subarray(0, 10).equals(Buffer.from('INFO host=')) || !text.subarray(-20).includes('DONE')) return 400
  mkdirSync(/* turbopackIgnore: true */ dir, { recursive: true, mode: 0o750 })
  // The scan reads these as another user of the same group. 0640, and never half a file.
  writeFileSync(/* turbopackIgnore: true */ `${file}.new`, text, { mode: 0o640 })
  renameSync(/* turbopackIgnore: true */ `${file}.new`, file)
  return 200
}
