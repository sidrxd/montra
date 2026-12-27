import Link from 'next/link'
import { listInstances } from '@/lib/alerting/am'
import { getCurrentUser } from '@/lib/auth/dal'
import { ago } from './bits'

/** On a host's page: what is firing on it, and the two things on-call wants from here. */
export async function HostAlerts({ instance }: { instance: string }) {
  const me = await getCurrentUser()
  let mine
  try {
    mine = (await listInstances()).filter((a) => a.labels.instance === instance)
  } catch {
    return null
  }
  const active = mine.filter((a) => a.status.state !== 'suppressed')
  const silenced = mine.length - active.length
  const canOperate = me && me.role !== 'viewer'
  return (
    <section aria-labelledby="host-alerts" className="cabinet rounded-[4px] p-[5px]">
      <div className="face rounded-[2px] px-5 pb-4 pt-4">
        <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="led" data-on={active.length ? 'alarm' : 'live'} aria-hidden />
          <h2 id="host-alerts" className="font-plate text-[18px] font-semibold text-text">Alerts on this host</h2>
          <span className="text-[13.5px] text-text-dim">{active.length ? `${active.length} firing` : 'nothing firing'}{silenced ? `, ${silenced} silenced` : ''}</span>
          <span className="ml-auto flex flex-wrap gap-2">
            {canOperate && <Link className="switch" href={`/alerts/silences?m=${encodeURIComponent(`instance=${instance}`)}`}>Silence this host</Link>}
            {me?.role === 'admin' && <Link className="switch" href={`/alerts/rules/new?hosts=${encodeURIComponent(instance)}`}>Add an alert for this host</Link>}
          </span>
        </div>
        {active.length > 0 && (
          <ul className="divide-y divide-line-soft rounded-[3px] bg-rail text-[14px]">
            {active.map((a) => (
              <li key={a.fingerprint} className="flex flex-wrap items-center gap-x-3 px-3 py-2">
                <span className="led" data-on="alarm" aria-hidden />
                {a.labels.__alert_rule_uid__
                  ? <Link className="text-text hover:underline" href={`/alerts/rules/${encodeURIComponent(a.labels.__alert_rule_uid__)}`}>{a.labels.alertname}</Link>
                  : <span className="text-text">{a.labels.alertname}</span>}
                <span className="min-w-0 flex-1 truncate text-text-dim">{a.annotations.summary ?? ''}</span>
                <span className="text-[12.5px] text-text-faint">since {ago(a.startsAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
