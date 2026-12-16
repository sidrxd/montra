/**
 * What MONTRA's terminal will run. Pure functions, no I/O, so the rules can be
 * read and tested on their own.
 *
 * The terminal runs `tsh` and nothing else, and only the parts of tsh that act
 * through the person's own Teleport identity on remote servers. Everything that
 * would touch the MONTRA machine itself is refused: its files (scp, identity
 * files, log dirs), its ports (port forwarding, login callback addresses), its
 * processes (--local, -o ProxyCommand, backgrounding) and its trust settings
 * (--insecure). A shell here could read every other user's Teleport
 * certificates and MONTRA's own secrets, so there is no shell.
 *
 * Words are split like a shell would (quotes, backslashes) but nothing is
 * expanded and no shell ever runs: the words become argv for tsh directly.
 */

export type Verdict =
  | { ok: true; argv: string[] }
  | { ok: false; message: string }

/** Split a line into words: single quotes literal, double quotes with \" and \\, backslash escapes outside. */
export function splitWords(line: string): string[] | { error: string } {
  const out: string[] = []
  let cur = ''
  let has = false
  let q: '"' | "'" | null = null
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (q === "'") {
      if (c === "'") q = null
      else cur += c
      continue
    }
    if (q === '"') {
      if (c === '"') q = null
      else if (c === '\\' && (line[i + 1] === '"' || line[i + 1] === '\\')) cur += line[++i]
      else cur += c
      continue
    }
    if (c === "'" || c === '"') { q = c; has = true; continue }
    if (c === '\\' && i + 1 < line.length) { cur += line[++i]; has = true; continue }
    if (c === ' ' || c === '\t') {
      if (has) { out.push(cur); cur = ''; has = false }
      continue
    }
    cur += c
    has = true
  }
  if (q) return { error: 'A quote is not closed.' }
  if (has) out.push(cur)
  return out
}

/** A flag tsh accepts here: whether it takes a value, and its other spellings. */
interface Flag { value: boolean; names: string[] }

const f = (value: boolean, ...names: string[]): Flag => ({ value, names })

// Accepted by every subcommand below.
const COMMON = [f(false, '-d', '--debug', '--no-debug')]

const LOGIN = [
  ...COMMON,
  f(true, '--user'), f(true, '--auth'), f(false, '--headless', '--no-headless'), f(true, '--mfa-mode'),
  f(true, '--ttl'), f(true, '--browser'), f(true, '--request-roles'), f(true, '--request-reason'),
  f(true, '--request-reviewers'), f(true, '--request-id'), f(false, '--skip-version-check', '--no-skip-version-check'),
]

const LS = [
  ...COMMON,
  f(true, '-c', '--cluster'), f(true, '-l', '--login'), f(false, '-v', '--verbose', '--no-verbose'),
  f(true, '-f', '--format'), f(true, '--search'), f(true, '--query'), f(false, '-R', '--all', '--no-all'),
]

const SSH = [
  ...COMMON,
  f(true, '-l', '--login'), f(true, '-p', '--port'), f(true, '-c', '--cluster'),
  f(false, '-t', '--tty', '--no-tty'), f(true, '--reason'), f(true, '--invite'),
  f(false, '--participant-req', '--no-participant-req'), f(true, '--request-reason'), f(true, '--request-mode'),
  f(false, '--disable-access-request', '--no-disable-access-request'), f(false, '--no-resume'),
  f(false, '--relogin', '--no-relogin'), f(false, '--enable-escape-sequences', '--no-enable-escape-sequences'),
  f(true, '--mfa-mode'), f(false, '--headless', '--no-headless'),
]

const STATUS = [...COMMON, f(true, '-f', '--format')]

/** Refused with a reason, because each one reaches the MONTRA machine itself. */
const REASONS: Record<string, string> = {
  '-i': 'Identity files would read files on the MONTRA machine. Sign in with tsh login instead.',
  '--identity': 'Identity files would read files on the MONTRA machine. Sign in with tsh login instead.',
  '--proxy': 'MONTRA sets the Teleport proxy itself, from Settings.',
  '-L': 'Port forwarding would open ports on the MONTRA machine.',
  '--forward': 'Port forwarding would open ports on the MONTRA machine.',
  '-D': 'Port forwarding would open ports on the MONTRA machine.',
  '--dynamic-forward': 'Port forwarding would open ports on the MONTRA machine.',
  '-R': 'Port forwarding is not available here.',
  '--remote-forward': 'Port forwarding is not available here.',
  '-N': 'Without a remote command this is only useful for port forwarding, which is not available here.',
  '--no-remote-exec': 'Without a remote command this is only useful for port forwarding, which is not available here.',
  '--local': 'That would run the command on the MONTRA machine, not the server.',
  '-o': 'OpenSSH options can run programs on the MONTRA machine.',
  '--option': 'OpenSSH options can run programs on the MONTRA machine.',
  '-A': 'Agent forwarding is not available here.',
  '--forward-agent': 'Agent forwarding is not available here.',
  '-X': 'X11 forwarding is not available here.',
  '-Y': 'X11 forwarding is not available here.',
  '-J': 'Jump hosts are not available here.',
  '--jumphost': 'Jump hosts are not available here.',
  '--insecure': 'Skipping certificate checks is not allowed.',
  '--log-dir': 'That would write files on the MONTRA machine.',
  '-f': 'Backgrounding a session is not available here.',
  '--fork-after-authentication': 'Backgrounding a session is not available here.',
  '--bind-addr': 'That would open a port on the MONTRA machine.',
  '--callback': 'That changes where Teleport sends your sign-in.',
  '--out': 'That would write an identity file on the MONTRA machine.',
  '-k': 'Adding keys to an agent is not available here.',
  '--add-keys-to-agent': 'Adding keys to an agent is not available here.',
}

const SUBCOMMANDS = ['login', 'logout', 'status', 'ls', 'ssh', 'version'] as const

export const ALLOWED_SUMMARY = SUBCOMMANDS.join(', ')

const TARGET = /^([a-z_][a-z0-9_.-]{0,31}@)?[A-Za-z0-9][A-Za-z0-9._:-]{0,252}$/
const LS_FILTER = /^[A-Za-z0-9_./-]+=[A-Za-z0-9_.,:/-]*$/
const CLUSTER = /^[A-Za-z0-9.-]{1,253}$/

function refuse(message: string): Verdict { return { ok: false, message } }

/**
 * Check every flag against the subcommand's own list, so -f is a format for ls
 * but refused for ssh, where it backgrounds the session. With `interspersed`,
 * flags may come after positional words (as tsh allows for ls and login);
 * without it, the first positional ends the flags (ssh: the server, then the
 * remote command, whose words are never read as flags).
 */
function takeFlags(words: string[], start: number, allowed: Flag[], interspersed: boolean): { flags: string[]; positionals: string[] } | Verdict {
  const flags: string[] = []
  const positionals: string[] = []
  for (let i = start; i < words.length; i++) {
    const w = words[i]
    if (w === '--') { positionals.push(...words.slice(i + 1)); break }
    if (!w.startsWith('-') || w === '-') {
      if (!interspersed) { positionals.push(...words.slice(i)); break }
      positionals.push(w)
      continue
    }
    const name = w.includes('=') ? w.slice(0, w.indexOf('=')) : w
    const spec = allowed.find((a) => a.names.includes(name))
    if (!spec) {
      const why = REASONS[name]
      return refuse(why ? `${name}: ${why}` : `${name} is not allowed in MONTRA’s terminal. Type help for what is.`)
    }
    flags.push(w)
    if (spec.value && !w.includes('=')) {
      if (i + 1 >= words.length) return refuse(`${name} needs a value.`)
      flags.push(words[++i])
    }
  }
  return { flags, positionals }
}

/**
 * Turn the words someone typed into argv for tsh, or say why not. A leading
 * `tsh` is optional. `proxy` is added to `login` and nowhere else; the other
 * commands find it in the session's own Teleport profile.
 */
export function checkCommand(input: string[], proxy: string): Verdict {
  const words = input[0] === 'tsh' ? input.slice(1) : input
  if (words.length === 0) return refuse('Which tsh command? Type help for the list.')
  const sub = words[0]
  if (!(SUBCOMMANDS as readonly string[]).includes(sub)) {
    if (sub === 'scp') return refuse('tsh scp is not available: it would read and write files on the MONTRA machine.')
    return refuse(`tsh ${sub} is not available here. Allowed: ${ALLOWED_SUMMARY}.`)
  }

  const allowed = { login: LOGIN, logout: COMMON, status: STATUS, ls: LS, ssh: SSH, version: COMMON }[sub as (typeof SUBCOMMANDS)[number]]
  const taken = takeFlags(words, 1, allowed, sub !== 'ssh')
  if ('ok' in taken) return taken
  const rest = taken.positionals

  switch (sub) {
    case 'login': {
      if (!proxy) return refuse('Set the Teleport proxy first, under Settings, Connections, Teleport.')
      if (rest.length > 1 || (rest[0] && !CLUSTER.test(rest[0]))) return refuse('tsh login takes at most a cluster name after its flags.')
      return { ok: true, argv: ['login', `--proxy=${proxy}`, ...taken.flags, ...rest] }
    }
    case 'logout':
    case 'status':
    case 'version':
      if (rest.length) return refuse(`tsh ${sub} takes no arguments here.`)
      return { ok: true, argv: [sub, ...taken.flags] }
    case 'ls': {
      const bad = rest.find((r) => !LS_FILTER.test(r))
      if (bad) return refuse(`${bad}: tsh ls filters look like env=prod.`)
      return { ok: true, argv: ['ls', ...taken.flags, ...rest] }
    }
    case 'ssh': {
      const [target, ...command] = rest
      if (!target) return refuse('Which server? For example: tsh ssh ops@grafana-1')
      if (!TARGET.test(target)) return refuse(`${target} does not look like [login@]server.`)
      // `--` ends tsh's flag parsing, so everything after the server is the
      // remote command, even words that look like flags.
      return { ok: true, argv: ['ssh', ...taken.flags, '--', target, ...command] }
    }
  }
  return refuse('Not available.')
}
