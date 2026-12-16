import type { ReactNode } from 'react'
import { Mark } from '@/components/dashboard/shell'

/**
 * The door to the hall: one faceplate on the concrete floor, nothing else in
 * the room until you are through it.
 */
export function AuthFrame({
  title, intro, children, foot,
}: { title: string; intro?: ReactNode; children: ReactNode; foot?: ReactNode }) {
  return (
    <main className="flex min-h-screen justify-center px-4 py-12 sm:items-center sm:py-16">
      <div className="w-full max-w-[420px]">
        <div className="mb-5 flex items-center gap-2.5 px-1">
          <Mark />
          <span className="font-plate text-[21px] font-semibold tracking-[0.06em] text-text">MONTRA</span>
        </div>
        <div className="cabinet rounded-[4px] p-[5px]">
          <div className="face rounded-[2px] px-5 pb-6 pt-5 sm:px-6">
            <h1 className="font-plate text-[22px] font-semibold leading-tight tracking-[-0.005em] text-text">{title}</h1>
            {intro && <div className="mt-2 text-[14px] leading-relaxed text-text-dim">{intro}</div>}
            <div className="mt-5">{children}</div>
          </div>
        </div>
        {foot && <div className="mt-4 px-1 text-[13px] leading-relaxed text-text-faint">{foot}</div>}
      </div>
    </main>
  )
}
