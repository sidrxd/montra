import type { ReactNode } from 'react'
import { SOURCE_WORDS, type FieldSource } from '@/lib/settings-view'

/** Where each of a connection's values comes from, field by field. */
export function SourceList({ fields }: { fields: FieldSource[] }) {
  return (
    <section aria-labelledby="sources-title" className="cabinet rounded-[4px] p-[5px]">
      <div className="face rounded-[2px] px-5 pb-5 pt-4">
        <h2 id="sources-title" className="font-plate text-[18px] font-semibold text-text">Where each value comes from</h2>
        <p className="mt-1.5 max-w-[70ch] text-[14px] leading-relaxed text-text-dim">
          A value saved in MONTRA wins over the server’s environment, which wins over a built-in default.
        </p>
        <dl className="mt-3 divide-y divide-line-soft rounded-[3px] bg-rail">
          {fields.map((f) => (
            <div key={f.label} className="flex items-center justify-between gap-3 px-3 py-2">
              <dt className="text-[14px] text-text">{f.label}</dt>
              <dd><span className="tape">{SOURCE_WORDS[f.source]}</span></dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}

/** Steps to get what the form asks for. Numbered because they are a sequence. */
export function HowTo({ title, steps, after }: { title: string; steps: ReactNode[]; after?: ReactNode }) {
  return (
    <section aria-labelledby="howto-title" className="cabinet rounded-[4px] p-[5px]">
      <div className="face rounded-[2px] px-5 pb-5 pt-4">
        <h2 id="howto-title" className="font-plate text-[18px] font-semibold text-text">{title}</h2>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-[14px] leading-relaxed text-text-dim marker:text-text-faint">
          {steps.map((s, i) => <li key={i}>{s}</li>)}
        </ol>
        {after && <div className="mt-3 max-w-[78ch] text-[14px] leading-relaxed text-text-dim">{after}</div>}
      </div>
    </section>
  )
}

export function Cmd({ children }: { children: ReactNode }) {
  return <code className="rounded-[2px] bg-rail px-1.5 py-0.5 text-[12.5px] text-text">{children}</code>
}
