import { Suspense } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Empty } from '@/components/dashboard/empty'
import { AlertingFrame, AlertingSkeleton, ALERTS_ROOT, crumb } from '@/components/alerting/frame'
import { Cab, KV } from '@/components/alerting/bits'
import { ContactForm } from '@/components/alerting/contact-form'
import { DeleteContact, TestContact } from '@/components/alerting/act-forms'
import { requireUser } from '@/lib/auth/dal'
import { stable } from '@/lib/alerting/http'
import { listContactPoints, SECRET_FIELDS, TYPE_FIELDS } from '@/lib/alerting/notify'
import { rulesByReceiver } from '@/lib/alerting/rules'

export const metadata: Metadata = { title: 'Contact point' }
type Params = Promise<{ uid: string }>

export default function Page({ params }: { params: Params }) {
  return <Suspense fallback={<AlertingSkeleton current="contacts" title="Contact point" crumbs={[ALERTS_ROOT, crumb('contacts')]} n={3} />}><Content params={params} /></Suspense>
}

async function Content({ params }: { params: Params }) {
  const me = await requireUser()
  const uid = decodeURIComponent((await params).uid)
  const frame = { current: 'contacts' as const, crumbs: [ALERTS_ROOT, crumb('contacts')] }
  const isNew = uid === 'new'
  if (isNew) {
    if (me.role !== 'admin') return <AlertingFrame {...frame} title="New contact point"><Empty title="Only an admin can add contact points" body="" /></AlertingFrame>
    return (
      <AlertingFrame {...frame} title="New contact point" sub="After saving, send a test message: a contact point that has never delivered is a guess.">
        <Cab><ContactForm name="" type="telegram" settings={{}} secretsSet={[]} disableResolve={false} typeFields={TYPE_FIELDS} secretFields={SECRET_FIELDS} /></Cab>
      </AlertingFrame>
    )
  }
  let all
  try {
    all = await listContactPoints(await rulesByReceiver())
  } catch {
    return <AlertingFrame {...frame} title="Contact point"><Empty title="Grafana could not be read" body="Grafana did not answer, so this page has nothing to show. Nothing was changed. Reload in a moment; if it keeps failing, check Settings › Connections › Grafana." /></AlertingFrame>
  }
  const c = all.find((x) => x.uid === uid)
  if (!c) notFound()
  const isAdmin = me.role === 'admin'
  const shown: Record<string, string> = {}
  const secretsSet: string[] = []
  for (const [k, v] of Object.entries(c.settings)) {
    if (SECRET_FIELDS[c.type]?.includes(k)) { if (v) secretsSet.push(k) } else shown[k] = String(v)
  }
  const pub = { uid: c.uid, name: c.name, type: c.type, settings: c.settings, disableResolveMessage: c.disableResolveMessage ?? false }
  return (
    <AlertingFrame {...frame} title={c.name} sub={`${c.type} · used by ${c.usedByRules.length} rule(s) directly and ${c.usedByRoutes} route(s)`}>
      <Cab title="Test it" id="test">
        <p className="mb-3 text-[14px] text-text-dim">Sends one message, labelled as a MONTRA test, through this contact point with its stored secrets.</p>
        {isAdmin ? <TestContact name={c.name} /> : <p className="text-[13px] text-text-faint">Only an admin can send a test.</p>}
      </Cab>
      {c.usedByRules.length > 0 && (
        <Cab title="Rules that send here directly" id="rules">
          <ul className="columns-1 text-[14px] sm:columns-2">{c.usedByRules.map((t) => <li key={t} className="text-text-dim">{t}</li>)}</ul>
          <p className="mt-2 text-[12.5px] text-text-faint">Routes that send here are on the <Link className="underline" href="/alerts/routing">Routing</Link> page.</p>
        </Cab>
      )}
      <Cab title={isAdmin ? 'Settings' : 'Settings (read only)'} id="settings">
        {isAdmin ? (
          <ContactForm uid={c.uid} name={c.name} type={c.type} settings={shown} secretsSet={secretsSet} disableResolve={c.disableResolveMessage ?? false}
            baseHash={stable(pub)} typeFields={TYPE_FIELDS} secretFields={SECRET_FIELDS} />
        ) : <KV rows={Object.entries(shown).map(([k, v]) => [k, v])} />}
      </Cab>
      {isAdmin && (
        <Cab title="Delete" id="del">
          {c.usedByRules.length || c.usedByRoutes
            ? <p className="text-[14px] text-text-dim">In use, so it cannot be deleted. Point its rules and routes elsewhere first.</p>
            : <DeleteContact uid={c.uid} name={c.name} />}
        </Cab>
      )}
    </AlertingFrame>
  )
}
