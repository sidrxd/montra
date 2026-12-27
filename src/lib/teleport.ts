import 'server-only'
import { execFile } from 'node:child_process'
import path from 'node:path'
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
  /** Whatever the command printed before it failed, for callers that can still use it. */
  stdout?: string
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
  /**
   * An operator's own Teleport folder, from the terminal's per-account store.
   * When set, tsh runs as that person instead of as MONTRA.
   *
   * This exists because MONTRA's own identity deliberately cannot SSH: the
   * `montra-inventory` bot is created with every node label and no logins, so
   * it can list the fleet and reach none of it. Anything that must actually run
   * a command on a host therefore has to borrow the signed-in admin's own
   * Teleport certificates, which is what the terminal has always done.
   */
  home?: string
}

/**
 * Why a command run as an operator failed, in words that say what to do next.
 *
 * Never read from the error's message: it also holds the whole command line, and
 * matching on that misled: the host-facts command contains the word
 * "login", so every failure of it was reported as an expired sign-in.
 */
function operatorProblem(e: unknown, timeoutMs: number): string {
  const { stdout = '', stderr = '', killed = false, code } = e as { stdout?: string; stderr?: string; killed?: boolean; code?: unknown }
  const denied = /access denied to (\S+) connecting to (\S+)/i.exec(stderr)
  if (denied) return `Teleport refused the login ${denied[1]} on ${denied[2]}: your roles do not allow it there.`
  // Teleport reports a missing account on stdout, where the host's own output would be.
  const missing = /^Failed to launch: user: unknown user (\S+?)\.?\s*$/im.exec(`${stdout}\n${stderr}`)
  if (missing) return `This host has no account called ${missing[1]}. Change Login to one it has, such as ubuntu.`
  if (/not logged in|profile expired|cert(ificate)? has expired|no proxy address/i.test(stderr)) {
    return 'Your Teleport sign-in has expired. Open the Terminal, run tsh login --user=<you>, then start this again.'
  }
  if (killed) return `It was still running after ${Math.round(timeoutMs / 1000)} seconds, so it was stopped.`
  const lines = stderr.split('\n').map((l) => l.trim()).filter(Boolean)
  const said = lines.filter((l) => !/^ERROR: Process exited with status/.test(l)).pop() ?? lines.pop()
  return said ? said.slice(0, 200) : `The command failed${typeof code === 'number' ? ` with exit status ${code}` : ''}.`
}

/**
 * Run tsh with the connection Settings describe. Exported for the Settings
 * page's connection test, which passes values that are not saved yet.
 *
 * `timeoutMs` defaults to the 25s that suits inventory and connection tests.
 * Analysis passes a much larger value: a HolmesGPT run or a Trivy scan takes
 * minutes, and at 25s every one of them would be killed and reported as a
 * network problem.
 */
export async function tshWith(access: TeleportAccess, args: string[], timeoutMs = 25_000, input?: string): Promise<string> {
  // An operator's sign-in and MONTRA's own identity are mutually exclusive.
  // With `home` set there is no -i and no --proxy: the person's profile already
  // knows its cluster, exactly as in the terminal. The environment is built
  // from nothing rather than inherited, because the live server sets
  // TELEPORT_PROXY and TELEPORT_IDENTITY_FILE for MONTRA itself — inheriting
  // those would silently send the command back through the bot that cannot SSH,
  // and the failure would look like the host's fault.
  const asOperator = Boolean(access.home)
  const ident = asOperator
    ? []
    : access.identityFile
      ? ['-i', access.identityFile, ...(access.proxy ? ['--proxy', access.proxy] : [])]
      : []

  let env: NodeJS.ProcessEnv | undefined
  if (access.home) {
    const bare: Record<string, string> = {
      TELEPORT_HOME: path.join(access.home, '.tsh'),
      HOME: access.home,
      USERPROFILE: access.home,
    }
    for (const k of ['PATH', 'SystemRoot']) {
      const v = process.env[k]
      if (v) bare[k] = v
    }
    env = bare as NodeJS.ProcessEnv
  }

  let lastErr = ''
  for (const bin of [access.tshPath, ...TSH_FALLBACKS]) {
    try {
      const started = run(bin, [...ident, ...args], {
        timeout: timeoutMs,
        maxBuffer: 32 * 1024 * 1024,
        ...(env ? { env } : {}),
      })
      if (input != null) started.child.stdin?.end(input)
      return (await started).stdout
    } catch (e) {
      if (asOperator && (e as { code?: unknown }).code !== 'ENOENT') {
        const failed = new SourceError('teleport', operatorProblem(e, timeoutMs))
        failed.stdout = (e as { stdout?: string }).stdout
        throw failed
      }
      const msg = e instanceof Error ? e.message : String(e)
      lastErr = msg
      // Only try the next candidate when the binary itself is missing.
      if (!/ENOENT|not found|not recognized/i.test(msg)) break
    }
  }
  if (!asOperator && access.identityFile && /no such file|cannot find|ENOENT.*identity|failed to (read|load|parse) identity/i.test(lastErr)) {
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
  return readInventory()
}

/** The same list for MONTRA's own background work, where nobody is signed in. Never for a page or a route. */
export async function readInventory(): Promise<Host[]> {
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
