/**
 * Runs once when the server starts. If MONTRA has no accounts yet, it prints the
 * one-time setup code to the log, so whoever deployed it can finish setup.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  try {
    const { ensureSetupCode } = await import('./lib/auth/setup-code')
    ensureSetupCode()
  } catch (e) {
    console.error('MONTRA could not prepare its setup code:', e)
  }
}
