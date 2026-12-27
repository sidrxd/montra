import 'server-only'
import { testContactPoint } from '../alerting/notify'
import { securityNotifyTo } from './prober'
import type { Message } from './warnings'

/** Sends one security message. Returns why it failed, or null: it went out, or nobody is set to receive it. */
export async function tell(alertname: string, m: Message): Promise<string | null> {
  const to = securityNotifyTo()
  if (!to) return null
  try {
    await testContactPoint(to, {
      labels: { alertname, severity: m.urgent ? 'critical' : 'warning', source: 'montra' },
      annotations: { summary: m.summary, description: m.lines.join('\n').slice(0, 3500) },
    })
    return null
  } catch (e) { return e instanceof Error ? e.message : String(e) }
}
