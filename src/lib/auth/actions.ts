'use server'

import { redirect } from 'next/navigation'
import { adminOrReason, getCurrentUser } from './dal'
import { endSession, startSession } from './session'
import { clearFailures, clientAddress, lockedFor, recordFailure } from './throttle'
import { consumeSetupCode, setupCodeMatches } from './setup-code'
import { safeNext } from './token'
import { beginTwoStep, disableTwoStep, enableTwoStep, issueTicket, readTicket, spendCode } from './two-step'
import { forgetTeleport } from '../terminal/teleport-home'
import { endSessionsOf } from '../terminal/sessions'
import { passwordProblem } from './password'
import { appendLine } from '../store'
import { refresh } from 'next/cache'
import {
  authenticate, createUser, findUser, hasUsers, normalizeUsername, removeUser, setPassword, usernameProblem, UserError, type Role,
} from './users'

/** What a form shows after it is sent. Values are echoed back so a refused form keeps what was typed (never passwords). */
export interface FormState {
  error?: string
  ok?: string
  values?: Record<string, string>
  /** The password was right and this account also needs a code: the signed proof to send back with it. */
  ticket?: string
  /** Recovery codes, shown once. */
  recovery?: string[]
}

/** One line in audit.log. Never a password, a code or a secret. */
function audit(event: string, user: string, detail?: Record<string, string | number>) {
  appendLine('audit.log', JSON.stringify({ t: new Date().toISOString(), event: `account.${event}`, user, ...detail }))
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
  if (user.totp) return { ticket: issueTicket(user.username, user.sessionVersion, Math.floor(Date.now() / 1000)), values }
  await startSession(user.username, user.sessionVersion)
  redirect(safeNext(fd.get('next')))
}

/** The second step: a code from the app, or a recovery code. */
export async function signInCode(_: FormState, fd: FormData): Promise<FormState> {
  const ticket = String(fd.get('ticket') ?? '')
  const t = readTicket(ticket, Math.floor(Date.now() / 1000))
  const user = t && findUser(t.u)
  if (!t || !user || user.sessionVersion !== t.v) return { error: 'That took more than five minutes. Enter your password again.' }
  const keys = [`code:u:${user.username}`, `code:ip:${await clientAddress()}`]
  const values = { username: user.username }
  const wait = lockedFor(keys)
  if (wait) return { error: tooMany(wait), ticket, values }
  const spent = spendCode(user.username, String(fd.get('code') ?? ''))
  if (!spent.ok) {
    recordFailure(keys)
    audit('code-refused', user.username, { from: await clientAddress() })
    return { error: 'That code is not right, or was already used. Wait for the next one in your app and try again.', ticket, values }
  }
  clearFailures(keys)
  if (spent.recoveryLeft != null) audit('recovery-code-used', user.username, { left: spent.recoveryLeft })
  await startSession(user.username, user.sessionVersion)
  redirect(safeNext(fd.get('next')))
}

/** Show the QR code: makes a secret that does nothing until a code proves it. */
export async function startTwoStep(): Promise<void> {
  const me = await getCurrentUser()
  if (!me || me.twoStep) return
  beginTwoStep(me.username, true)
  refresh()
}

export async function confirmTwoStep(_: FormState, fd: FormData): Promise<FormState> {
  const me = await getCurrentUser()
  if (!me) return { error: 'Your session has ended. Sign in again.' }
  if (me.twoStep) return { error: 'Two-step sign-in is already on.' }
  const keys = [`enrol:u:${me.username}`]
  const wait = lockedFor(keys)
  if (wait) return { error: tooMany(wait) }
  const done = enableTwoStep(me.username, String(fd.get('code') ?? ''))
  if (!done) {
    recordFailure(keys)
    return { error: 'That code does not match. Check that your phone sets its clock automatically, then enter the code showing now.' }
  }
  clearFailures(keys)
  audit('two-step-on', me.username)
  // Every older session has just ended; keep this device in on the new version.
  await startSession(me.username, done.version)
  return { ok: 'Two-step sign-in is on. Any other device signed in as you has been signed out.', recovery: done.recovery }
}

/** Turning it off needs the password and a current code, so an unlocked laptop is not enough. */
export async function stopTwoStep(_: FormState, fd: FormData): Promise<FormState> {
  const me = await getCurrentUser()
  if (!me) return { error: 'Your session has ended. Sign in again.' }
  const keys = [`code:u:${me.username}`, `pw:u:${me.username}`]
  const wait = lockedFor(keys)
  if (wait) return { error: tooMany(wait) }
  if (!(await authenticate(me.username, String(fd.get('current') ?? ''))) || !spendCode(me.username, String(fd.get('code') ?? '')).ok) {
    recordFailure(keys)
    return { error: 'The password or the code is not right.' }
  }
  clearFailures(keys)
  const version = disableTwoStep(me.username)
  audit('two-step-off', me.username)
  await startSession(me.username, version)
  refresh()
  return { ok: 'Two-step sign-in is off. The Security pages are closed to this account until it is on again.' }
}

/** For someone who lost their phone: an admin turns it off, and they are signed out everywhere. */
export async function resetTwoStep(_: FormState, fd: FormData): Promise<FormState> {
  const auth = await adminOrReason()
  if ('error' in auth) return { error: auth.error }
  const username = normalizeUsername(fd.get('username'))
  if (username === auth.user.username) return { error: 'Turn off your own under Your account.' }
  // A reset is as strong as the account it opens, so it takes an admin who has the second step themselves.
  if (!auth.user.twoStep) return { error: 'Turn on two-step sign-in for your own account first.' }
  if (!findUser(username)?.totp) return { error: `${username} does not have two-step sign-in on.` }
  disableTwoStep(username)
  endSessionsOf(username, 'Your two-step sign-in was reset.')
  forgetTeleport(username, 'Two-step sign-in reset.')
  audit('two-step-reset', auth.user.username, { account: username })
  refresh()
  return { ok: `Two-step sign-in is off for ${username}. They sign in with their password and can set it up again.` }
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
  const asked = String(fd.get('role') ?? '')
  const role: Role = asked === 'admin' || asked === 'operator' ? asked : 'viewer'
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
