import 'server-only'
import { randomInt, timingSafeEqual } from 'node:crypto'
import path from 'node:path'
import { dataDir, readText, removeFile, writeText } from '../store'
import { hasUsers } from './users'

/**
 * The one-time code that guards first-run setup.
 *
 * Without it, whoever reached a freshly deployed MONTRA first could create the
 * admin account. The code is written to the server's log and to a file only
 * the server's user can read, so creating the first account proves access to
 * the machine, not just to the URL. It is deleted once that account exists.
 */

const FILE = 'setup-code.txt'
// No 0/O or 1/I/L, so it survives being read off a terminal.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

function fresh(): string {
  const pick = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
  return `${pick()}-${pick()}`
}

export function setupCodePath(): string {
  return path.join(dataDir(), FILE)
}

/** Create the code if setup is still open and none exists, and print it. */
export function ensureSetupCode(): void {
  if (hasUsers()) {
    removeFile(FILE)
    return
  }
  if (readText(FILE)?.trim()) return
  const code = fresh()
  writeText(FILE, code + '\n')
  console.log(
    [
      '',
      '  MONTRA has no accounts yet.',
      `  Setup code: ${code}`,
      `  (also saved in ${setupCodePath()})`,
      '  Open /setup and enter it to create the first admin account.',
      '',
    ].join('\n'),
  )
}

export function setupCodeMatches(input: string): boolean {
  const want = readText(FILE)?.trim().toUpperCase()
  const got = input.trim().toUpperCase().replace(/\s+/g, '')
  if (!want) return false
  const a = Buffer.from(want)
  const b = Buffer.from(got)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function consumeSetupCode() {
  removeFile(FILE)
}
