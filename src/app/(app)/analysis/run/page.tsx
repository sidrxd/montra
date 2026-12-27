import { Suspense } from 'react'
import type { Metadata } from 'next'
import { getFleet } from '@/lib/fleet'
import { getCurrentUser } from '@/lib/auth/dal'
import { FleetFigures } from '@/components/dashboard/fleet-figures'
import { SourceBanner } from '@/components/dashboard/source-banner'
import { GhostCabs, PageSkeleton } from '@/components/dashboard/skeleton'
import { Refresh } from '@/components/dashboard/refresh'
import { AnalysisNav } from '@/components/reports/nav'
import { AnalysisView } from '@/components/analysis/analysis-view'
import { TERMINAL_ROLE } from '@/lib/terminal/gate'
import { recent } from '@/lib/analysis/store'
import { findUser } from '@/lib/auth/users'
import { getConfig } from '@/lib/config'
import { resolveTsh } from '@/lib/terminal/sessions'
import { peekTeleportHome, teleportStatus } from '@/lib/terminal/teleport-home'
import type { TeleportSignIn } from '@/components/analysis/analysis-view'

export const metadata: Metadata = { title: 'Run an analysis' }

const SUB = 'Gather the evidence for one host — logs, failed units, filesystems, metrics, and for a security scan the vulnerabilities Trivy finds in what it is running — then ask HolmesGPT to reason over all of it. Evidence is collected by MONTRA and handed over as text: the reasoner reaches metrics directly but nothing else, so it can be wrong about what it was shown and cannot go looking at what it was not.'

/**
 * Is this admin signed in to Teleport, and for how long?
 *
 * Shown before they press Analyse, because an analysis runs on fleet hosts as
 * them — MONTRA's own Teleport identity holds every node label and no logins,
 * so it can list the fleet and reach none of it. Without this the first sign
 * of a missing sign-in is every source failing at once, which reads like a
 * broken fleet rather than a sign-in that lapsed overnight.
 */
async function signInState(username: string): Promise<TeleportSignIn> {
  const account = findUser(username)
  if (!account) return { signedIn: false }
  const home = peekTeleportHome(account.username, account.sessionVersion)
  if (!home) return { signedIn: false }
  const tshPath = resolveTsh((await getConfig()).teleport.tshPath.value)
  if (!tshPath) return { signedIn: false }
  const status = await teleportStatus(tshPath, home)
  return status ? { signedIn: true, user: status.user, minutesLeft: status.minutesLeft } : { signedIn: false }
}

/**
 * Ask for an analysis of a host and read the answer.
 *
 * Every other page shows what is true. This one asks why, which is a different
 * and more expensive question: it gathers logs, host facts, metrics and — for
 * the security kind — a Trivy scan, then hands the lot to HolmesGPT to reason
 * over. The evidence is shown whether or not an answer arrives, because the
 * gathering is reproducible and free and the reasoning is neither.
 */
async function Content({ searchParams }: { searchParams: Search }) {
  const wanted = (await searchParams).host
  const [fleet, user] = await Promise.all([getFleet(), getCurrentUser()])
  const { summary } = fleet
  const teleport = user?.role === TERMINAL_ROLE ? await signInState(user.username) : { signedIn: false }

  return (
    <>
      <FleetFigures fleet={fleet} />
      <AnalysisView
        hosts={fleet.hosts.map((h) => ({ hostname: h.hostname, product: h.product ?? null }))}
        initialRuns={user?.role === TERMINAL_ROLE ? recent() : []}
        canRun={user?.role === TERMINAL_ROLE}
        teleport={teleport}
        initialHost={fleet.hosts.find((h) => h.hostname === wanted)?.hostname}
        title="Run an analysis"
        sub={SUB}
        right={<Refresh at={summary.generatedAt} />}
        banner={<><AnalysisNav current="run" /><SourceBanner errors={fleet.errors} /></>}
      />
    </>
  )
}

type Search = Promise<{ host?: string | string[] }>

export default function Page({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageSkeleton title="Run an analysis" sub={SUB}><AnalysisNav current="run" /><GhostCabs n={2} /></PageSkeleton>}>
      <Content searchParams={searchParams} />
    </Suspense>
  )
}
