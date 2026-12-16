'use server'

import { redirect } from 'next/navigation'
import { adminOrReason, getCurrentUser } from './dal'
import { endSession, startSession } from './session'
import { clearFailures, clientAddress, lockedFor, recordFailure } from './throttle'
import { consumeSetupCode, setupCodeMatches } from './setup-code'
import { safeNext } from './token'
import { forgetTeleport } from '../terminal/teleport-home'
import { endSessionsOf } from '../terminal/sessions'
import { passwordProblem } from './password'
import {
  authenticate, createUser, hasUsers, normalizeUsername, removeUser, setPassword, usernameProblem, UserError, type Role,
} from './users'

/** What a form shows after it is sent. Values are echoed back so a refused form keeps what was typed (never passwords). */
export interface FormState {
  error?: string
  ok?: string
  values?: Record<string, string>
}

function tooMany(minutes: number) {
  return `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`
}

export async function signIn(_: FormState, fd: FormData): Promise<FormState> {
  if (!hasUsers()) redirect('/setup')
  const username = normalizeUsername(fd.get('username'))
  const password = String(fd.get('password') ?? '')
  const values = { username }
  const keys = [`login:u:${username}`, `login:ip:${await clientAddress()}`]

  const wait = lockedFor(keys)
  if (wait) return { error: tooMany(wait), values }
  if (!username || !password) return { error: 'Enter your username and password.', values }

  const user = await authenticate(username, password)
  if (!user) {
    recordFailure(keys)
    return { error: 'That username and password do not match an account.', values }
  }
  clearFailures(keys)
  await startSession(user.username, user.sessionVersion)
  redirect(safeNext(fd.get('next')))
}

export async function createFirstAdmin(_: FormState, fd: FormData): Promise<FormState> {
  if (hasUsers()) redirect('/login')
  const username = normalizeUsername(fd.get('username'))
  const password = String(fd.get('password') ?? '')
  const values = { username }
  const keys = [`setup:ip:${await clientAddress()}`]

  const wait = lockedFor(keys)
  if (wait) return { error: tooMany(wait), values }
  if (!setupCodeMatches(String(fd.get('code') ?? ''))) {
    recordFailure(keys)
    return { error: 'That setup code is not right. Copy it from the server log, or from setup-code.txt in the data folder.', values }
  }
  const problem = usernameProblem(username) ?? passwordProblem(password)
  if (problem) return { error: problem, values }
  if (password !== String(fd.get('confirm') ?? '')) return { error: 'The two passwords do not match.', values }

  try {
    await createUser({ username, password, role: 'admin', createdBy: 'setup' }, { onlyIfEmpty: true })
  } catch (e) {
    if (e instanceof UserError) return { error: e.message, values }
    throw e
  }
  consumeSetupCode()
  clearFailures(keys)
  await startSession(username, 1)
  redirect('/settings?welcome=1')
}

/**
 * Clears the cookie, closes this account's terminals and forgets its Teleport
 * sign-in. The button then reloads the page so no signed-in screen stays in memory.
 */
export async function signOut() {
  const me = await getCurrentUser()
  if (me) {
    endSessionsOf(me.username, 'You signed out of MONTRA.')
    forgetTeleport(me.username, 'Signed out of MONTRA.')
  }
  await endSession()
}

export async function changeOwnPassword(_: FormState, fd: FormData): Promise<FormState> {
  const me = await getCurrentUser()
  if (!me) return { error: 'Your session has ended. Sign in again.' }
  const keys = [`pw:u:${me.username}`]
  const wait = lockedFor(keys)
  if (wait) return { error: tooMany(wait) }

  const current = String(fd.get('current') ?? '')
  const next = String(fd.get('password') ?? '')
  if (!(await authenticate(me.username, current))) {
    recordFailure(keys)
    return { error: 'Your current password is not right.' }
  }
  const problem = passwordProblem(next)
  if (problem) return { error: problem }
  if (next !== String(fd.get('confirm') ?? '')) return { error: 'The two new passwords do not match.' }

  clearFailures(keys)
  const version = await setPassword(me.username, next)
  endSessionsOf(me.username, 'Your MONTRA password changed.')
  forgetTeleport(me.username, 'Changed their MONTRA password.')
  // Keep this device signed in on the new version; every other device is now out.
  await startSession(me.username, version)
  return { ok: 'Password changed. Any other device signed in as you has been signed out.' }
}

export async function addAccount(_: FormState, fd: FormData): Promise<FormState> {
  const auth = await adminOrReason()
  if ('error' in auth) return { error: auth.error }
  const username = normalizeUsername(fd.get('username'))
  const role: Role = fd.get('role') === 'admin' ? 'admin' : 'viewer'
  const password = String(fd.get('password') ?? '')
  const values = { username, role }
  if (password !== String(fd.get('confirm') ?? '')) return { error: 'The two passwords do not match.', values }
  try {
    await createUser({ username, password, role, createdBy: auth.user.username })
  } catch (e) {
    if (e instanceof UserError) return { error: e.message, values }
    throw e
  }
  // Back to the list, which says what happened.
  redirect(`/settings/accounts?added=${encodeURIComponent(username)}`)
}

export async function removeAccount(_: FormState, fd: FormData): Promise<FormState> {
  const auth = await adminOrReason()
  if ('error' in auth) return { error: auth.error }
  const username = normalizeUsername(fd.get('username'))
  try {
    removeUser(username, auth.user.username)
    endSessionsOf(username, 'This account was removed.')
    forgetTeleport(username, 'Account removed.')
  } catch (e) {
    if (e instanceof UserError) return { error: e.message }
    throw e
  }
  redirect(`/settings/accounts?removed=${encodeURIComponent(username)}`)
}
