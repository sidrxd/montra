'use server'

import { adminOrReason } from '@/lib/auth/dal'
import { rateLimited } from '@/lib/alerting/changes'
import { addToKuma } from '@/lib/kuma/write'
import { BATCH, EVERY, type AddItem, type AddMode, type AddState } from '@/lib/kuma/plan'

const MODES: readonly string[] = ['test', 'add', 'anyway'] satisfies AddMode[]

/**
 * Look at up to ten addresses and add the ones that answer. The page sends a
 * longer list in turns, so progress shows and no single request runs for minutes.
 *
 * Anyone signed in can call this with anything, so nothing about its shape is assumed.
 */
export async function addToKumaAction(raw: { items: AddItem[]; every: number; mode: AddMode }): Promise<AddState> {
  const auth = await adminOrReason()
  if ('error' in auth) return { error: auth.error }
  const { items, every, mode } = (raw ?? {}) as { items?: unknown; every?: unknown; mode?: unknown }
  if (!Array.isArray(items) || !items.length || items.length > BATCH) return { error: `Send between 1 and ${BATCH} addresses at a time.` }
  if (!EVERY.some((e) => e.value === every)) return { error: 'Choose how often to check.' }
  if (typeof mode !== 'string' || !MODES.includes(mode)) return { error: 'Nothing was asked for.' }
  const clean: AddItem[] = []
  for (const i of items as Array<{ address?: unknown; name?: unknown } | null>) {
    if (typeof i?.address !== 'string' || i.address.length > 500) return { error: 'One of the addresses could not be read.' }
    if (i.name != null && (typeof i.name !== 'string' || i.name.length > 150)) return { error: 'Keep the name under 150 characters.' }
    clean.push({ address: i.address, name: i.name?.trim() || undefined })
  }
  if (rateLimited(auth.user.username)) return { error: 'Too many changes in a minute. Wait a moment.' }
  return addToKuma(clean, every as number, mode as AddMode, auth.user.username)
}
