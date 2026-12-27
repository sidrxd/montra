'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export interface HostOption {
  hostname: string
  product?: string | null
}

/*
  The host field on the Analysis page: a searchable combobox over the Teleport
  inventory rather than a text box.

  Why it matters more here than on a normal form. Every evidence source on this
  page is matched on the host's name — `instance="<host>"` in metrics, `host` in
  logs, the Teleport login for facts. A typo therefore does not produce an
  error. It produces a run in which metrics, logs and host facts all come back
  UNAVAILABLE, which is indistinguishable, on the page and in the reasoning,
  from a host that has genuinely stopped reporting. Choosing from the inventory
  removes the only input on this form that can quietly turn a healthy host into
  an alarming-looking report.

  So selection is deliberately strict: typing filters, but only picking an
  option commits a value. The one exception is an empty inventory — if Teleport
  did not answer, the caller falls back to a plain field rather than leaving an
  operator who knows the name with nothing to type into.
*/

function rank(h: HostOption, needle: string): number {
  if (!needle) return 2
  const n = h.hostname.toLowerCase()
  if (n === needle) return 0
  if (n.startsWith(needle)) return 1
  if (n.includes(needle)) return 2
  if (h.product?.toLowerCase().includes(needle)) return 3
  return -1
}

export function HostSelect({
  value,
  onChange,
  hosts,
  id,
  describedBy,
  disabled,
}: {
  value: string
  onChange: (hostname: string) => void
  hosts: HostOption[]
  id: string
  describedBy?: string
  disabled?: boolean
}) {
  const listId = useId()
  const box = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  // The text in the field. It tracks the committed value except while the menu
  // is open, where it is the search term.
  const [q, setQ] = useState(value)
  const [i, setI] = useState(0)

  const results = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return hosts
      .map((h) => ({ h, r: rank(h, needle) }))
      .filter((x) => x.r >= 0)
      .sort((a, b) => a.r - b.r || a.h.hostname.localeCompare(b.h.hostname))
      .slice(0, 60)
      .map((x) => x.h)
  }, [hosts, q])

  const sel = Math.min(i, Math.max(0, results.length - 1))

  // Clicking anywhere else abandons the search and restores the chosen host,
  // so a half-typed name can never be left sitting in the field.
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (box.current?.contains(e.target as Node)) return
      setOpen(false)
      setQ(value)
    }
    window.addEventListener('pointerdown', onDown)
    return () => window.removeEventListener('pointerdown', onDown)
  }, [open, value])

  const show = () => {
    if (disabled) return
    setQ('')
    setI(0)
    setOpen(true)
  }

  const hide = () => {
    setOpen(false)
    setQ(value)
  }

  const pick = (hostname: string) => {
    onChange(hostname)
    setQ(hostname)
    setOpen(false)
    inputRef.current?.focus()
  }

  const move = (next: number) => {
    setI(next)
    listRef.current?.querySelector<HTMLElement>(`[data-i="${next}"]`)?.scrollIntoView({ block: 'nearest' })
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) return show()
      move(e.key === 'ArrowDown' ? Math.min(sel + 1, results.length - 1) : Math.max(sel - 1, 0))
    } else if (e.key === 'Enter') {
      if (!open) return
      e.preventDefault()
      const h = results[sel]
      if (h) pick(h.hostname)
    } else if (e.key === 'Escape') {
      if (!open) return
      e.preventDefault()
      hide()
    } else if (e.key === 'Tab') {
      if (open) hide()
    }
  }

  return (
    <div ref={box} className="relative">
      <Input
        ref={inputRef}
        id={id}
        value={q}
        disabled={disabled}
        onChange={(e) => {
          if (!open) setOpen(true)
          setQ(e.target.value)
          setI(0)
        }}
        onMouseDown={() => { if (!open) show() }}
        onKeyDown={onKeyDown}
        placeholder={open && value ? value : 'Search the fleet by name or product'}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && results[sel] ? `${listId}-${sel}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        spellCheck={false}
        className="pr-9"
        aria-describedby={describedBy}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-hidden
        disabled={disabled}
        onMouseDown={(e) => { e.preventDefault(); if (open) { hide() } else { show() } }}
        className="absolute inset-y-0 right-0 grid w-9 place-items-center text-text-faint hover:text-text-dim disabled:opacity-50"
      >
        <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label="Hosts"
          className="cabinet absolute z-20 mt-1 max-h-[min(44vh,340px)] w-full overflow-y-auto rounded-[3px] border border-line-soft p-1.5 shadow-lg"
        >
          {results.length === 0 && (
            <li className="px-3 py-2.5 text-[13px] text-text-dim">
              No host matches &ldquo;{q.trim()}&rdquo;.
            </li>
          )}
          {results.map((h, n) => (
            <li
              key={h.hostname}
              id={`${listId}-${n}`}
              data-i={n}
              role="option"
              aria-selected={n === sel}
              onMouseMove={() => n !== sel && setI(n)}
              onClick={() => pick(h.hostname)}
              className={cn(
                'flex min-h-9 cursor-pointer items-center gap-2.5 rounded-[2px] px-2.5 py-1.5',
                n === sel ? 'bg-face-hi' : 'hover:bg-face',
              )}
            >
              <Check className={cn('size-3.5 shrink-0', h.hostname === value ? 'text-live' : 'opacity-0')} aria-hidden />
              <span className="min-w-0 flex-1 truncate font-plate text-[14px] text-text">{h.hostname}</span>
              {h.product && <span className="tape shrink-0">{h.product}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
