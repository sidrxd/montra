import Link from 'next/link'
import { levelRank, together, type Wazuh } from '@/lib/security/warnings'
import { Card, ist } from './bits'

const LED: Record<string, string> = { critical: 'alarm', high: 'alarm', medium: 'warn' }

/** What Wazuh reported about one server in the last week. */
export function ServerWarnings({ name, wazuh }: { name: string; wazuh: Wazuh }) {
  if (!wazuh.configured) return null
  const agent = wazuh.agents?.find((a) => a.name === name)
  const serious = together(wazuh.serious?.filter((e) => e.server === name) ?? [])
  const groups = (wazuh.groups ?? []).filter((g) => g.server === name).sort((a, b) => levelRank(a.level) - levelRank(b.level) || b.last - a.last)
  const say = (t: string) => <p className="text-[14px] text-text-dim">{t}</p>
  return (
    <Card id="wazuh" title="Warnings from Wazuh" tape="Last 7 days">
      {!wazuh.groups || !wazuh.serious || !wazuh.agents ? say(`Not known right now. ${wazuh.errors.join(' ')}`)
        : !agent && !groups.length ? say('Nobody is watching this server: it has no Wazuh agent yet.')
        : !groups.length ? say(agent?.state === 'watching' ? 'Watching, and nothing to report.' : 'Nothing was reported, but the agent is not connected.')
        : (
          <>
            {serious.length > 0 && (
              <ul className="mb-3 divide-y divide-line-soft rounded-[3px] bg-rail">
                {serious.slice(0, 10).map((e) => <li key={e.id} className="flex items-start gap-3 px-3 py-2 text-[14px]"><span className="led mt-[7px] shrink-0" data-on="alarm" aria-hidden /><span className="min-w-0 break-words text-text">{e.title}</span><span className="tnum ml-auto shrink-0 text-[13px] text-text-faint">{e.count > 1 && `${e.count} ×, last `}{ist(e.at)}</span></li>)}
              </ul>
            )}
            <ul className="divide-y divide-line-soft rounded-[3px] bg-rail">
              {groups.slice(0, 10).map((g) => <li key={g.rule} className="flex items-start gap-3 px-3 py-2 text-[14px]">{LED[g.level] ? <span className="led mt-[7px] shrink-0" data-on={LED[g.level]} aria-hidden /> : <span className="w-[9px] shrink-0" aria-hidden />}<span className="min-w-0 break-words text-text-dim">{g.title}</span><span className="tnum ml-auto shrink-0 text-[13px] text-text-faint">{g.count.toLocaleString('en-IN')} ×</span></li>)}
            </ul>
            <p className="mt-3 text-[13px]"><Link href={`/security/warnings?server=${encodeURIComponent(name)}`} className="text-text underline">All {groups.length} kinds for this server</Link></p>
          </>
        )}
    </Card>
  )
}
