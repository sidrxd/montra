import { Suspense } from 'react'
import type { Metadata } from 'next'
import { PageShell } from '@/components/dashboard/page-shell'
import { UptimeList } from '@/components/dashboard/uptime-list'
import { ListSkeleton } from '@/components/dashboard/skeleton'
import { Empty } from '@/components/dashboard/empty'
import { PageFrame } from '@/components/dashboard/frame'
import { UptimeNav } from '@/components/uptime/nav'
import { requireUser } from '@/lib/auth/dal'
import { kumaPage } from '@/lib/uptime-kuma'

export const metadata: Metadata = { title: 'Uptime' }

const SUB = 'What Uptime Kuma sees from outside the monitoring pipeline: its own host, its own alerts, no shared parts. When Grafana goes quiet, this still answers.'

/**
 * The steps to connect it. Numbered because they are a sequence. The key is
 * created by a person signed in to Uptime Kuma; reading never needs the account
 * password. Adding monitors does, once: see components/settings/connections.tsx.
 */
function Connect() {
  const code = 'rounded-[2px] bg-rail px-1.5 py-0.5 text-[13px] text-text-dim'
  return (
    <ol className="mt-2 max-w-[72ch] list-decimal space-y-2 pl-5 text-[14px] leading-relaxed text-text-dim marker:text-text-faint">
      <li>
        Open a tunnel to it and leave it running:{' '}
        <code className={`${code} select-all`}>tsh ssh -N -L 3001:127.0.0.1:3001 ops@kuma-host</code>
      </li>
      <li>
        Sign in at <code className={code}>http://127.0.0.1:3001</code>, then open <span className="text-text">Settings</span>,{' '}
        <span className="text-text">API Keys</span>, <span className="text-text">Generate</span>. Name it after this dashboard.
      </li>
      <li>
        Put it in <code className={code}>dashboard/.env.local</code> as{' '}
        <code className={code}>UPTIME_KUMA_API_KEY=…</code> and restart the dashboard.
      </li>
      <li className="text-text-faint">
        Worth knowing: once any API key exists, Uptime Kuma&apos;s <code className={code}>/metrics</code> accepts keys only, no longer
        the admin password. Nothing reads that endpoint today, so nothing else is affected.
      </li>
    </ol>
  )
}

async function Content() {
  await requireUser()
  const nav = <UptimeNav current="list" openUrl={await kumaPage()} />
  return (
    <PageShell>
      {({ uptime }, { right, banner }) =>
        uptime.state === 'unconfigured' ? (
          <PageFrame title="Uptime" sub={SUB} right={right}>
            {nav}
            {banner}
            <Empty
              title="Uptime Kuma is not connected"
              body="It watches the public endpoints from its own server, and it is read with a read-only API key that has to be created inside Uptime Kuma. Until then nothing here is measured, so nothing here is shown as up."
              action={<Connect />}
            />
          </PageFrame>
        ) : uptime.state === 'error' ? (
          <PageFrame title="Uptime" sub={SUB} right={right}>
            {nav}
            {banner}
            <Empty
              title="Uptime Kuma could not be read"
              body="The reason is in the notice above. Until it answers again nothing here is measured, so nothing is shown as up."
            />
          </PageFrame>
        ) : uptime.monitors.length === 0 ? (
          <PageFrame title="Uptime" sub={SUB} right={right}>
            {nav}
            {banner}
            <Empty
              title="Uptime Kuma reports no monitors"
              body="It answered, but listed none. Paused monitors are not reported; check whether they were paused in Uptime Kuma."
            />
          </PageFrame>
        ) : (
          <UptimeList monitors={uptime.monitors} title="Uptime" sub={SUB} right={right} banner={banner} nav={nav} />
        )
      }
    </PageShell>
  )
}

export default function Page() {
  return <Suspense fallback={<ListSkeleton title="Uptime" filters={['Type', 'Certificate']} sub={SUB} what="Uptime Kuma" nav={<UptimeNav current="list" openUrl={null} />} />}><Content /></Suspense>
}
