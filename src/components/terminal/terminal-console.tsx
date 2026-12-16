'use client'

import { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import '@xterm/xterm/css/xterm.css'

/**
 * The console: a dark display on a faceplate, like every other screen in the
 * hall. Output arrives as server-sent events; keystrokes go back in small
 * batches. Leaving the page ends the session, and with it the Teleport sign-in.
 */

type Phase = 'starting' | 'live' | 'ended' | 'error'

const THEME = {
  background: '#0a0908',
  foreground: '#ece9e1',
  cursor: '#6aa6ff',
  cursorAccent: '#0a0908',
  selectionBackground: 'rgba(106, 166, 255, 0.32)',
  black: '#0c0b0a', red: '#e5604d', green: '#5cb87f', yellow: '#e8b04a',
  blue: '#6aa6ff', magenta: '#c58fd6', cyan: '#6cc4c4', white: '#d8d4ca',
  brightBlack: '#6b675f', brightRed: '#f07a68', brightGreen: '#79cf98', brightYellow: '#f2c66e',
  brightBlue: '#8dbbff', brightMagenta: '#d8a9e6', brightCyan: '#8fd8d8', brightWhite: '#f6f4ee',
}

const KEYS: { label: string; seq: string }[] = [
  { label: 'Esc', seq: '\x1b' }, { label: 'Tab', seq: '\t' }, { label: 'Ctrl C', seq: '\x03' },
  { label: '↑', seq: '\x1b[A' }, { label: '↓', seq: '\x1b[B' }, { label: '←', seq: '\x1b[D' }, { label: '→', seq: '\x1b[C' },
]

const JSON_HEADERS = { 'content-type': 'application/json' }
const REMEMBER = 'montra.teleportUser'

export function TerminalConsole({ host, login }: { host?: string; login?: string }) {
  const screen = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const idRef = useRef<string | null>(null)
  const [phase, setPhase] = useState<Phase>('starting')
  const [note, setNote] = useState('')
  const [run, setRun] = useState(0)

  useEffect(() => {
    const el = screen.current
    if (!el) return
    let disposed = false
    const abort = new AbortController()
    const term = new Terminal({
      fontFamily: 'ui-monospace, "Cascadia Mono", Consolas, "Liberation Mono", monospace',
      fontSize: 13.5, lineHeight: 1.15, cursorBlink: true, scrollback: 5000, theme: THEME,
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.loadAddon(new WebLinksAddon((_e, uri) => window.open(uri, '_blank', 'noopener,noreferrer')))
    term.open(el)
    fit.fit()
    term.focus()
    termRef.current = term
    setPhase('starting')
    setNote('')

    let queue = ''
    let timer: number | null = null
    const post = (body: object) => {
      const id = idRef.current
      if (!id) return
      fetch(`/api/terminal/${id}`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) }).catch(() => {})
    }
    const flush = () => { timer = null; if (queue) { const d = queue; queue = ''; post({ d }) } }
    const onData = term.onData((d) => { queue += d; timer ??= window.setTimeout(flush, 12) })
    let sizeTimer: number | null = null
    const onResize = term.onResize(({ cols, rows }) => {
      if (sizeTimer) window.clearTimeout(sizeTimer)
      sizeTimer = window.setTimeout(() => post({ cols, rows }), 120)
    })
    const ro = new ResizeObserver(() => { try { fit.fit() } catch { /* hidden */ } })
    ro.observe(el)

    const handle = (frame: string) => {
      let event = 'message'
      let data = ''
      for (const line of frame.split('\n')) {
        if (line.startsWith('event: ')) event = line.slice(7)
        else if (line.startsWith('data: ')) data += line.slice(6)
      }
      if (!data) return
      const value = JSON.parse(data) as string
      if (event === 'end') { setNote(value); setPhase('ended') }
      else if (event === 'teleport-user') { try { localStorage.setItem(REMEMBER, value) } catch { /* private mode */ } }
      else term.write(value)
    }

    ;(async () => {
      let teleportUser = ''
      try { teleportUser = localStorage.getItem(REMEMBER) ?? '' } catch { /* private mode */ }
      // Not aborted on unmount: the server creates the session either way, so let
      // the reply arrive and end that session at once if this page has moved on.
      const res = await fetch('/api/terminal', {
        method: 'POST', headers: JSON_HEADERS,
        body: JSON.stringify({ cols: term.cols, rows: term.rows, teleportUser, host, login }),
      })
      const made = (await res.json().catch(() => ({}))) as { id?: string; error?: string }
      if (disposed) {
        if (made.id) fetch(`/api/terminal/${made.id}`, { method: 'DELETE', keepalive: true }).catch(() => {})
        return
      }
      if (!res.ok || !made.id) { setNote(made.error ?? 'The terminal could not start.'); setPhase('error'); return }
      idRef.current = made.id
      const stream = await fetch(`/api/terminal/${made.id}`, { signal: abort.signal, cache: 'no-store' })
      if (!stream.ok || !stream.body) {
        const why = (await stream.json().catch(() => ({}))) as { error?: string }
        setNote(why.error ?? 'The terminal could not connect.'); setPhase('error'); return
      }
      setPhase('live')
      const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader()
      let buf = ''
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        buf += value
        let cut: number
        while ((cut = buf.indexOf('\n\n')) >= 0) { handle(buf.slice(0, cut)); buf = buf.slice(cut + 2) }
      }
      if (!disposed) setPhase((p) => (p === 'live' ? 'ended' : p))
    })().catch(() => {
      if (!disposed) { setNote((n) => n || 'The connection to MONTRA dropped.'); setPhase((p) => (p === 'error' ? p : 'ended')) }
    })

    return () => {
      disposed = true
      abort.abort()
      onData.dispose()
      onResize.dispose()
      ro.disconnect()
      const id = idRef.current
      idRef.current = null
      if (id) fetch(`/api/terminal/${id}`, { method: 'DELETE', keepalive: true }).catch(() => {})
      termRef.current = null
      term.dispose()
    }
  }, [run, host, login])

  const send = (seq: string) => { termRef.current?.input(seq, true); termRef.current?.focus() }
  const end = () => {
    const id = idRef.current
    if (id) fetch(`/api/terminal/${id}`, { method: 'DELETE' }).catch(() => {})
  }

  const lamp = phase === 'live' ? 'live' : phase === 'error' ? 'alarm' : phase === 'starting' ? 'locate' : undefined
  const status = {
    starting: 'Starting a session',
    live: 'Session open. Your Teleport sign-in stays for the day; this terminal ends when you leave the page.',
    ended: note || 'Session ended.',
    error: note || 'The terminal could not start.',
  }[phase]

  return (
    <section aria-label="Terminal" className="cabinet rounded-[4px] p-[5px]">
      <div className="face flex flex-wrap items-center gap-x-3 gap-y-2 rounded-t-[2px] px-4 py-2.5">
        <span className="led" data-on={lamp} data-blink={phase === 'starting' ? '' : undefined} aria-hidden />
        <p role="status" className="min-w-0 flex-1 text-[13.5px] text-text-dim">{status}</p>
        {phase === 'live' ? (
          <button type="button" className="switch" onClick={end}>End session</button>
        ) : phase !== 'starting' ? (
          <button type="button" className="switch border-cabinet-edge bg-cabinet text-text" onClick={() => setRun((r) => r + 1)}>New session</button>
        ) : null}
      </div>
      <div className="rounded-b-[2px] bg-[#0a0908] p-2">
        <div
          ref={screen}
          className="h-[clamp(340px,calc(100dvh-var(--head-h)-210px),1600px)] w-full"
          onClick={() => termRef.current?.focus()}
        />
      </div>
      {/* Phones have no Esc, Tab, Ctrl or arrows; these stand in for them. */}
      <div className="hidden flex-wrap gap-1 px-1 pt-1.5 pointer-coarse:flex" aria-label="Terminal keys">
        {KEYS.map((k) => (
          <button key={k.label} type="button" className="switch h-10 min-w-10 justify-center border-cabinet-edge bg-cabinet px-2 text-text" onClick={() => send(k.seq)}>
            {k.label}
          </button>
        ))}
      </div>
    </section>
  )
}
