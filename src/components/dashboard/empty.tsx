import type { ReactNode } from 'react'

/**
 * An empty slot: hatched, because nothing is there to read, with what to do next.
 * Empty states always say the next step, never just "no data".
 */
export function Empty({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="cabinet rounded-[4px] p-[5px]">
      <div className="overflow-hidden rounded-[2px] bg-rail">
        <span className="hatch block h-2 w-full" aria-hidden />
        <div className="flex flex-col items-start gap-1.5 px-6 py-6">
          <p className="font-plate text-[17px] font-semibold text-text">{title}</p>
          <p className="max-w-[60ch] text-[14px] leading-relaxed text-text-dim">{body}</p>
          {action}
        </div>
      </div>
    </div>
  )
}
