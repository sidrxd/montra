import type { ReactNode } from 'react'
import Link from 'next/link'
import { PageShell, type Chrome } from '@/components/dashboard/page-shell'
import { PageFrame, type Crumb } from '@/components/dashboard/frame'
import { Empty } from '@/components/dashboard/empty'
import { securityAccess } from '@/lib/security/gate'
import { securityView, type SecurityView } from '@/lib/security/view'
import type { Host } from '@/lib/types'

export const SECURITY_CRUMB: Crumb = { href: '/security', label: 'Security' }

/** Every Security page: the usual shell, then the gate, and only then the data. */
export async function SecurityPage({ title, children }: { title: string; children: (v: SecurityView, c: Chrome) => ReactNode }) {
  const { refused } = await securityAccess()
  return (
    <PageShell>
      {(data, chrome) => refused
        ? <PageFrame title={title}><Refused why={refused} /></PageFrame>
        : <Body hosts={data.hosts} chrome={chrome}>{children}</Body>}
    </PageShell>
  )
}

async function Body({ hosts, chrome, children }: { hosts: Host[]; chrome: Chrome; children: (v: SecurityView, c: Chrome) => ReactNode }) {
  return children(await securityView(hosts), chrome)
}

function Refused({ why }: { why: 'role' | 'two-step' }) {
  return why === 'role' ? (
    <Empty title="For operators and admins" body="These pages list the weak points of every server, so viewer accounts cannot open them. Ask an admin if you need them." />
  ) : (
    <Empty
      title="Turn on two-step sign-in first"
      body="These pages list the weak points of every server, and MONTRA can be opened from anywhere. A password alone is not enough. It takes about a minute with an authenticator app on your phone."
      action={<Link href="/settings/profile" className="switch mt-2 border-cabinet-edge bg-cabinet text-text">Set it up</Link>}
    />
  )
}
