import 'server-only'
import { spawn, type IPty } from '@lydell/node-pty'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { appendLine } from '../store'
import { checkCommand, splitWords } from './policy'

/**
 * Terminal sessions: a small line editor that only ever starts tsh, then hands
 * the keyboard to that tsh process until it exits.
 *
 * Each session has its own private folder as HOME and temp, deleted when it
 * ends. TELEPORT_HOME is the account's own folder (teleport-home.ts), shared by
 * that account's terminals and nobody else's, so an admin signs in to Teleport
 * once a day rather than per terminal. The environment is clean: the server's
 * own Teleport settings (TELEPORT_IDENTITY_FILE for MONTRA's inventory bot,
 * TELEPORT_PROXY) never leak in, so nobody can act as the bot.
 *
 * Sessions live in this server process. A restart ends them all.
 */

const IDLE_MS = 30 * 60_000
const MAX_AGE_MS = 12 * 3600_000
const ATTACH_GRACE_MS = 30_000
const PER_USER = 3
const TOTAL = 12
const BACKLOG_MAX = 256 * 1024
const LINE_MAX = 2000

export type TermEvent =
  | { type: 'data'; data: string }
  | { type: 'end'; reason: string }
  | { type: 'teleport-user'; user: string }

type Sink = (e: TermEvent) => void

interface Session {
  id: string
  owner: string
  ip: string
  dir: string
  teleportHome: string
  tshPath: string
  proxy: string
  cols: number
  rows: number
  pty: IPty | null
  sink: Sink | null
  attached: boolean
  backlog: string[]
  backlogBytes: number
  line: string
  cursor: number
  history: string[]
  histIdx: number
  esc: string
  lastChar: string
  then?: string
  started: number
  lastInput: number
  ended: boolean
}

const g = globalThis as unknown as { __montraTerminal?: { sessions: Map<string, Session>; root: string; sweeper: ReturnType<typeof setInterval> } }

function state() {
  if (g.__montraTerminal) return g.__montraTerminal
  const tmp = os.tmpdir()
  // Folders left by a MONTRA process that died without cleaning up.
  for (const name of readdirSync(tmp)) {
    const m = /^montra-terminal-(\d+)$/.exec(name)
    if (!m || Number(m[1]) === process.pid) continue
    let alive = true
    try { process.kill(Number(m[1]), 0) } catch { alive = false }
    if (!alive) rmSync(/* turbopackIgnore: true */ path.join(tmp, name), { recursive: true, force: true })
  }
  const root = path.join(tmp, `montra-terminal-${process.pid}`)
  mkdirSync(/* turbopackIgnore: true */ root, { recursive: true, mode: 0o700 })
  const sessions = new Map<string, Session>()
  const sweeper = setInterval(() => {
    const now = Date.now()
    for (const s of sessions.values()) {
      if (!s.attached && now - s.started > ATTACH_GRACE_MS) end(s, 'The page never connected.')
      else if (now - s.lastInput > IDLE_MS) end(s, 'Closed after 30 minutes without input.')
      else if (now - s.started > MAX_AGE_MS) end(s, 'Closed after 12 hours.')
    }
  }, 30_000)
  sweeper.unref?.()
  process.once('exit', () => { for (const s of sessions.values()) end(s, 'MONTRA stopped.') })
  g.__montraTerminal = { sessions, root, sweeper }
  return g.__montraTerminal
}

function audit(s: Session, event: string, extra: Record<string, unknown> = {}) {
  try {
    appendLine('audit.log', JSON.stringify({ t: new Date().toISOString(), event, user: s.owner, ip: s.ip, session: s.id.slice(0, 8), ...extra }))
  } catch { /* the audit log must never take a session down */ }
}

/** Only what tsh needs; nothing from MONTRA's own environment that could change whose identity it uses. */
function cleanEnv(dir: string, teleportHome: string): Record<string, string> {
  const keep = process.platform === 'win32'
    ? ['SystemRoot', 'SystemDrive', 'windir', 'ComSpec', 'PATHEXT', 'PATH', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE']
    : ['PATH', 'LANG', 'LC_ALL', 'TZ']
  const env: Record<string, string> = {}
  for (const k of keep) { const v = process.env[k]; if (v) env[k] = v }
  Object.assign(env, {
    HOME: dir, USERPROFILE: dir, TELEPORT_HOME: path.join(teleportHome, '.tsh'),
    TEMP: dir, TMP: dir, TMPDIR: dir, TERM: 'xterm-256color', COLORTERM: 'truecolor',
  })
  if (process.platform === 'win32') {
    env.APPDATA = path.join(dir, 'AppData', 'Roaming')
    env.LOCALAPPDATA = path.join(dir, 'AppData', 'Local')
  }
  return env
}

/** The tsh to run: the configured path if it exists, else the usual places, else the PATH. */
export function resolveTsh(configured: string): string | null {
  const candidates = [configured, 'C:/Program Files/Teleport Connect/resources/bin/tsh.exe', '/usr/local/bin/tsh', '/usr/bin/tsh']
  for (const c of candidates) {
    if (c && (c.includes('/') || c.includes('\\')) && existsSync(/* turbopackIgnore: true */ c)) return c
  }
  const exe = process.platform === 'win32' ? 'tsh.exe' : 'tsh'
  for (const d of (process.env.PATH ?? '').split(path.delimiter)) {
    const p = path.join(d, exe)
    if (d && existsSync(/* turbopackIgnore: true */ p)) return p
  }
  return null
}

const BLUE = '\x1b[38;2;106;166;255m'
const DIM = '\x1b[2m'
const RED = '\x1b[38;2;229;96;77m'
const GREEN = '\x1b[38;2;92;184;127m'
const OFF = '\x1b[0m'
const PROMPT = `${BLUE}montra${OFF} ${DIM}$${OFF} `

const HELP = [
  `${BLUE}MONTRA terminal${OFF}: tsh only, as you. Nothing else runs here.`,
  '',
  `  tsh login --user=<you>     sign in to Teleport ${DIM}(on a server, add --headless)${OFF}`,
  '  tsh status                 who you are signed in as, and until when',
  `  tsh ls                     servers your roles reach ${DIM}(filters: env=prod, --search=name)${OFF}`,
  '  tsh ssh <login>@<server>   a shell on that server',
  '  tsh logout                 forget your Teleport sign-in now',
  '  help, clear, exit',
  '',
  `${DIM}"tsh" is optional. Not available: scp, port forwarding, identity files, kube, db.${OFF}`,
  `${DIM}Your Teleport sign-in is kept for you until Teleport expires it, you run tsh logout,${OFF}`,
  `${DIM}or you sign out of MONTRA. Nobody else's terminal can use it.${OFF}`,
].join('\r\n')

// For a phone-width terminal: each command on its own line, its meaning under it.
const HELP_NARROW = [
  `${BLUE}MONTRA terminal${OFF}`,
  `${DIM}tsh only, as you.${OFF}`,
  '',
  'tsh login --user=<you>',
  `  ${DIM}sign in to Teleport${OFF}`,
  'tsh status',
  `  ${DIM}who you are signed in as${OFF}`,
  'tsh ls',
  `  ${DIM}servers your roles reach${OFF}`,
  'tsh ssh <login>@<server>',
  `  ${DIM}a shell on that server${OFF}`,
  'tsh logout',
  'help, clear, exit',
  '',
  `${DIM}Your sign-in is kept until it expires,${OFF}`,
  `${DIM}you run tsh logout or sign out of MONTRA.${OFF}`,
].join('\r\n')

const helpFor = (cols: number) => (cols < 72 ? HELP_NARROW : HELP)

function emit(s: Session, data: string) {
  if (!data) return
  s.lastChar = data[data.length - 1]
  if (s.sink) { s.sink({ type: 'data', data }); return }
  s.backlog.push(data)
  s.backlogBytes += data.length
  if (s.backlogBytes > BACKLOG_MAX) end(s, 'Too much output while the page was not connected.')
}

function redraw(s: Session) {
  const back = s.line.length - s.cursor
  emit(s, `\r\x1b[2K${PROMPT}${s.line}${back > 0 ? `\x1b[${back}D` : ''}`)
}

function prompt(s: Session) {
  if (s.lastChar && s.lastChar !== '\n') emit(s, '\r\n')
  s.histIdx = s.history.length
  redraw(s)
}

export function createSession(input: {
  owner: string; ip: string; cols: number; rows: number; tshPath: string; proxy: string
  teleportHome: string; signedIn: { user: string; minutesLeft: number } | null
  teleportUser?: string; then?: string
}): { id: string } | { error: string } {
  const st = state()
  const live = [...st.sessions.values()]
  if (live.filter((s) => s.owner === input.owner).length >= PER_USER) return { error: `You already have ${PER_USER} terminals open. Close one first.` }
  if (live.length >= TOTAL) return { error: 'MONTRA has as many terminals open as it allows. Try again shortly.' }

  const id = randomBytes(16).toString('hex')
  const dir = path.join(st.root, id)
  mkdirSync(/* turbopackIgnore: true */ path.join(dir, '.tsh'), { recursive: true, mode: 0o700 })
  const now = Date.now()
  const s: Session = {
    id, owner: input.owner, ip: input.ip, dir, teleportHome: input.teleportHome, tshPath: input.tshPath, proxy: input.proxy,
    cols: input.cols, rows: input.rows, pty: null, sink: null, attached: false, backlog: [], backlogBytes: 0,
    line: '', cursor: 0, history: [], histIdx: 0, esc: '', lastChar: '\n', then: input.then,
    started: now, lastInput: now, ended: false,
  }
  st.sessions.set(id, s)
  audit(s, 'terminal.start')

  emit(s, `${helpFor(s.cols)}\r\n\r\n`)
  if (input.signedIn) {
    // Already signed in today: go straight to what the page asked for, if anything.
    const h = Math.floor(input.signedIn.minutesLeft / 60)
    const m = input.signedIn.minutesLeft % 60
    emit(s, `${GREEN}Signed in to Teleport as ${input.signedIn.user}${OFF}${DIM}, for ${h ? `${h} h ` : ''}${m} min more.${OFF}\r\n`)
    s.line = s.then ?? ''
    s.then = undefined
  } else {
    s.line = `tsh login --user=${input.teleportUser ?? ''}`
  }
  s.cursor = s.line.length
  redraw(s)
  return { id }
}

function find(id: string, owner: string): Session | null {
  const s = state().sessions.get(id)
  return s && s.owner === owner && !s.ended ? s : null
}

/** Connect the page's output stream. One at a time: a second tab cannot take over a session. */
export function attach(id: string, owner: string, sink: Sink): { ok: true } | { error: string; status: number } {
  const s = find(id, owner)
  if (!s) return { error: 'That terminal session has ended.', status: 404 }
  if (s.sink) return { error: 'That terminal is already open in another tab.', status: 409 }
  s.sink = sink
  s.attached = true
  for (const chunk of s.backlog) sink({ type: 'data', data: chunk })
  s.backlog = []
  s.backlogBytes = 0
  return { ok: true }
}

export function resize(id: string, owner: string, cols: number, rows: number) {
  const s = find(id, owner)
  if (!s) return false
  s.cols = cols
  s.rows = rows
  try { s.pty?.resize(cols, rows) } catch { /* the process may have just exited */ }
  return true
}

/** End every terminal an account has open: on sign-out, password change or removal. */
export function endSessionsOf(owner: string, reason: string) {
  for (const s of state().sessions.values()) if (s.owner === owner) end(s, reason)
}

export function endSession(id: string, owner: string, reason: string) {
  const s = find(id, owner)
  if (s) end(s, reason)
}

function end(s: Session, reason: string) {
  if (s.ended) return
  s.ended = true
  try { s.pty?.kill() } catch { /* already gone */ }
  s.pty = null
  try { s.sink?.({ type: 'end', reason }) } catch { /* stream already closed */ }
  s.sink = null
  state().sessions.delete(s.id)
  audit(s, 'terminal.end', { reason, seconds: Math.round((Date.now() - s.started) / 1000) })
  const wipe = (tries: number) => {
    try {
      rmSync(/* turbopackIgnore: true */ s.dir, { recursive: true, force: true })
    } catch {
      // On Windows the process can hold its files for a moment after it is killed.
      if (tries > 0) setTimeout(() => wipe(tries - 1), 500)
    }
  }
  wipe(6)
}

/** Keystrokes from the page. In a tsh process they go straight to it; otherwise the line editor takes them. */
export function input(id: string, owner: string, data: string): boolean {
  const s = find(id, owner)
  if (!s) return false
  s.lastInput = Date.now()
  if (s.pty) { s.pty.write(data); return true }
  edit(s, data)
  return true
}

function edit(s: Session, data: string) {
  let changed = false
  for (let i = 0; i < data.length; i++) {
    const c = data[i]
    if (s.pty) { s.pty.write(data.slice(i)); return } // a command started mid-paste: the rest is its input
    if (s.esc) {
      s.esc += c
      const done = (s.esc.length === 2 && c !== '[' && c !== 'O') || (s.esc.length > 2 && /[@-~]/.test(c))
      // Long enough for any cursor report (ESC[123;456R); anything longer is dropped.
      if (!done && s.esc.length < 16) continue
      changed = escape(s, s.esc) || changed
      s.esc = ''
      continue
    }
    switch (c) {
      case '\x1b': s.esc = c; break
      // Echo what arrived in the same batch first (a paste, or fast typing), then run it.
      case '\r': if (changed) redraw(s); execute(s); changed = false; break
      case '\n': break
      case '\x7f': case '\b':
        if (s.cursor > 0) { s.line = s.line.slice(0, s.cursor - 1) + s.line.slice(s.cursor); s.cursor--; changed = true }
        break
      case '\x03': emit(s, '^C\r\n'); s.line = ''; s.cursor = 0; s.then = undefined; prompt(s); changed = false; break
      case '\x04':
        if (!s.line) { emit(s, '\r\n'); end(s, 'You ended the session.'); return }
        s.line = s.line.slice(0, s.cursor) + s.line.slice(s.cursor + 1); changed = true
        break
      case '\x0c': emit(s, '\x1b[2J\x1b[3J\x1b[H'); changed = true; break
      case '\x01': s.cursor = 0; changed = true; break
      case '\x05': s.cursor = s.line.length; changed = true; break
      case '\x15': s.line = s.line.slice(s.cursor); s.cursor = 0; changed = true; break
      case '\x0b': s.line = s.line.slice(0, s.cursor); changed = true; break
      case '\x17': {
        const left = s.line.slice(0, s.cursor).replace(/\S+\s*$/, '')
        s.line = left + s.line.slice(s.cursor); s.cursor = left.length; changed = true
        break
      }
      default:
        if (c >= ' ' && s.line.length < LINE_MAX) {
          s.line = s.line.slice(0, s.cursor) + c + s.line.slice(s.cursor); s.cursor++; changed = true
        }
    }
  }
  if (changed) redraw(s)
}

function escape(s: Session, seq: string): boolean {
  const key = seq.slice(1)
  if (key === '[A' || key === 'OA') {
    if (s.histIdx > 0) { s.histIdx--; s.line = s.history[s.histIdx]; s.cursor = s.line.length }
    return true
  }
  if (key === '[B' || key === 'OB') {
    if (s.histIdx < s.history.length) { s.histIdx++; s.line = s.history[s.histIdx] ?? ''; s.cursor = s.line.length }
    return true
  }
  if (key === '[C' || key === 'OC') { s.cursor = Math.min(s.line.length, s.cursor + 1); return true }
  if (key === '[D' || key === 'OD') { s.cursor = Math.max(0, s.cursor - 1); return true }
  if (key === '[H' || key === 'OH' || key === '[1~') { s.cursor = 0; return true }
  if (key === '[F' || key === 'OF' || key === '[4~') { s.cursor = s.line.length; return true }
  if (key === '[3~') { s.line = s.line.slice(0, s.cursor) + s.line.slice(s.cursor + 1); return true }
  return false
}

function execute(s: Session) {
  const raw = s.line.trim()
  s.line = ''
  s.cursor = 0
  emit(s, '\r\n')
  if (!raw) { prompt(s); return }
  if (s.history[s.history.length - 1] !== raw) s.history.push(raw)

  const words = splitWords(raw)
  if (!Array.isArray(words)) { emit(s, `${RED}${words.error}${OFF}\r\n`); prompt(s); return }
  const first = words[0] === 'tsh' && words.length > 1 ? words[1] : words[0]
  if (first === 'help') { emit(s, `${helpFor(s.cols)}\r\n`); prompt(s); return }
  if (first === 'clear') { emit(s, '\x1b[2J\x1b[3J\x1b[H'); s.lastChar = '\n'; prompt(s); return }
  if (first === 'exit' || first === 'quit') { end(s, 'You ended the session.'); return }

  const v = checkCommand(words, s.proxy)
  if (!v.ok) { emit(s, `${RED}${v.message}${OFF}\r\n`); prompt(s); return }
  audit(s, 'terminal.command', { argv: v.argv })
  run(s, v.argv)
}

function run(s: Session, argv: string[]) {
  let p: IPty
  try {
    p = spawn(s.tshPath, argv, {
      name: 'xterm-256color', cols: s.cols, rows: s.rows, cwd: s.dir, env: cleanEnv(s.dir, s.teleportHome),
      // Windows' ConPTY otherwise clears the screen each time a process starts.
      // With this it asks where the cursor is (the page's terminal answers) and carries on from there.
      conptyInheritCursor: process.platform === 'win32',
    })
  } catch {
    emit(s, `${RED}tsh could not be started on the MONTRA server.${OFF}\r\n`)
    prompt(s)
    return
  }
  s.pty = p
  p.onData((d) => emit(s, d))
  p.onExit(({ exitCode }) => {
    if (s.ended || s.pty !== p) return
    // ConPTY can deliver the last output just after the exit; give it a moment.
    setTimeout(() => {
      if (s.ended) return
      s.pty = null
      emit(s, '\x1b[?25h')
      if (exitCode !== 0) emit(s, `${s.lastChar === '\n' ? '' : '\r\n'}${DIM}(tsh exited with ${exitCode})${OFF}`)
      if (argv[0] === 'login' && exitCode === 0) {
        const u = argv.find((a) => a.startsWith('--user='))?.slice(7) ?? (argv.includes('--user') ? argv[argv.indexOf('--user') + 1] : '')
        if (u) s.sink?.({ type: 'teleport-user', user: u })
        if (s.then) { s.line = s.then; s.cursor = s.line.length; s.then = undefined }
      }
      prompt(s)
    }, 60)
  })
}
