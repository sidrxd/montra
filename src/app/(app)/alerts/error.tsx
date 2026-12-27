'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { Empty } from '@/components/dashboard/empty'

/**
 * The Alerts pages read Grafana directly and throw when it fails, rather than show a page
 * built from half the data. The usual cause is passing: Grafana keeps its alerting in SQLite,
 * which answers "database is locked" under load even after MONTRA's retries.
 */
export default function AlertsError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => { console.error(error) }, [error])
  const digest = error instanceof Error && 'digest' in error ? String((error as Error & { digest?: string }).digest ?? '') : ''
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6">
      <Empty
        title="Grafana did not answer this time"
        body={`MONTRA could not read alerting from Grafana. It is usually busy for a moment (it keeps alerting in a database that locks under load), so trying again normally works. If it keeps failing, check the connection under Settings › Connections › Grafana.${digest ? ` Reference for the server log: ${digest}.` : ''}`}
        action={
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="switch border-cabinet-edge bg-cabinet text-text" onClick={() => retry()}>Try again</button>
            <Link href="/" className="switch">MONTRA overview</Link>
            <Link href="/settings/connections/grafana" className="switch">Grafana connection</Link>
          </div>
        }
      />
    </div>
  )
}
