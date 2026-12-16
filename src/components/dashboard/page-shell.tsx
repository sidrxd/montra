import type { ReactNode } from 'react'
import { getFleet, navCounts } from '@/lib/fleet'
import { Shell, SourceStatus } from './shell'
import { SourceBanner } from './source-banner'
import { Refresh } from './refresh'

export type Fleet = Awaited<ReturnType<typeof getFleet>>

/** The parts every page header and body carry, built once here. */
export interface Chrome {
  /** Header right: read time, Refresh, Auto. */
  right: ReactNode
  /** Source errors, if any. Renders nothing when every source answered. */
  banner: ReactNode
}

/**
 * Every page carries the same sidebar, the same refresh control and the same
 * source warning, so moving between sections never changes where those live.
 * The page itself decides its header, because the header holds its search.
 */
export async function PageShell({
  current, children,
}: {
  current: string
  children: (data: Fleet, chrome: Chrome) => ReactNode
}) {
  const data = await getFleet()
  const { summary, errors, sources } = data

  return (
    <Shell
      current={current}
      counts={navCounts(data)}
      status={<SourceStatus metrics={sources.metrics} kuma={sources.uptimeKuma} />}
    >
      {children(data, {
        right: <Refresh at={summary.generatedAt} />,
        banner: <SourceBanner errors={errors} />,
      })}
    </Shell>
  )
}
