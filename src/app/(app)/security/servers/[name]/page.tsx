import { Suspense } from 'react'
import type { Metadata } from 'next'
import { GhostCabs, PageSkeleton } from '@/components/dashboard/skeleton'
import { notFound } from 'next/navigation'
import { PageFrame } from '@/components/dashboard/frame'
import { ago, Card, ist, LayerLamp, LEVEL_LED, LEVEL_WORD } from '@/components/security/bits'
import { ProgramList } from '@/components/security/program-list'
import { ServerWarnings } from '@/components/security/server-warnings'
import { SECURITY_CRUMB, SecurityPage } from '@/components/security/shell'
import { WebFound } from '@/components/security/website-list'
import { LAYER_NAME, LAYERS } from '@/lib/security/assess'
import { WEB_LED } from '@/lib/security/websites'

export const metadata: Metadata = { title: 'Server security' }

export default function Page({ params }: { params: Promise<{ name: string }> }) {
  return <Suspense fallback={<PageSkeleton title="Server security" crumbs={[SECURITY_CRUMB]} what="Teleport and the last checks"><GhostCabs titles={['What to do', 'Protection', 'Reachable from the internet', 'Flaws attackers already use']} /></PageSkeleton>}><Content params={params} /></Suspense>
}

const AREA: Record<string, string> = { system: 'Installed software', app: 'Our applications', container: 'Containers' }

async function Content({ params }: { params: Promise<{ name: string }> }) {
  const name = decodeURIComponent((await params).name)
  return (
    <SecurityPage title="Server security">
      {({ rows, snapshot, ports, web, programs, heard, wazuh, now }, { right }) => {
        const r = rows.find((x) => x.name === name)
        if (!r) notFound()
        const s = snapshot?.servers[name]
        const open = ports.filter((p) => p.name === name).sort((a, b) => a.port - b.port)
        const sites = web.filter((w) => w.server === name).sort((a, b) => 'act look public'.indexOf(a.verdict) - 'act look public'.indexOf(b.verdict) || a.site.localeCompare(b.site))
        const odd = programs.filter((p) => p.server === name)
        const yes = (v: boolean | undefined, y: string, n: string) => (v === undefined ? null : v ? y : n)
        const facts: [string, string | null][] = [
          ['Operating system', s?.os ? `${s.os}${s.osUnsupported ? ' (no longer updated for free)' : ''}` : null],
          ['Kernel', s?.kernel?.version || null],
          ['Public addresses', s?.ips?.join(', ') ?? null],
          ['Security updates waiting', s?.securityUpdates != null ? String(s.securityUpdates) : null],
          ['Restart waiting', yes(s?.restartNeeded, 'Yes', 'No')],
          ['SSH accepts passwords', yes(s?.sshPasswords, 'Yes', 'No')],
          ['SSH as root', yes(s?.sshRoot, 'Allowed', 'Refused')],
          ['Accounts without password', s?.emptyPasswords ? s.emptyPasswords.join(', ') || 'None' : null],
          ['Caches without password', s?.openCaches ? s.openCaches.map((p) => `port ${p}`).join(', ') || 'None' : null],
          ['Listens on', s?.listens ? s.listens.join(', ') || 'Nothing' : null],
        ]
        return (
          <PageFrame title={name} right={right} crumbs={[SECURITY_CRUMB]}>
            <Card id="todo" title="What to do" tape={<span className="flex items-center gap-2"><span className="led" data-on={LEVEL_LED[r.level]} aria-hidden />{LEVEL_WORD[r.level]}</span>}>
              {r.issues.length === 0 ? <p className="text-[14px] text-text-dim">{r.level === 'ok' ? 'All three checks looked and found nothing to fix.' : 'Nothing found so far, but not every check has looked at this server. The hatched slots below show which.'}</p> : (
                <ol className="divide-y divide-line-soft rounded-[3px] bg-rail">
                  {r.issues.map((i) => (
                    <li key={i.what} className="flex items-start gap-2.5 px-3 py-2.5 text-[14px] leading-relaxed">
                      <span className="led mt-[7px] shrink-0" data-on={i.level === 'act' ? 'alarm' : 'warn'} aria-hidden />
                      <span><span className="text-text">{i.what.replace(/\.$/, '')}.</span> <span className="text-text-dim">{i.fix}</span></span>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
            <div className="grid gap-5 lg:grid-cols-2">
              <Card id="layers" title="Protection">
                <ul className="divide-y divide-line-soft rounded-[3px] bg-rail">
                  {LAYERS.map((k) => <li key={k} className="flex items-center gap-3 px-3 py-2 text-[14px]"><span className="w-5"><LayerLamp v={r.layers[k]} name={LAYER_NAME[k]} /></span><span className="w-[116px] shrink-0 text-text" aria-hidden>{LAYER_NAME[k]}</span><span className="text-text-dim" aria-hidden>{r.layers[k].text}</span></li>)}
                </ul>
              </Card>
              <Card id="settings" title="Settings found" tape={snapshot ? ist(snapshot.at.settings) : undefined}>
                <dl className="divide-y divide-line-soft rounded-[3px] bg-rail">
                  {facts.map(([k, v]) => <div key={k} className="flex items-baseline justify-between gap-4 px-3 py-2 text-[14px]"><dt className="shrink-0 text-text-dim">{k}</dt><dd className="min-w-0 break-words text-right text-text">{v ?? <span className="text-text-faint">Not known</span>}</dd></div>)}
                </dl>
              </Card>
            </div>
            <Card id="programs" title="Suspicious programs and new jobs" tape={heard[name] ? `Last word ${ago(heard[name], now)}` : undefined}>
              {odd.length > 0 ? <ProgramList rows={odd} /> : <p className="text-[14px] text-text-dim">{heard[name] ? 'Nothing found. This server looks every two minutes for miners, for programs in hidden or temporary places, and for new scheduled jobs.' : 'Nobody looks: this server does not have the watcher for miners and hidden programs yet.'}</p>}
            </Card>
            <ServerWarnings name={name} wazuh={wazuh} />
            <Card id="open" title="Reachable from the internet">
              {open.length === 0 ? <p className="text-[14px] text-text-dim">{r.layers.outside.state === null ? `${r.layers.outside.text}.` : 'None of the ports MONTRA tests.'}</p> : (
                <ul className="divide-y divide-line-soft rounded-[3px] bg-rail">
                  {open.map((p) => <li key={`${p.ip}${p.port}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[14px]"><span className="led" data-on={p.accepted ? 'live' : p.risk === 'never' ? 'alarm' : 'warn'} aria-hidden /><span className="tnum w-12 text-text">{p.port}</span><span className="text-text">{p.service}</span><span className="text-[13px] text-text-faint">{p.accepted ? `Expected: ${p.accepted.reason}` : p.why}</span></li>)}
                </ul>
              )}
            </Card>
            {sites.length > 0 && (
              <Card id="websites" title="Its websites" lead="What the weekly test got from them as a stranger.">
                <ul className="divide-y divide-line-soft rounded-[3px] bg-rail">
                  {sites.map((w) => (
                    <li key={w.key} className="flex items-start gap-3 px-3 py-2.5 text-[14px]">
                      <span className="led mt-[7px] shrink-0" data-on={WEB_LED[w.accepted ? 'expected' : w.verdict]} aria-hidden />
                      <div className="min-w-0"><div className="break-words font-plate text-[15px] text-text">{w.site}</div>{w.accepted ? <span className="text-text-dim">{w.what}. Expected: {w.accepted.reason}</span> : <WebFound r={w} />}</div>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            <Card id="flaws" title="Flaws attackers already use" tape={snapshot && s?.flaws ? ist(snapshot.at.flaws) : undefined}>
              {!s?.flaws ? <p className="text-[14px] text-text-dim">This server has never been scanned.</p> : (
                <>
                  {(s.exploited?.filter((f) => f.area !== 'kernel').length ?? 0) === 0 ? <p className="text-[14px] text-text-dim">None in installed software, applications or containers.</p> : (
                    <ul className="divide-y divide-line-soft rounded-[3px] bg-rail">
                      {s.exploited!.filter((f) => f.area !== 'kernel').map((f) => <li key={f.id + f.area} className="px-3 py-2.5 text-[14px]"><span className="font-plate text-[15px] text-text">{f.id}</span>{f.ransom && <span className="tape ml-2 text-alarm">Used by ransomware</span>}<span className="ml-2 text-[13px] text-text-faint">{AREA[f.area]}</span><p className="text-text-dim">{f.packages.join(', ')}: fixed in {f.fixed}{f.places > 1 ? `, found in ${f.places} places` : ''}</p></li>)}
                    </ul>
                  )}
                  {(s.kernel?.exploited?.length ?? 0) > 0 && <p className="mt-3 text-[14px] leading-relaxed text-text-dim"><span className="text-text">In the kernel:</span> {s.kernel!.exploited!.join(', ')}</p>}
                  <p className="mt-3 text-[13px] text-text-faint">Everything with a fix, critical / high: {Object.entries(s.flaws).map(([a, c]) => `${AREA[a].toLowerCase()} ${c.critical} / ${c.high}`).join(', ')}.{s.listAt && ` Judged from the list of software this server sent ${ist(s.listAt)}.`}</p>
                </>
              )}
            </Card>
          </PageFrame>
        )
      }}
    </SecurityPage>
  )
}
