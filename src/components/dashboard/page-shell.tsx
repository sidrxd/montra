import type { ReactNode } from 'react'
import { getFleet, type FleetData } from '@/lib/fleet'
import { SourceBanner } from './source-banner'
import { FleetFigures } from './fleet-figures'
import { Refresh } from './refresh'

export type Fleet = FleetData

/** The parts every page header and body carry, built once here. */
export interface Chrome {
  /** Header right: read time, Refresh, Auto. */
  right: ReactNode
  /** Source errors, if any. Renders nothing when every source answered. */
  banner: ReactNode
}

/**
 * Every page built on the fleet carries the same refresh control and the same
 * source warning. The page itself decides its header, because the header holds
 * its search. The sidebar is not here: it is the layout's.
 */
export async function PageShell({ children }: { children: (data: Fleet, chrome: Chrome) => ReactNode }) {
  const data = await getFleet()
  return (
    <>
      <FleetFigures fleet={data} />
      {children(data, {
        right: <Refresh at={data.summary.generatedAt} />,
        banner: <SourceBanner errors={data.errors} />,
      })}
    </>
  )
}
