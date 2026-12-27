import { getHostHistory, windowFromSearch } from '@/lib/host-history'
import { DEFAULT_RANGE, type HostHistory } from '@/lib/history/model'
import { SourceError } from '@/lib/teleport'
import { HistoryPanel, type Selection } from './history-panel'

/**
 * The first window, read on the server so it arrives with the page rather than after it. The
 * range and any zoom come from the address bar, so a pasted link opens on the same stretch.
 */
export async function HistoryRegion({ instance, search }: {
  instance: string
  search: { range?: string; from?: string; to?: string }
}) {
  // A zoom that makes no sense (a hand-edited link) falls back to the default range.
  const asked = (await windowFromSearch(search)) ?? (await windowFromSearch({ range: DEFAULT_RANGE }))!
  const sel: Selection = asked.zoom ? { range: asked.range, ...asked.zoom } : { range: asked.range }
  let data: HostHistory | null = null
  let error: string | null = null
  try {
    data = await getHostHistory(instance, asked.w)
  } catch (e) {
    error = e instanceof SourceError ? e.message : 'The metrics store could not be read.'
  }
  return <HistoryPanel instance={instance} initial={data} initialError={error} initialSel={sel} />
}

/**
 * While the first window is read: the toolbar and the displays already at their final size,
 * filled with blanking plates, so nothing moves when the traces arrive.
 */
export function HistorySkeleton() {
  const display = (k: number) => (
    <div key={k} className="cabinet rounded-[4px] p-[5px]">
      <div className="flex h-9 items-center px-2"><span className="h-3 w-16 rounded-[2px] bg-face-hi" /></div>
      <div className="face rounded-[2px] p-2">
        <div className="scope h-[182px]" />
        <span className="mt-2 block h-3 w-2/3 rounded-[2px] bg-rail" />
      </div>
    </div>
  )
  return (
    <section aria-busy="true" aria-label="History" className="space-y-5">
      <div className="cabinet rounded-[4px] p-[5px]">
        <div className="face flex h-12 items-center gap-3 rounded-[2px] px-3">
          <span className="font-plate text-[18px] font-semibold text-text">History</span>
          <span className="led" data-on="locate" data-blink aria-hidden />
          <span className="text-[13px] text-text-faint" role="status">Reading the metrics store</span>
        </div>
      </div>
      <div className="grid gap-5 xl:grid-cols-2">{[0, 1, 2, 3].map(display)}</div>
    </section>
  )
}
