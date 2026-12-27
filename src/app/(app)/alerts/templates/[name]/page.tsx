import { Suspense } from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Empty } from '@/components/dashboard/empty'
import { AlertingFrame, AlertingSkeleton, ALERTS_ROOT, crumb } from '@/components/alerting/frame'
import { Cab } from '@/components/alerting/bits'
import { TemplateForm } from '@/components/alerting/mute-template-forms'
import { DeleteTemplate } from '@/components/alerting/act-forms'
import { requireUser } from '@/lib/auth/dal'
import { listTemplates } from '@/lib/alerting/notify'

export const metadata: Metadata = { title: 'Message template' }
type Params = Promise<{ name: string }>

export default function Page({ params }: { params: Params }) {
  return <Suspense fallback={<AlertingSkeleton current="templates" title="Template" crumbs={[ALERTS_ROOT, crumb('templates')]} n={1} />}><Content params={params} /></Suspense>
}

async function Content({ params }: { params: Params }) {
  const me = await requireUser()
  const name = decodeURIComponent((await params).name)
  const frame = { current: 'templates' as const, crumbs: [ALERTS_ROOT, crumb('templates')] }
  if (me.role !== 'admin') return <AlertingFrame {...frame} title="Template"><Empty title="Only an admin can change templates" body="" /></AlertingFrame>
  if (name === 'new') {
    return <AlertingFrame {...frame} title="New template"><Cab><TemplateForm name="" template={'{{ define "my_message" }}\n{{ range .Alerts }}{{ .Annotations.summary }}\n{{ end }}\n{{ end }}'} isNew /></Cab></AlertingFrame>
  }
  const t = (await listTemplates()).find((x) => x.name === name)
  if (!t) notFound()
  return (
    <AlertingFrame {...frame} title={t.name}>
      <Cab><TemplateForm name={t.name} template={t.template} version={t.version} isNew={false} /></Cab>
      <Cab title="Delete" id="del"><p className="mb-3 text-[14px] text-text-dim">Refused while a contact point uses a template defined here.</p><DeleteTemplate name={t.name} /></Cab>
    </AlertingFrame>
  )
}
