import 'server-only'
import { FLOOR_MINUTES } from '../schedule'
import type { Template } from '../template'
import type { Category, Schedule, Tier } from '../types'
import { GENERIC } from './generic'
import { CLOUD } from './cloud'
import { MAPS } from './maps'
import { MESSAGING } from './messaging'
import { PUSH } from './push'
import { PAYMENTS } from './payments'
import { AI } from './ai'
import { KYC } from './kyc'
import { OPS } from './ops'

/** Every kind of check MONTRA knows, in category order. Only verified entries are listed. */
export const CATALOG: Template[] = [...CLOUD, ...MAPS, ...MESSAGING, ...PUSH, ...PAYMENTS, ...AI, ...KYC, ...OPS, ...GENERIC]

const byId = new Map<string, Template>()
for (const t of CATALOG) {
  if (byId.has(t.id)) throw new Error(`Duplicate check kind ${t.id}`)
  byId.set(t.id, t)
}

export const templateFor = (id: string) => byId.get(id)

/** The most often a check of this kind may run, in minutes. */
export const floorFor = (t: Template) => Math.max(FLOOR_MINUTES[t.tier], t.floorMinutes ?? 0)

/** What a browser may see of a template: no functions, no patterns. */
export interface TemplateInfo {
  id: string; name: string; provider: string; category: Category; what: string; docs: string
  verified: 'docs' | 'live'; tier: Tier; unitCost?: string; defaultSchedule: Schedule
  leastPrivilege?: string; caveat?: string; floor: number
  fields: Array<{ key: string; label: string; secret?: boolean; required?: boolean; placeholder?: string; hint?: string; options?: string[]; multiline?: boolean; says?: string }>
}

export function templateInfo(t: Template): TemplateInfo {
  return {
    id: t.id, name: t.name, provider: t.provider, category: t.category, what: t.what, docs: t.docs, verified: t.verified,
    tier: t.tier, unitCost: t.unitCost, defaultSchedule: t.defaultSchedule, leastPrivilege: t.leastPrivilege, caveat: t.caveat, floor: floorFor(t),
    fields: t.fields.map((f) => ({ key: f.key, label: f.label, secret: f.secret, required: f.required, placeholder: f.placeholder, hint: f.hint, options: f.options, multiline: f.multiline, says: f.pattern?.says })),
  }
}
