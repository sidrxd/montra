import 'server-only'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { appendLine, dataDir } from '../store'

/**
 * Each admin's remembered Teleport sign-in, so they sign in once a day rather
 * than in every terminal.
 *
 * One folder per MONTRA account, used as TELEPORT_HOME by every terminal that
 * account opens and by nobody else. It is wiped:
 *   - when the account signs out of MONTRA, changes its MONTRA password, or is removed;
 *   - when the account's session version no longer matches (a password change
 *     made anywhere signs every device out; this follows it);
 *   - after a day without use;
 *   - by `tsh logout`, which empties it.
 * Teleport itself expires the certificates inside (12 hours here), whatever MONTRA does.
 *
 * The trade-off: while someone is signed in, their MONTRA
 * session can reach what their Teleport roles allow, until Teleport expires it.
 */

const MAX_UNUSED_MS = 24 * 3600_000
const MARKER = 'montra-session-version'

const run = promisify(execFile)

function homeOf(username: string): string {
  return path.join(dataDir(), 'teleport', username)
}

function audit(user: string, event: string, reason: string) {
  try { appendLine('audit.log', JSON.stringify({ t: new Date().toISOString(), event, user, reason })) } catch { /* never fatal */ }
}

/** Delete this account's remembered Teleport sign-in, if any. */
export function forgetTeleport(username: string, reason: string) {
  const dir = homeOf(username)
  if (!existsSync(/* turbopackIgnore: true */ dir)) return
  rmSync(/* turbopackIgnore: true */ dir, { recursive: true, force: true })
  audit(username, 'terminal.teleport-forgotten', reason)
}

/**
 * This account's folder as it already stands, for a read-only look at whether
 * they are signed in.
 *
 * Deliberately not `openTeleportHome`: that one creates the folder and stamps
 * its marker, and the marker's mtime is what the day-unused expiry is measured
 * from. A page that merely displays someone's sign-in state must not extend
 * that sign-in by being looked at — least of all a page that auto-refreshes.
 * Returns null when there is nothing, or when what is there belongs to an older
 * session version and `openTeleportHome` would wipe it anyway.
 */
export function peekTeleportHome(username: string, sessionVersion: number): string | null {
  const dir = homeOf(username)
  if (!existsSync(/* turbopackIgnore: true */ dir)) return null
  try {
    const marker = readFileSync(/* turbopackIgnore: true */ path.join(dir, MARKER), 'utf8').trim()
    if (marker !== String(sessionVersion)) return null
  } catch {
    return null
  }
  return dir
}

/**
 * The account's folder, ready for a terminal: wiped first if it belongs to an
 * older session version or has gone a day unused, then marked as used now.
 */
export function openTeleportHome(username: string, sessionVersion: number): string {
  const dir = homeOf(username)
  const marker = path.join(dir, MARKER)
  if (existsSync(/* turbopackIgnore: true */ dir)) {
    let why = ''
    try {
      if (readFileSync(/* turbopackIgnore: true */ marker, 'utf8').trim() !== String(sessionVersion)) why = 'MONTRA password changed since this sign-in.'
      else if (Date.now() - statSync(/* turbopackIgnore: true */ marker).mtimeMs > MAX_UNUSED_MS) why = 'Unused for a day.'
    } catch {
      why = 'Folder had no owner marker.'
    }
    if (why) forgetTeleport(username, why)
  }
  mkdirSync(/* turbopackIgnore: true */ path.join(dir, '.tsh'), { recursive: true, mode: 0o700 })
  writeFileSync(/* turbopackIgnore: true */ marker, String(sessionVersion), { mode: 0o600 })
  return dir
}

/** Who this folder is signed in to Teleport as, and for how long, or null. Reads local files only. */
export async function teleportStatus(tshPath: string, home: string): Promise<{ user: string; minutesLeft: number } | null> {
  try {
    const env: Record<string, string> = { TELEPORT_HOME: path.join(home, '.tsh'), HOME: home, USERPROFILE: home }
    for (const k of ['PATH', 'SystemRoot']) { const v = process.env[k]; if (v) env[k] = v }
    // A clean environment, like the terminal's: never the server's own Teleport settings.
    const { stdout } = await run(tshPath, ['status', '--format=json'], { env: env as unknown as NodeJS.ProcessEnv, timeout: 8_000 })
    const a = (JSON.parse(stdout) as { active?: { username?: string; valid_until?: string } }).active
    if (!a?.username || !a.valid_until) return null
    const left = Math.floor((Date.parse(a.valid_until) - Date.now()) / 60_000)
    return left > 0 ? { user: a.username, minutesLeft: left } : null
  } catch {
    return null // not signed in, or the sign-in has expired
  }
}
