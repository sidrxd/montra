import type { ReactNode } from 'react'
import { Shell } from '@/components/dashboard/shell'

/**
 * Every signed-in page. Moving between them swaps only what is inside, so the
 * sidebar, its figures and the signed-in name stay on screen while a page loads.
 * Sign-in and set-up live outside this folder and have no sidebar.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return <Shell>{children}</Shell>
}
