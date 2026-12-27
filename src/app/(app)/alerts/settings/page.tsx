import { Suspense } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { Empty } from '@/components/dashboard/empty'
import { AlertingFrame, AlertingSkeleton, ALERTS_ROOT } from '@/components/alerting/frame'
import { Cab, KV } from '@/components/alerting/bits'
import { AlertingSettings, LockForm } from '@/components/alerting/act-forms'
import { requireUser } from '@/lib/auth/dal'
import { configuredSources, getConfig } from '@/lib/config'
import { readBundle, unlocked } from '@/lib/alerting/inventory'
import { TRIAL_RECEIVER } from '@/lib/alerting/trial'

export const metadata: Metadata = { title: 'Alerting settings' }

const many = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export default function Page() {
  return <Suspense fallback={<AlertingSkeleton current="settings" title="Alerting settings" crumbs={[ALERTS_ROOT]} titles={['Editing', 'Trial mode and announcements', 'Make MONTRA the only place to edit alerting']} />}><Content /></Suspense>
}

async function Content() {
  const me = await requireUser()
  const frame = { current: 'settings' as const, title: 'Alerting settings', crumbs: [ALERTS_ROOT] }
  if (me.role !== 'admin') return <AlertingFrame {...frame}><Empty title="Only an admin can change alerting settings" body="" /></AlertingFrame>
  const [cfg, sources] = await Promise.all([getConfig(), configuredSources()])
  let b = null
  try { b = await readBundle() } catch { b = null }
  const locked = cfg.alerting.lockGrafanaUI.value === '1'
  const lockedCount = b ? b.rules.filter((r) => r.provenance).length : 0
  // Made in Grafana since the lock (break-glass), or missed by an unfinished lock.
  const loose = locked && b ? unlocked(b) : []
  return (
    <AlertingFrame {...frame}>
      <Cab title="Editing" id="editing" tone={sources.alertWrites ? undefined : 'warn'}>
        <KV rows={[
          ['Reading alerts', sources.grafana ? 'Yes, with the dashboard token' : 'No: Grafana not connected'],
          ['Editing alerts', sources.alertWrites ? 'Yes, with the alert-editing token' : 'No: add an Editor-role token under Settings › Connections › Grafana'],
          ['Grafana’s own alerting UI', locked ? 'Locked: MONTRA is the only place to change alerting' : `Unlocked: alerting can also be changed in Grafana${lockedCount ? ` (${lockedCount} rules already locked)` : ''}`],
        ]} />
        <p className="mt-3 text-[12.5px] text-text-faint">The alert-editing token is separate on purpose: reading needs Viewer, editing needs Editor (tested), and nothing in MONTRA needs Admin. <Link className="underline" href="/settings/connections/grafana">Grafana connection</Link>.</p>
      </Cab>
      <Cab title="Trial mode and announcements" id="trial">
        <AlertingSettings publicUrl={cfg.alerting.publicUrl.value} announceTo={cfg.alerting.announceTo.value}
          contactNames={(b?.contactPoints ?? []).map((c) => c.name).filter((n) => n !== TRIAL_RECEIVER)} />
      </Cab>
      <Cab title="Make MONTRA the only place to edit alerting" id="lock" tone={!locked || loose.length ? 'warn' : undefined}>
        {locked && !b ? <p className="text-[14px] text-alarm">The lock is on, but Grafana could not be read just now, so whether everything is still locked is not known. Reload in a moment.</p>
          : locked && loose.length > 0 && b ? (
          <div className="space-y-3">
            <p className="text-[14px] text-text-dim">The lock is on, but {loose.length} resource(s) can still be edited in Grafana: made there since the lock, or missed by an unfinished one.</p>
            <ul className="list-disc space-y-1 pl-5 text-[13.5px] text-text-dim">{loose.slice(0, 12).map((x) => <li key={x}>{x}</li>)}{loose.length > 12 && <li>and {loose.length - 12} more</li>}</ul>
            <LockForm counts={`all ${many(b.rules.length, 'rule')}, ${many(b.contactPoints.length, 'contact point')}, the routing tree, ${many(b.muteTimings.length, 'mute timing')} and ${many(b.templates.length, 'template')}`} />
          </div>
        ) : locked ? <p className="text-[14px] text-text-dim">Done: Grafana shows alerting read-only. Break-glass, if MONTRA is down during an incident: silences still work in Grafana’s own UI (they are not locked). Anything else can be changed through Grafana’s provisioning API with the alert-editing (Editor) token, leaving out the X-Disable-Provenance header so it stays locked. MONTRA then lists those edits under Changes as made outside MONTRA; adopt them there once checked.</p>
          : !sources.alertWrites ? <p className="text-[14px] text-text-dim">Needs the alert-editing token first.</p>
          : b ? <LockForm counts={`${many(b.rules.length, 'rule')}, ${many(b.contactPoints.length, 'contact point')}, the routing tree, ${many(b.muteTimings.length, 'mute timing')} and ${many(b.templates.length, 'template')}`} />
          : <p className="text-[14px] text-alarm">Grafana could not be read.</p>}
      </Cab>
    </AlertingFrame>
  )
}
