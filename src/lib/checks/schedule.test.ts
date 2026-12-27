// Run: node --test src/lib/checks/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describeSchedule, intervalMinutes, nextRun, runsPerMonth, scheduleProblems, spreadMs } from './schedule.ts'

const at = (iso: string) => Date.parse(iso)
const iso = (ms: number) => new Date(ms).toISOString()

test('daily: the next 07:00 IST', () => {
  const s = { kind: 'daily', at: '07:00' } as const
  assert.equal(iso(nextRun(s, at('2026-12-16T00:00:00Z'))), '2026-12-16T01:30:00.000Z') // 05:30 IST -> 07:00 IST
  assert.equal(iso(nextRun(s, at('2026-12-16T01:29:59.999Z'))), '2026-12-16T01:30:00.000Z')
  assert.equal(iso(nextRun(s, at('2026-12-16T01:30:00Z'))), '2026-12-17T01:30:00.000Z') // strictly after
})

test('daily across IST midnight', () => {
  const s = { kind: 'daily', at: '00:30' } as const
  assert.equal(iso(nextRun(s, at('2026-12-16T18:29:00Z'))), '2026-12-16T19:00:00.000Z') // 23:59 IST -> 00:30 IST next day
})

test('every N minutes lines up with IST midnight', () => {
  assert.equal(iso(nextRun({ kind: 'every', minutes: 15 }, at('2026-12-16T01:31:00Z'))), '2026-12-16T01:45:00.000Z') // 07:01 -> 07:15 IST
  assert.equal(iso(nextRun({ kind: 'every', minutes: 360 }, at('2026-12-16T00:29:00Z'))), '2026-12-16T00:30:00.000Z') // 05:59 -> 06:00 IST
  assert.equal(iso(nextRun({ kind: 'every', minutes: 360 }, at('2026-12-16T00:30:00Z'))), '2026-12-16T06:30:00.000Z') // 06:00 -> 12:00 IST
  assert.equal(iso(nextRun({ kind: 'every', minutes: 60 }, at('2026-12-16T00:00:00Z'))), '2026-12-16T00:30:00.000Z') // 05:30 -> 06:00 IST
})

test('weekly: Monday 07:00 IST', () => {
  const s = { kind: 'weekly', day: 1, at: '07:00' } as const
  assert.equal(iso(nextRun(s, at('2026-12-16T00:00:00Z'))), '2026-12-21T01:30:00.000Z') // Wed -> next Mon
  assert.equal(iso(nextRun(s, at('2026-12-14T01:00:00Z'))), '2026-12-14T01:30:00.000Z') // Mon 06:30 -> same day
  assert.equal(iso(nextRun(s, at('2026-12-14T01:30:00Z'))), '2026-12-21T01:30:00.000Z') // Mon 07:00 -> a week on
  assert.equal(iso(nextRun({ kind: 'weekly', day: 0, at: '23:30' }, at('2026-12-20T17:59:00Z'))), '2026-12-20T18:00:00.000Z') // Sun 23:29 -> 23:30 IST
})

test('the spread delays a run inside its slot and never skips it', () => {
  const s = { kind: 'daily', at: '07:00' } as const
  assert.equal(iso(nextRun(s, at('2026-12-16T01:29:00Z'), 30_000)), '2026-12-16T01:30:30.000Z')
  assert.equal(iso(nextRun(s, at('2026-12-16T01:30:15Z'), 30_000)), '2026-12-16T01:30:30.000Z') // slot started, offset not yet reached
  assert.equal(iso(nextRun(s, at('2026-12-16T01:30:30Z'), 30_000)), '2026-12-17T01:30:30.000Z')
  for (const id of ['a', 'razorpay-a', 'x'.repeat(40)]) { const o = spreadMs(id); assert.ok(o >= 0 && o < 60_000 && o % 1000 === 0) }
})

test('problems and words', () => {
  assert.deepEqual(scheduleProblems({ kind: 'every', minutes: 15 }), [])
  assert.equal(scheduleProblems({ kind: 'every', minutes: 7 }).length, 1)
  assert.equal(scheduleProblems({ kind: 'daily', at: '7:00' }).length, 1)
  assert.equal(scheduleProblems({ kind: 'daily', at: '24:00' }).length, 1)
  assert.equal(scheduleProblems({ kind: 'weekly', day: 7, at: '07:00' }).length, 1)
  assert.equal(describeSchedule({ kind: 'every', minutes: 30 }), 'Every 30 minutes')
  assert.equal(describeSchedule({ kind: 'every', minutes: 60 }), 'Every hour')
  assert.equal(describeSchedule({ kind: 'every', minutes: 360 }), 'Every 6 hours')
  assert.equal(describeSchedule({ kind: 'weekly', day: 1, at: '07:00' }), 'Weekly on Monday at 07:00 IST')
  assert.equal(intervalMinutes({ kind: 'daily', at: '07:00' }), 1440)
  assert.equal(runsPerMonth({ kind: 'every', minutes: 60 }), 720)
})
