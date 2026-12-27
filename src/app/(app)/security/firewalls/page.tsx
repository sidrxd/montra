import { Suspense } from 'react'
import type { Metadata } from 'next'
import { ListSkeleton } from '@/components/dashboard/skeleton'
import Link from 'next/link'
import { Empty } from '@/components/dashboard/empty'
import { PageFrame } from '@/components/dashboard/frame'
import { Stat, StatRow } from '@/components/dashboard/stat'
import { ago, Card, ist, Log } from '@/components/security/bits'
import { DropletList, type DropletRow } from '@/components/security/droplet-list'
import { GuestList } from '@/components/security/guest-list'
import { SecurityNav } from '@/components/security/nav'
import { SecurityPage } from '@/components/security/shell'
import { sentence, toneOf } from '@/lib/security/cloud'
import { rangeText, risky, serverNames } from '@/lib/security/firewall'
import { portInfo } from '@/lib/security/ports'
import { securityNotifyTo } from '@/lib/security/prober'
import { readCloudState } from '@/lib/security/store'

export const metadata: Metadata = { title: 'Cloud firewalls' }

const SUB = 'What DigitalOcean’s own firewalls let through to each droplet, and droplets that are missing from Teleport.'

export default function Page() {
  return (
    <Suspense fallback={<ListSkeleton title="Cloud firewalls" filters={['Firewall', 'Teleport']} sub={SUB} what="DigitalOcean and Teleport" nav={<SecurityNav current="firewalls" />} stats={['Droplets', 'No firewall', 'Risky ports let through', 'Not in Teleport']} cols={4} />}>
      <SecurityPage title="Cloud firewalls">
        {({ cloud, guests, rows, snapshot, now }, { right, banner }) => {
          const top = <><SecurityNav current="firewalls" />{banner}</>
          if (cloud.state !== 'ok') {
            return (
              <PageFrame title="Cloud firewalls" sub={SUB} right={right}>
                {top}
                {cloud.state === 'error'
                  ? <Empty title="DigitalOcean could not be read" body={`${cloud.message} Until it answers, nothing here is known.`} action={<Link href="/settings/connections/digitalocean" className="switch mt-2 border-cabinet-edge bg-cabinet text-text">Check the connection</Link>} />
                  : <Empty title="DigitalOcean is not connected" body="With a read-only token MONTRA lists every droplet, shows which have no firewall or let risky ports through, and spots new droplets nobody added to Teleport." action={<Link href="/settings/connections/digitalocean" className="switch mt-2 border-cabinet-edge bg-cabinet text-text">Connect DigitalOcean</Link>} />}
              </PageFrame>
            )
          }
          const enrolled = new Set(rows.filter((r) => r.enrolled).map((r) => r.name))
          const knowsTeleport = rows.some((r) => r.enrolled !== null)
          const names = serverNames(snapshot?.servers)
          const watch = readCloudState()
          const notifyTo = securityNotifyTo()
          const list = cloud.droplets.map((d): DropletRow => ({
            id: d.id, name: d.name, ip: d.ips.join(', '), region: d.region, on: d.on, firewalls: d.firewalls, open: rangeText(d.open),
            risky: risky(d).map((p) => `${portInfo(p).name} (${p})`),
            teleport: names(d).some((n) => enrolled.has(n)) ? 'yes' : d.node ? 'cluster' : knowsTeleport ? 'no' : null,
          }))
          const spare = cloud.reserved?.filter((r) => !r.droplet).map((r) => r.ip) ?? []
          const outsiders = list.filter((d) => d.teleport === 'no').length
          const machines = list.filter((d) => d.teleport === 'cluster').length
          return (
            <DropletList
              rows={list} title="Cloud firewalls" sub={SUB} right={right}
              above={
                <>
                  {top}
                  <StatRow cols={4}>
                    <Stat label="Droplets" value={list.length} hint={`Read ${ist(cloud.readAt)}`} />
                    <Stat label="No firewall" value={list.filter((d) => !d.firewalls.length).length} tone="alarm" hint="Everything gets through" />
                    <Stat label="Risky ports let through" value={list.filter((d) => d.risky.length).length} tone="warn" hint="Rule open to everyone" />
                    <Stat label="Not in Teleport" value={knowsTeleport ? outsiders : null} tone={outsiders ? 'warn' : 'neutral'} hint={machines ? `And ${machines} machines of the Kubernetes cluster` : 'Nobody is watching these'} unavailable="Teleport could not be read" />
                  </StatRow>
                  <p className="text-[13px] leading-relaxed text-text-faint">
                    {watch.lastOk ? <>MONTRA compares this list every 10 minutes, last {ago(watch.lastOk, now)}. </> : <>MONTRA starts comparing this list about a minute after it starts. </>}
                    {notifyTo ? <>New droplets, lost firewalls and risky rules are sent to {notifyTo}.</> : <>New droplets, lost firewalls and risky rules are not sent anywhere yet: <Link href="/third-parties/settings" className="text-text underline">choose a contact point</Link>.</>}
                    {spare.length > 0 && <> {spare.length} reserved {spare.length === 1 ? 'address leads' : 'addresses lead'} to no droplet and can be given back if nobody needs {spare.length === 1 ? 'it' : 'them'}: {spare.join(', ')}.</>}
                    {watch.lastTellError && <span className="text-alarm"> The last message could not be sent: {watch.lastTellError}</span>}
                  </p>
                  {guests && guests.length > 0 && (
                    <Card id="guests" title="Outside addresses that are let in" tape={`${guests.filter((g) => !g.accepted).length} not explained`}
                      lead="Firewall rules let these in further than the public, and MONTRA does not know them as our servers. An address that was given back to its hosting company belongs to a stranger by now. Remove the rule, or write down whose it is.">
                      <GuestList rows={guests} />
                    </Card>
                  )}
                  {watch.changes.length > 0
                    ? <Card id="changes" title="What changed"><Log rows={watch.changes.map((c, i) => ({ id: `${c.at} ${i}`, at: c.at, tone: toneOf(c), text: sentence(c) }))} /></Card>
                    : watch.since && <p className="text-[13px] leading-relaxed text-text-faint">Nothing has changed since {ist(watch.since)}, when MONTRA began to compare.</p>}
                </>
              }
            />
          )
        }}
      </SecurityPage>
    </Suspense>
  )
}
