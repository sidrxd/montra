import { navCounts, type FleetData } from '@/lib/fleet'
import { ReportFigures } from './nav-figures'

/** Hands the sidebar the figures this page has just read. Every page that calls getFleet renders it. */
export function FleetFigures({ fleet }: { fleet: FleetData }) {
  return <ReportFigures figures={navCounts(fleet)} at={Date.parse(fleet.summary.generatedAt)} />
}
