import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** A cabinet holding one faceplate, with a title. The panel every Alerts page is made of. */
export function Cab({ title, id, right, children, pad = true, tone }: { title?: ReactNode; id?: string; right?: ReactNode; children: ReactNode; pad?: boolean; tone?: 'alarm' | 'warn' }) {
  return (
    <section aria-labelledby={title && id ? id : undefined} className="cabinet rounded-[4px] p-[5px]">
      <div className={cn('face rounded-[2px]', pad && 'px-5 pb-5 pt-4')}>
        {title && (
          <div className={cn('mb-3 flex flex-wrap items-center gap-x-3 gap-y-2', !pad && 'px-5 pt-4')}>
            {tone && <span className="led" data-on={tone} aria-hidden />}
            <h2 id={id} className="font-plate text-[18px] font-semibold text-text">{title}</h2>
            {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
          </div>
        )}
        {children}
      </div>
    </section>
  )
}

export function KV({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <dl className="divide-y divide-line-soft rounded-[3px] bg-rail">
      {rows.map(([k, v]) => (
        <div key={k} className="grid gap-x-4 gap-y-0.5 px-3 py-2 sm:grid-cols-[180px_minmax(0,1fr)]">
          <dt className="text-[13px] text-text-dim">{k}</dt>
          <dd className="min-w-0 break-words text-[14px] text-text">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Tapes({ map, skip = [] }: { map: Record<string, string> | null | undefined; skip?: string[] }) {
  const e = Object.entries(map ?? {}).filter(([k]) => !skip.includes(k))
  if (!e.length) return <span className="text-[13px] text-text-faint">none</span>
  return (
    <span className="flex flex-wrap gap-1">
      {e.map(([k, v]) => <span key={k} className="tape max-w-full truncate" title={`${k}=${v}`}>{k}={v.length > 60 ? v.slice(0, 57) + '…' : v}</span>)}
    </span>
  )
}

export function Code({ children }: { children: ReactNode }) {
  return <pre className="max-h-[360px] overflow-auto whitespace-pre-wrap break-words rounded-[3px] bg-rail px-3 py-2 font-mono text-[12.5px] leading-relaxed text-text">{children}</pre>
}

/** The lamp for a rule's evaluator state. Paused or broken is hatched: not watching, which is not calm. */
export function StateLamp({ state }: { state: string }) {
  const on = state === 'firing' ? 'alarm' : state === 'pending' ? 'warn' : state === 'inactive' ? 'live' : undefined
  return <span className={cn('led shrink-0', !on && 'hatch')} data-on={on} aria-hidden />
}

export const STATE_WORD: Record<string, string> = {
  firing: 'Firing', pending: 'Pending', inactive: 'Normal', nodata: 'No data', error: 'Error', paused: 'Paused', unknown: 'Unknown',
}

/** Line diff of two JSON values, for "what changed" views. */
export function Diff({ before, after }: { before: unknown; after: unknown }) {
  const a = before == null ? [] : JSON.stringify(before, null, 2).split('\n')
  const b = after == null ? [] : JSON.stringify(after, null, 2).split('\n')
  const lines = diffLines(a, b)
  return (
    <pre className="max-h-[420px] overflow-auto rounded-[3px] bg-rail px-3 py-2 font-mono text-[12px] leading-relaxed">
      {lines.map((l, i) => (
        <div key={i} className={l.t === '+' ? 'bg-[color-mix(in_srgb,var(--live-lamp)_16%,transparent)] text-text' : l.t === '-' ? 'bg-[color-mix(in_srgb,var(--alarm)_16%,transparent)] text-text' : 'text-text-faint'}>
          {l.t === ' ' ? '  ' : `${l.t} `}{l.s}
        </div>
      ))}
    </pre>
  )
}

/** A small LCS diff; only changed regions and 2 lines of context are kept. */
function diffLines(a: string[], b: string[]): Array<{ t: ' ' | '+' | '-'; s: string }> {
  const n = a.length, m = b.length
  if (n * m > 4_000_000) return [...a.map((s) => ({ t: '-' as const, s })), ...b.map((s) => ({ t: '+' as const, s }))]
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const out: Array<{ t: ' ' | '+' | '-'; s: string }> = []
  let i = 0, j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push({ t: ' ', s: a[i] }); i++; j++ }
    else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ t: '-', s: a[i++] })
    else out.push({ t: '+', s: b[j++] })
  }
  while (i < n) out.push({ t: '-', s: a[i++] })
  while (j < m) out.push({ t: '+', s: b[j++] })
  const keep = new Set<number>()
  out.forEach((l, k) => { if (l.t !== ' ') for (let d = -2; d <= 2; d++) keep.add(k + d) })
  const res: Array<{ t: ' ' | '+' | '-'; s: string }> = []
  let gap = false
  out.forEach((l, k) => {
    if (keep.has(k)) { res.push(l); gap = false } else if (!gap) { res.push({ t: ' ', s: '…' }); gap = true }
  })
  return res.length ? res : [{ t: ' ', s: '(no difference)' }]
}

export function when(iso?: string | number): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? String(iso) : d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
}

export function ago(iso?: string): string {
  if (!iso) return ''
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 0) { const f = -s; return f < 3600 ? `in ${Math.round(f / 60)} min` : f < 86400 ? `in ${Math.round(f / 3600)} h` : `in ${Math.round(f / 86400)} d` }
  return s < 90 ? `${s} s ago` : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 172800 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`
}
