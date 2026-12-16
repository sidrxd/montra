import { Shell, TopBar } from './shell'

/**
 * `tsh ls` takes a second or two. Until it answers, slots are filled with
 * blanking plates, the panel a data centre puts in a slot that holds no
 * server. The header is already in place, at the height it will have, so
 * nothing jumps when the units arrive. Navigation works immediately.
 *
 * With a title it stands in for a list page; without, for the floor.
 */
export function FleetSkeleton({ title }: { title?: string }) {
  const cab = (bays: number[], span = '') => (
    <div className={`cabinet w-full min-w-0 rounded-[4px] p-[5px] ${span}`}>
      <div className="flex h-8 items-center px-2">
        <span className="h-3 w-20 rounded-[2px] bg-face-hi" />
      </div>
      <div className="flex flex-col sm:grid sm:grid-cols-[repeat(auto-fit,minmax(212px,1fr))]">
        {bays.map((n, i) => (
          <div key={i} className="flex bg-rail">
            <span className="rail" />
            <div className="flex w-full flex-col gap-px py-px">
              {Array.from({ length: n }).map((_, j) => <span key={j} className="blank block h-8 sm:h-[19px]" />)}
            </div>
            <span className="rail" />
          </div>
        ))}
      </div>
    </div>
  )

  const current = title ? undefined : '/'

  return (
    <Shell current={current} status={<span>Reading Teleport</span>}>
      <TopBar
        title={title ?? 'Reading the floor'}
        toolbar={
          <div className="flex items-center gap-2" aria-hidden>
            <span className="field block w-full opacity-60 sm:w-64" />
            <span className="field hidden w-40 opacity-40 sm:block" />
            <span className="field hidden w-40 opacity-40 sm:block" />
          </div>
        }
      />
      <div className="px-5 pb-16 pt-5 md:px-7" aria-busy="true">
        <p className="mb-5 text-[14px] text-text-faint" role="status">Asking Teleport for its inventory</p>
        {title ? (
          <div className="cabinet rounded-[4px] p-[5px]">
            <div className="flex flex-col gap-px bg-rail">
              {Array.from({ length: 12 }).map((_, j) => <span key={j} className="blank block h-11" />)}
            </div>
          </div>
        ) : (
          <div className="@container">
            <div className="grid grid-cols-1 items-start gap-x-3 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(220px,1fr))]">
            {cab([10], '@max-[683px]:col-span-full')}
            {cab([23, 22], 'sm:col-span-2')}
            {cab([19])}
            {cab([14])}
            </div>
          </div>
        )}
      </div>
    </Shell>
  )
}
