import 'server-only'
import { readJson, writeJson } from '../store'
import { burnPasswordCheck, hashPassword, passwordProblem, verifyPassword } from './password'

/**
 * Accounts. A handful of engineers, so a JSON file in the data dir is the
 * right size of store: no database to run, back up or secure.
 *
 * Two roles. An admin changes connections and accounts. A viewer reads the
 * dashboards and changes only their own password. The dashboards never change a
 * server. The terminal (admins only) can, but only as the person's own Teleport
 * identity, signed in inside the terminal: MONTRA holds no access of its own.
 */

export type Role = 'admin' | 'operator' | 'viewer'

/** In order of what each may do: a viewer reads; an operator also silences and pauses alerts (on call); an admin does everything. */
export const ROLES: Role[] = ['admin', 'operator', 'viewer']
export const ROLE_WORDS: Record<Role, string> = {
  admin: 'Admin: connections, accounts, alert configuration and the terminal',
  operator: 'Operator: reads, and silences or pauses alerts (on call)',
  viewer: 'Viewer: reads the dashboards',
}

export interface StoredUser {
  username: string
  role: Role
  passwordHash: string
  sessionVersion: number
  createdAt: string
  createdBy: string
  /** Two-step sign-in. The secret is sealed with the server key; recovery codes are kept only as hashes. */
  totp?: { secret: string; enabledAt: string; lastStep: number; recovery: string[] }
  /** A secret shown to its owner but not yet proven with a code. */
  totpPending?: string
}

/** What leaves this module: never the hash. */
export interface Account {
  username: string
  role: Role
  createdAt: string
  createdBy: string
  twoStep: boolean
}

interface UsersFile { version: 1; users: StoredUser[] }

const FILE = 'users.json'

function load(): UsersFile {
  return readJson<UsersFile>(FILE, { version: 1, users: [] })
}

function toAccount(u: StoredUser): Account {
  return { username: u.username, role: u.role, createdAt: u.createdAt, createdBy: u.createdBy, twoStep: Boolean(u.totp) }
}

export function hasUsers(): boolean {
  return load().users.length > 0
}

export function listAccounts(): Account[] {
  return load().users.map(toAccount).sort((a, b) => a.username.localeCompare(b.username))
}

export function findUser(username: string): StoredUser | null {
  return load().users.find((u) => u.username === username) ?? null
}

export function normalizeUsername(raw: unknown): string {
  return String(raw ?? '').trim().toLowerCase()
}

export function usernameProblem(u: string): string | null {
  if (!/^[a-z0-9][a-z0-9._-]{1,31}$/.test(u)) {
    return 'Use 2 to 32 characters: lowercase letters, digits, dot, dash or underscore, starting with a letter or digit.'
  }
  return null
}

export async function createUser(input: { username: string; password: string; role: Role; createdBy: string }, opts?: { onlyIfEmpty?: boolean }) {
  const problem = usernameProblem(input.username) ?? passwordProblem(input.password)
  if (problem) throw new UserError(problem)
  const passwordHash = await hashPassword(input.password)
  // Re-read after the slow hash, so two requests cannot both pass the checks.
  const file = load()
  if (opts?.onlyIfEmpty && file.users.length > 0) throw new UserError('An account already exists. Sign in instead.')
  if (file.users.some((u) => u.username === input.username)) throw new UserError(`There is already an account called ${input.username}.`)
  file.users = [...file.users, {
    username: input.username,
    role: input.role,
    passwordHash,
    sessionVersion: 1,
    createdAt: new Date().toISOString(),
    createdBy: input.createdBy,
  }]
  writeJson(FILE, file)
}

export function removeUser(username: string, by: string) {
  const file = load()
  const target = file.users.find((u) => u.username === username)
  if (!target) throw new UserError(`There is no account called ${username}.`)
  if (username === by) throw new UserError('You cannot remove the account you are signed in with.')
  if (target.role === 'admin' && file.users.filter((u) => u.role === 'admin').length === 1) {
    throw new UserError('This is the last admin. Make another admin first.')
  }
  writeJson(FILE, { ...file, users: file.users.filter((u) => u.username !== username) })
}

/** Change a password and sign that account out everywhere else. Returns the new session version. */
export async function setPassword(username: string, password: string): Promise<number> {
  const problem = passwordProblem(password)
  if (problem) throw new UserError(problem)
  const passwordHash = await hashPassword(password)
  const file = load()
  const u = file.users.find((x) => x.username === username)
  if (!u) throw new UserError(`There is no account called ${username}.`)
  u.passwordHash = passwordHash
  u.sessionVersion += 1
  writeJson(FILE, file)
  return u.sessionVersion
}

/** The account, or null. Takes the same time whether or not the username exists. */
export async function authenticate(username: string, password: string): Promise<StoredUser | null> {
  const u = findUser(username)
  if (!u) {
    await burnPasswordCheck(password)
    return null
  }
  return (await verifyPassword(password, u.passwordHash)) ? u : null
}

/** Change one account in a single synchronous step. Returns the changed account. */
export function patchUser(username: string, fn: (u: StoredUser) => void): StoredUser {
  const file = load()
  const users = file.users.map((u) => ({ ...u }))
  const u = users.find((x) => x.username === username)
  if (!u) throw new UserError(`There is no account called ${username}.`)
  fn(u)
  writeJson(FILE, { ...file, users })
  return u
}

export class UserError extends Error {}
