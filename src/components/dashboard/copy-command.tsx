'use client'

import { useState } from 'react'
import { Check, Copy } from 'lucide-react'

/**
 * The hand-off to the terminal. The command is selectable in one click, and
 * the button puts it on the clipboard and says so.
 */
export function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      // Clipboard refused (insecure origin or denied). The text stays selectable.
    }
  }

  return (
    <span className="ml-auto inline-flex items-center gap-1 rounded-[3px] bg-rail pl-2.5 shadow-[inset_0_1px_2px_var(--field-inset)]">
      <code className="select-all py-1.5 text-[13px] text-text-dim">{command}</code>
      <button
        type="button"
        onClick={copy}
        className="grid size-9 place-items-center rounded-[2px] text-text-faint hover:text-text"
        aria-label={copied ? 'Copied' : `Copy ${command}`}
        title={copied ? 'Copied' : 'Copy to clipboard'}
      >
        {copied ? <Check className="size-4 text-live" aria-hidden /> : <Copy className="size-4" aria-hidden />}
      </button>
      <span className="sr-only" aria-live="polite">{copied ? 'Copied to clipboard' : ''}</span>
    </span>
  )
}
