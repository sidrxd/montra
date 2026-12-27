import 'server-only'
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto'
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

// The data folder is chosen at run time and holds secrets: every fs call below
// carries turbopackIgnore so the build never traces it (or the whole project)
// into the server output.

/**
 * MONTRA's own state on disk: accounts, saved connections and the server secret.
 *
 * One small directory, outside the build, so a redeploy never wipes accounts:
 *   MONTRA_DATA_DIR, or `.montra` next to the app.
 *
 * Secrets saved through the Settings page (the Grafana token, the Uptime Kuma
 * key) are encrypted at rest with a key derived from the server secret. That
 * keeps them out of anything that copies the JSON (a backup, a support bundle,
 * a pasted file); it does not protect against someone who can read the whole
 * directory, because the secret lives beside them unless MONTRA_SECRET is set.
 */

export function dataDir(): string {
  return path.resolve(process.env.MONTRA_DATA_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), '.montra'))
}

function ensureDir() {
  const dir = dataDir()
  if (!existsSync(/* turbopackIgnore: true */ dir)) mkdirSync(/* turbopackIgnore: true */ dir, { recursive: true, mode: 0o700 })
  return dir
}

let secretCache: Buffer | null = null

/** The server secret: MONTRA_SECRET if set, else a random key created once in the data dir. */
function serverSecret(): Buffer {
  if (secretCache) return secretCache
  const fromEnv = process.env.MONTRA_SECRET
  if (fromEnv) {
    if (fromEnv.length < 32) throw new Error('MONTRA_SECRET must be at least 32 characters.')
    secretCache = Buffer.from(fromEnv, 'utf8')
    return secretCache
  }
  const file = path.join(ensureDir(), 'secret.key')
  if (!existsSync(/* turbopackIgnore: true */ file)) {
    try {
      // 'wx' fails if another request created it first; then we read theirs.
      writeFileSync(/* turbopackIgnore: true */ file, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' })
    } catch { /* created concurrently */ }
  }
  secretCache = Buffer.from(readFileSync(/* turbopackIgnore: true */ file, 'utf8').trim(), 'utf8')
  return secretCache
}

/** A purpose-bound key, so the session key and the encryption key are never the same bytes. */
export function derivedKey(purpose: 'session' | 'settings' | 'code-ticket' | 'recovery'): Buffer {
  return Buffer.from(hkdfSync('sha256', serverSecret(), 'montra', `montra/${purpose}/v1`, 32))
}

const ENC_PREFIX = 'enc.v1.'

export function encrypt(plain: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', derivedKey('settings'), iv)
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return ENC_PREFIX + Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64url')
}

/** Null when the value was written under a different secret or has been altered. */
export function decrypt(sealed: string): string | null {
  if (!sealed.startsWith(ENC_PREFIX)) return null
  try {
    const raw = Buffer.from(sealed.slice(ENC_PREFIX.length), 'base64url')
    const d = createDecipheriv('aes-256-gcm', derivedKey('settings'), raw.subarray(0, 12))
    d.setAuthTag(raw.subarray(12, 28))
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8')
  } catch {
    return null
  }
}

const jsonCache = new Map<string, { stamp: string; value: unknown }>()

/** Read a JSON file from the data dir, re-reading only when it changed on disk. */
export function readJson<T>(name: string, fallback: T): T {
  const file = path.join(dataDir(), name)
  let stamp: string
  try {
    const s = statSync(/* turbopackIgnore: true */ file)
    stamp = `${s.mtimeMs}:${s.size}`
  } catch {
    return fallback
  }
  const hit = jsonCache.get(file)
  if (hit && hit.stamp === stamp) return hit.value as T
  const value = JSON.parse(readFileSync(/* turbopackIgnore: true */ file, 'utf8')) as T
  jsonCache.set(file, { stamp, value })
  return value
}

/** Write atomically: a crash mid-write leaves the old file, never half of a new one. */
export function writeJson(name: string, value: unknown) {
  const file = path.join(ensureDir(), name)
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  writeFileSync(/* turbopackIgnore: true */ tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 })
  renameSync(/* turbopackIgnore: true */ tmp, file)
  try { chmodSync(/* turbopackIgnore: true */ file, 0o600) } catch { /* not supported on this filesystem */ }
  jsonCache.delete(file)
}

export function readText(name: string): string | null {
  try {
    return readFileSync(/* turbopackIgnore: true */ path.join(dataDir(), name), 'utf8')
  } catch {
    return null
  }
}

export function writeText(name: string, value: string) {
  writeFileSync(/* turbopackIgnore: true */ path.join(ensureDir(), name), value, { mode: 0o600 })
}

export function removeFile(name: string) {
  try { unlinkSync(/* turbopackIgnore: true */ path.join(dataDir(), name)) } catch { /* already gone */ }
}

/** Append one line to a log in the data dir (the audit log). */
export function appendLine(name: string, line: string) {
  appendFileSync(/* turbopackIgnore: true */ path.join(ensureDir(), name), line + '\n', { mode: 0o600 })
}
