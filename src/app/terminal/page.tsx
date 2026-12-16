import { Suspense } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { Shell, PageFrame, SourceStatus } from '@/components/dashboard/shell'
import { FleetSkeleton } from '@/components/dashboard/fleet-skeleton'
import { Empty } from '@/components/dashboard/empty'
import { TerminalConsole } from '@/components/terminal/terminal-console'
import { requireUser } from '@/lib/auth/dal'
import { configuredSources, getConfig } from '@/lib/config'
import { TERMINAL_ROLE } from '@/lib/terminal/gate'

export const metadata: Metadata = { title: 'Terminal' }

type Search = Promise<Record<string, string | string[] | undefined>>

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,252}$/
const LOGIN = /^[a-z_][a-z0-9_.-]{0,31}$/

export default function Page({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<FleetSkeleton title="Terminal" />}><Content searchParams={searchParams} /></Suspense>
}

async function Content({ searchParams }: { searchParams: Search }) {
  const me = await requireUser()
  const [cfg, sources] = await Promise.all([getConfig(), configuredSources()])
  const q = await searchParams
  const host = typeof q.host === 'string' && NAME.test(q.host) ? q.host : undefined
  const login = typeof q.login === 'string' && LOGIN.test(q.login) ? q.login : undefined

  let body
  if (me.role !== TERMINAL_ROLE) {
    body = <Empty title="Only an admin can open the terminal" body="It reaches servers, so it is limited to admins. Ask an admin, or use tsh on your own machine." />
  } else if (!cfg.teleport.proxy.value) {
    body = (
      <Empty
        title="Set the Teleport proxy first"
        body="Everyone signs in to Teleport inside the terminal, and MONTRA needs to know where Teleport is to send them there."
        action={<Link href="/settings/connections/teleport" className="switch mt-2 border-cabinet-edge bg-cabinet text-text">Teleport settings</Link>}
      />
    )
  } else {
    body = <TerminalConsole host={host} login={login} />
  }

  return (
    <Shell current="/terminal" status={<SourceStatus metrics={sources.metrics} kuma={sources.uptimeKuma} />}>
      <PageFrame
        title={host ? `Terminal: ${host}` : 'Terminal'}
        sub="Runs tsh as you, and nothing else. Sign in to Teleport once a day, then tsh ssh to any server your Teleport roles allow. Your sign-in is kept for you alone until it expires or you sign out of MONTRA; Teleport records each session under your name."
      >
        {body}
      </PageFrame>
    </Shell>
  )
}
