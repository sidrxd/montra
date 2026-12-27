import { getCurrentUser } from '@/lib/auth/dal'
import { findUser } from '@/lib/auth/users'
import { getConfig } from '@/lib/config'
import { TERMINAL_ROLE, terminalGate } from '@/lib/terminal/gate'
import { resolveTsh } from '@/lib/terminal/sessions'
import { openTeleportHome, teleportStatus } from '@/lib/terminal/teleport-home'
import { start, PLAN } from '@/lib/analysis/run'
import { recent, inFlight, summarise } from '@/lib/analysis/store'
import type { AnalysisKind } from '@/lib/analysis/types'

/**
 * Starting an analysis, and listing recent ones.
 *
 * Starting one is gated exactly as the terminal is — a signed-in admin, from
 * this site, with an Origin that matches. An analysis runs commands on fleet
 * hosts, so it carries the terminal's role rather than a weaker one; anything
 * that can run a command should need the same permission as the thing people
 * already know runs commands. Reading history needs only a session, because the
 * dashboard is an operations tool and a past run is a fact about the estate.
 */

const HOST = /^[A-Za-z0-9][A-Za-z0-9._-]{0,252}$/
const LOGIN = /^[a-z_][a-z0-9_.-]{0,31}$/
const KINDS: AnalysisKind[] = ['triage', 'incident', 'security', 'capacity']

/** One at a time per operator, and a hard ceiling overall. */
const MAX_IN_FLIGHT = 3

/** Admins only: a summary carries the question asked and the first line of the answer. */
export async function GET() {
  const user = await getCurrentUser()
  if (!user) return Response.json({ error: 'Sign in to MONTRA first.' }, { status: 401 })
  if (user.role !== TERMINAL_ROLE) return Response.json({ error: 'Only an admin can read analyses.' }, { status: 403 })
  return Response.json({ runs: recent(), inFlight: inFlight() }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(req: Request) {
  const gate = await terminalGate(req, true)
  if (gate instanceof Response) return gate

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>

  const kind = KINDS.includes(body.kind as AnalysisKind) ? (body.kind as AnalysisKind) : null
  if (!kind) return Response.json({ error: `Which analysis? One of: ${KINDS.join(', ')}.` }, { status: 400 })

  const target = typeof body.target === 'string' ? body.target.trim() : ''
  if (!HOST.test(target)) {
    return Response.json({ error: 'Which host? Pick one from the list, or type its Teleport name.' }, { status: 400 })
  }

  const login = typeof body.login === 'string' && body.login ? body.login.trim() : 'ops'
  if (!LOGIN.test(login)) return Response.json({ error: `${login} does not look like a login.` }, { status: 400 })

  // The only operator text that reaches a remote command line. It crosses as
  // base64 (see exec.ts); the cap is here so a pasted logfile cannot become a
  // multi-megabyte prompt and a surprise bill.
  const question = typeof body.question === 'string' ? body.question.slice(0, 2_000) : ''

  if (inFlight() >= MAX_IN_FLIGHT) {
    return Response.json(
      { error: `${MAX_IN_FLIGHT} analyses are already running. Each one spends model credit against a gateway with no quota of its own, so they are queued by hand rather than piling up. Wait for one to finish.` },
      { status: 429 },
    )
  }

  // Whose Teleport sign-in will do the work.
  //
  // Not MONTRA's. Its own identity is the `montra-inventory` bot, which holds
  // every node label and no logins, so on the live server it can list all
  // hosts and SSH to none of them. Analysis borrows the admin's own
  // certificates, the same folder the terminal uses — so a run is attributable
  // to a person and can reach exactly what that person's roles allow.
  const account = findUser(gate.user.username)
  if (!account) return Response.json({ error: 'Sign in to MONTRA first.' }, { status: 401 })

  const { teleport } = await getConfig()
  const tshPath = resolveTsh(teleport.tshPath.value)
  if (!tshPath) {
    return Response.json({ error: 'tsh is not installed on the MONTRA server, or TSH_PATH points nowhere.' }, { status: 500 })
  }
  const home = openTeleportHome(account.username, account.sessionVersion)

  // Checked up front rather than discovered source by source. Without it every
  // collector fails separately and the page fills with "could not read",
  // which looks like a broken fleet instead of a missing sign-in.
  const signedIn = await teleportStatus(tshPath, home)
  if (!signedIn) {
    return Response.json(
      {
        error:
          'Sign in to Teleport first: open the Terminal and run tsh login --user=<you>. An analysis runs on fleet hosts as you, ' +
          'not as MONTRA, so it needs your own Teleport session. It lasts the day.',
      },
      { status: 409 },
    )
  }

  const run = start({
    kind,
    target,
    login,
    question,
    owner: gate.user.username,
    operator: { username: account.username, home },
    allowTrivyContainer: body.allowTrivyContainer === true,
    evidenceOnly: body.evidenceOnly === true,
  })

  return Response.json({ id: run.id, run: summarise(run), plan: PLAN[kind] }, { status: 201 })
}
