'use client'

import { useTransition, type ReactNode } from 'react'
import { signOut } from '@/lib/auth/actions'

/**
 * Sign out, then load the sign-in page from scratch. A soft navigation would
 * keep the previous pages alive (hidden) for instant back/forward, so a
 * signed-out screen would still hold the last account list in memory.
 */
export function SignOutButton({ className, children, title }: { className: string; children: ReactNode; title?: string }) {
  const [pending, start] = useTransition()
  return (
    <button
      type="button"
      title={title}
      disabled={pending}
      className={className}
      onClick={() => start(async () => {
        await signOut()
        window.location.replace('/login')
      })}
    >
      {children}
    </button>
  )
}
