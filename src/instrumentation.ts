/**
 * Runs once when the server starts. If MONTRA has no accounts yet, it prints the
 * one-time setup code to the log, so whoever deployed it can finish setup.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  try {
    const { ensureSetupCode } = await import('./lib/auth/setup-code')
    ensureSetupCode()
    const { scheduleExports } = await import('./lib/alerting/inventory')
    scheduleExports()
    const { startChecksScheduler } = await import('./lib/checks/scheduler')
    startChecksScheduler()
    const { startOutsideTest } = await import('./lib/security/prober')
    startOutsideTest()
    const { startWazuhWatch } = await import('./lib/security/watch')
    startWazuhWatch()
    const { startCloudWatch } = await import('./lib/security/cloud-watch')
    startCloudWatch()
    const { startFlawWatch } = await import('./lib/security/flaw-watch')
    startFlawWatch()
    const { startWebWatch } = await import('./lib/security/web-watch')
    startWebWatch()
    const { startReports } = await import('./lib/reports/scheduler')
    startReports()
  } catch (e) {
    console.error('MONTRA could not prepare its setup code:', e)
  }
}
