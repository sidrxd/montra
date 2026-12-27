import { Suspense } from 'react'
import type { Metadata } from 'next'
import { Empty } from '@/components/dashboard/empty'
import { ChecksFrame, ChecksSkeleton, CHECKS_ROOT } from '@/components/checks/frame'
import { ChecksSettingsForm, MetricsToken, TestMessage } from '@/components/checks/act'
import { Cab, KV, when } from '@/components/alerting/bits'
import { requireUser } from '@/lib/auth/dal'
import { listContactPoints } from '@/lib/alerting/notify'
import { schedulerStatus } from '@/lib/checks/scheduler'
import { checksSettings, listChecks, readAt, readState } from '@/lib/checks/store'

export const metadata: Metadata = { title: 'Third-party check settings' }

export default function Page() {
  return <Suspense fallback={<ChecksSkeleton current="settings" title="Settings" crumbs={[CHECKS_ROOT]} titles={['Messages', 'Scheduler', 'Metrics for Grafana']} />}><Content /></Suspense>
}

async function Content() {
  const me = await requireUser()
  const crumbs = [CHECKS_ROOT]
  if (me.role !== 'admin') return <ChecksFrame current="settings" title="Settings" crumbs={crumbs}><Empty title="Only an admin can change these settings" body="" /></ChecksFrame>
  const cfg = checksSettings()
  const contactNames = (await listContactPoints().catch(() => [])).map((c) => c.name).filter((n) => n !== 'MONTRA trial')
  const st = readState()
  const sch = schedulerStatus()
  const now = readAt()
  const tickAge = st.meta.lastTick ? Math.round((now - st.meta.lastTick) / 1000) : null
  const enabled = listChecks().filter((c) => c.enabled).length
  return (
    <ChecksFrame current="settings" title="Settings" crumbs={crumbs}>
      <Cab title="Messages">
        <div className="space-y-4">
          <ChecksSettingsForm notifyTo={cfg.notifyTo} summaryAt={cfg.summaryAt} contactNames={contactNames} />
          {cfg.notifyTo && <TestMessage />}
          {st.meta.lastNotifyError && <p className="text-[13.5px] text-alarm">The last message could not be sent ({when(st.meta.lastNotifyErrorAt)}): {st.meta.lastNotifyError}</p>}
        </div>
      </Cab>
      <Cab title="Scheduler" tone={sch.off || (tickAge != null && tickAge > 120) ? 'warn' : undefined}>
        <KV rows={[
          ['State', sch.off ? 'Off (MONTRA_CHECKS_SCHEDULER=off)' : sch.started ? 'Running inside MONTRA' : 'Not started yet'],
          ['Last tick', tickAge == null ? 'never' : `${tickAge} s ago (every 30 s)`],
          ['Checks on a schedule', String(enabled)],
          ['Running now', sch.running.length ? String(sch.running.length) : 'none'],
          ['Waiting', sch.queued.length ? String(sch.queued.length) : 'none'],
          ['Last daily summary', st.meta.summarySentFor ?? 'not sent yet'],
          ['Last message', st.meta.lastNotifyAt ? when(st.meta.lastNotifyAt) : 'none yet'],
        ]} />
      </Cab>
      <Cab title="Metrics for Grafana">
        <div className="space-y-3 text-[14px] text-text-dim">
          <p>Results as Prometheus metrics at <code className="text-text">/api/checks/metrics</code>, with a bearer token. Alloy on montra-host can scrape them, so failures become Grafana alerts with routing and silences. That scrape job is a server change, done separately.</p>
          <MetricsToken hasToken={Boolean(cfg.metricsToken)} />
        </div>
      </Cab>
    </ChecksFrame>
  )
}
