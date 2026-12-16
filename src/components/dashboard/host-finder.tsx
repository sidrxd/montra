'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Search } from 'lucide-react'
import { cloudName } from '@/lib/host-state'
import { cn } from '@/lib/utils'

/*
  Find a host from any page: Ctrl+K (or ⌘K), or the button in the sidebar.
  It is the one search that works everywhere, including the pages that have no
  list of their own (a host's detail page, Clusters). Each list page keeps its
  own search field for narrowing what is already on screen.
*/

interface Lite {
  hostname: string
  teleportName: string
  product: string | null
  cloud: string | null
  environment: string | null
}

const OPEN = 'fleet:find'

export function FindButton({ variant }: { variant: 'side' | 'strip' }) {
  const open = () => window.dispatchEvent(new Event(OPEN))
  if (variant === 'strip') {
    return (
      <button type="button" onClick={open} aria-label="Find a host" className="switch size-11 justify-center px-0">
        <Search className="size-[18px]" aria-hidden />
      </button>
    )
  }
  return (
    <button
      type="button"
      onClick={open}
      aria-label="Find a host (Ctrl K)"
      title="Find a host (Ctrl K)"
      className="field flex w-full items-center justify-center gap-2 text-left text-[14px] text-text-faint hover:text-text-dim md:justify-start md:px-2.5"
    >
      <Search className="size-4 shrink-0" aria-hidden />
      <span className="hidden flex-1 md:inline">Find a host</span>
      <kbd className="kbd hidden md:inline-block" aria-hidden>Ctrl K</kbd>
    </button>
  )
}

function rank(h: Lite, needle: string) {
  if (!needle) return 3
  const n = h.hostname.toLowerCase()
  if (n === needle) return 0
  if (n.startsWith(needle)) return 1
  if (n.includes(needle) || h.teleportName.toLowerCase().includes(needle)) return 2
  if ([h.product, h.environment, h.cloud && cloudName(h.cloud)].some((v) => v?.toLowerCase().includes(needle))) return 3
  return -1
}

export function HostFinder() {
  const ref = useRef<HTMLDialogElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const router = useRouter()
  const listId = useId()
  const [q, setQ] = useState('')
  const [hosts, setHosts] = useState<Lite[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [i, setI] = useState(0)

  const load = useCallback(() => {
    setFailed(false)
    fetch('/api/hosts')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Lite[]) => setHosts(d))
      .catch(() => setFailed(true))
  }, [])

  const open = useCallback(() => {
    const d = ref.current
    if (!d || d.open) return
    d.showModal()
    setI(0)
    if (!hosts) load()
  }, [hosts, load])

  useEffect(() => {
    const onOpen = () => open()
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        open()
        return
      }
      // "/" belongs to the page's own search when it has one.
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const t = e.target as HTMLElement | null
        if (t?.closest('input, textarea, select, [contenteditable="true"]')) return
        if (document.querySelector('[data-page-search]')) return
        e.preventDefault()
        open()
      }
    }
    window.addEventListener(OPEN, onOpen)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener(OPEN, onOpen)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const results = useMemo(() => {
    if (!hosts) return []
    const needle = q.trim().toLowerCase()
    return hosts
      .map((h) => ({ h, r: rank(h, needle) }))
      .filter((x) => x.r >= 0)
      .sort((a, b) => a.r - b.r || a.h.hostname.localeCompare(b.h.hostname))
      .slice(0, 60)
      .map((x) => x.h)
  }, [hosts, q])

  const sel = Math.min(i, Math.max(0, results.length - 1))

  const go = (href: string) => {
    ref.current?.close()
    router.push(href)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = e.key === 'ArrowDown' ? Math.min(sel + 1, results.length - 1) : Math.max(sel - 1, 0)
      setI(next)
      listRef.current?.querySelector<HTMLElement>(`[data-i="${next}"]`)?.scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const h = results[sel]
      if (h) go(`/hosts/${encodeURIComponent(h.hostname)}`)
      else if (q.trim()) go(`/hosts?q=${encodeURIComponent(q.trim())}`)
    }
  }

  return (
    <dialog
      ref={ref}
      aria-label="Find a host"
      onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close() }}
      className="cabinet m-auto mt-[10vh] w-[min(600px,calc(100vw-24px))] max-w-none overflow-hidden rounded-[4px] p-0 text-text backdrop:bg-[var(--backdrop)]"
    >
      <div className="flex items-center gap-2.5 border-b border-line-soft px-4">
        <Search className="size-[18px] shrink-0 text-text-faint" aria-hidden />
        <input
          autoFocus
          value={q}
          onChange={(e) => { setQ(e.target.value); setI(0) }}
          onKeyDown={onKeyDown}
          placeholder="Find a host by name, product or cloud"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={results[sel] ? `${listId}-${sel}` : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          className="h-14 min-w-0 flex-1 bg-transparent text-[16px] text-text outline-none placeholder:text-text-faint"
        />
        <kbd className="kbd hidden sm:block">Esc</kbd>
      </div>

      <ul ref={listRef} id={listId} role="listbox" aria-label="Hosts" className="max-h-[min(52vh,440px)] overflow-y-auto p-1.5">
        {!hosts && !failed && (
          <li className="flex h-11 items-center gap-2.5 px-3 text-[14px] text-text-dim">
            <span className="led" data-on="locate" data-blink aria-hidden /> Asking Teleport for its inventory
          </li>
        )}
        {failed && (
          <li className="flex h-11 items-center justify-between gap-3 px-3 text-[14px] text-text-dim">
            Teleport did not answer. If MONTRA’s own sign-in has expired, run tsh login on the machine running it.
            <button type="button" className="switch" onClick={load}>Try again</button>
          </li>
        )}
        {hosts && results.length === 0 && (
          <li className="px-3 py-3 text-[14px] text-text-dim">No host matches &ldquo;{q}&rdquo;.</li>
        )}
        {results.map((h, n) => (
          <li
            key={h.hostname}
            id={`${listId}-${n}`}
            data-i={n}
            role="option"
            aria-selected={n === sel}
            onMouseMove={() => n !== sel && setI(n)}
            onClick={() => go(`/hosts/${encodeURIComponent(h.hostname)}`)}
            className={cn(
              'flex min-h-11 cursor-pointer items-center gap-3 rounded-[2px] px-3 py-1.5',
              n === sel ? 'bg-face-hi' : 'hover:bg-face',
            )}
          >
            <span className="led" data-on={n === sel ? 'locate' : undefined} aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="font-plate block truncate text-[16px] font-medium text-text">{h.hostname}</span>
              {h.teleportName !== h.hostname && (
                <span className="block truncate text-[12.5px] text-text-faint">{h.teleportName}</span>
              )}
            </span>
            {h.product && <span className="tape hidden sm:inline-flex">{h.product}</span>}
            <span className="hidden w-24 truncate text-right text-[13px] text-text-faint sm:block">{h.cloud ? cloudName(h.cloud) : ''}</span>
          </li>
        ))}
      </ul>

      <div className="flex items-center justify-between gap-3 border-t border-line-soft px-4 py-2.5 text-[13px] text-text-faint">
        <span className="hidden sm:inline">
          <kbd className="kbd">↑</kbd> <kbd className="kbd">↓</kbd> to move, <kbd className="kbd">Enter</kbd> to open
        </span>
        {q.trim() && (
          <button
            type="button"
            onClick={() => go(`/hosts?q=${encodeURIComponent(q.trim())}`)}
            className="ml-auto text-text-dim hover:text-text hover:underline"
          >
            Show every match on Hosts
          </button>
        )}
      </div>
    </dialog>
  )
}
