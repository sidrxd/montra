import 'server-only'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { getConfig } from './config'
import { requireUser } from './auth/dal'
import type { Host, TeleportNodeRaw } from './types'

const run = promisify(execFile)

/** Candidate locations after TSH_PATH, because `tsh` is frequently absent from PATH. */
const TSH_FALLBACKS = [
  'C:/Program Files/Teleport Connect/resources/bin/tsh.exe',
  '/usr/local/bin/tsh',
  '/usr/bin/tsh',
]

export class SourceError extends Error {
  constructor(public source: string, message: string) {
    super(message)
    this.name = 'SourceError'
  }
}

export interface TeleportAccess {
  tshPath: string
  /** A Machine ID identity file; empty means this machine's own `tsh login`. */
  identityFile: string
  proxy: string
}

/**
 * Run tsh with the connection Settings describe. Exported for the Settings
 * page's connection test, which passes values that are not saved yet.
 */
export async function tshWith(access: TeleportAccess, args: string[]): Promise<string> {
  const ident = access.identityFile
    ? ['-i', access.identityFile, ...(access.proxy ? ['--proxy', access.proxy] : [])]
    : []
  let lastErr = ''
  for (const bin of [access.tshPath, ...TSH_FALLBACKS]) {
    try {
      const { stdout } = await run(bin, [...ident, ...args], { timeout: 25_000, maxBuffer: 32 * 1024 * 1024 })
      return stdout
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      lastErr = msg
      // Only try the next candidate when the binary itself is missing.
      if (!/ENOENT|not found|not recognized/i.test(msg)) break
    }
  }
  if (access.identityFile && /no such file|cannot find|ENOENT.*identity|failed to (read|load|parse) identity/i.test(lastErr)) {
    throw new SourceError('teleport', 'The Teleport identity file could not be read. Check the path in Settings and that tbot is running.')
  }
  if (/cert has expired|Active profile expired|login/i.test(lastErr)) {
    throw new SourceError('teleport', access.identityFile
      ? 'The Teleport identity file has expired. Check that tbot is running and renewing it.'
      : 'MONTRA’s own Teleport sign-in on the machine running it has expired. Run tsh login there. Signing in inside MONTRA’s terminal does not count: that sign-in belongs to the terminal and ends with it.')
  }
  // First line only: enough to diagnose, without echoing whatever tsh printed after it.
  throw new SourceError('teleport', `Could not run tsh: ${lastErr.split('\n')[0].slice(0, 200)}`)
}

async function tsh(args: string[]): Promise<string> {
  const t = (await getConfig()).teleport
  return tshWith({ tshPath: t.tshPath.value, identityFile: t.identityFile.value, proxy: t.proxy.value }, args)
}

/**
 * Fleet inventory from Teleport.
 *
 * A node present here is currently heartbeating, so `enrolled` is a real liveness
 * signal. It says nothing about whether the host ships metrics - those are two
 * different things, and conflating them is exactly how a host stayed invisible for
 * four days while looking fine.
 */
export async function getInventory(): Promise<Host[]> {
  await requireUser()
  const out = await tsh(['ls', '--format=json'])
  let raw: TeleportNodeRaw[]
  try {
    raw = JSON.parse(out)
  } catch {
    throw new SourceError('teleport', 'tsh returned output that is not JSON.')
  }
  return raw.map((n) => {
    const l = n.metadata.labels ?? {}
    return {
      id: n.metadata.name,
      hostname: n.spec.hostname,
      teleportName: l['dynamic/server'] ?? n.spec.hostname,
      addr: n.spec.addr || null,
      viaTunnel: !n.spec.addr,
      cloud: l['dynamic/cloud'],
      environment: l['dynamic/environment'],
      product: l['dynamic/product'],
      role: l['dynamic/role'],
      enrolled: true,
      reporting: null, // filled in by the metrics adapter, or left unknown
    } satisfies Host
  })
}
