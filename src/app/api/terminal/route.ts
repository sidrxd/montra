import { getConfig } from '@/lib/config'
import { clampInt, terminalGate } from '@/lib/terminal/gate'
import { createSession, resolveTsh } from '@/lib/terminal/sessions'
import { openTeleportHome, teleportStatus } from '@/lib/terminal/teleport-home'
import { findUser } from '@/lib/auth/users'

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,252}$/
const LOGIN = /^[a-z_][a-z0-9_.-]{0,31}$/
const TELEPORT_USER = /^[A-Za-z0-9._@+-]{1,128}$/

/** Open a terminal session. Returns its id; the page then streams it. */
export async function POST(req: Request) {
  const gate = await terminalGate(req, true)
  if (gate instanceof Response) return gate

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const { teleport } = await getConfig()
  if (!teleport.proxy.value) {
    return Response.json({ error: 'Set the Teleport proxy first, under Settings, Connections, Teleport.' }, { status: 409 })
  }
  const tshPath = resolveTsh(teleport.tshPath.value)
  if (!tshPath) return Response.json({ error: 'tsh is not installed on the MONTRA server, or TSH_PATH points nowhere.' }, { status: 500 })

  const host = typeof body.host === 'string' && NAME.test(body.host) ? body.host : ''
  const login = typeof body.login === 'string' && LOGIN.test(body.login) ? body.login : ''
  const teleportUser = typeof body.teleportUser === 'string' && TELEPORT_USER.test(body.teleportUser) ? body.teleportUser : ''
  const account = findUser(gate.user.username)
  if (!account) return Response.json({ error: 'Sign in to MONTRA first.' }, { status: 401 })
  const teleportHome = openTeleportHome(account.username, account.sessionVersion)
  const signedIn = await teleportStatus(tshPath, teleportHome)

  const r = createSession({
    owner: gate.user.username,
    ip: gate.ip,
    cols: clampInt(body.cols, 20, 400, 100),
    rows: clampInt(body.rows, 5, 200, 30),
    tshPath,
    proxy: teleport.proxy.value,
    teleportHome,
    signedIn,
    teleportUser,
    then: host ? `tsh ssh ${login ? `${login}@` : ''}${host}` : undefined,
  })
  return Response.json(r, { status: 'error' in r ? 429 : 201 })
}
