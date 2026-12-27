// Run: node --test src/lib/history/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  busyAt, integrate, MAX_POINTS, peak, pointCount, slope, sumDevices, timeAbove, toGrid, windowFor, windowForZoom,
} from './model.ts'
import { fmt, niceTicks, scaleFor, stepLabel } from '../../components/history/format.ts'

const NOW = Date.parse('2026-12-21T09:13:27Z') / 1000

test('a preset ends on the last whole step and spans exactly its range', () => {
  const w = windowFor('24h', NOW)
  assert.equal(w.end % 300, 0)
  assert.ok(NOW - w.end < 300)
  assert.equal(w.end - w.start, 86400)
  assert.equal(pointCount(w), 289)
  assert.equal(pointCount(windowFor('1h', NOW)), 61)
  assert.ok(pointCount(windowFor('30d', NOW)) <= MAX_POINTS + 1)
  assert.equal(w.zoomed, false)
})

test('a zoom gets the finest step that keeps it under the point cap', () => {
  const six = windowForZoom(NOW - 6 * 3600, NOW, NOW)!
  assert.equal(six.step, 60)
  const two = windowForZoom(NOW - 2 * 86400, NOW - 3600, NOW)!
  assert.equal(two.step, 600)
  assert.ok(pointCount(two) <= MAX_POINTS + 1)
  assert.equal(two.start % 600, 0)
  assert.equal(two.zoomed, true)
})

test('a zoom narrower than ten minutes is widened, and never reaches past now', () => {
  const w = windowForZoom(NOW - 90, NOW + 500, NOW)!
  assert.ok(w.end <= NOW)
  assert.ok(w.end - w.start >= 600)
  const back = windowForZoom(NOW - 3600, NOW - 3540, NOW)!
  assert.ok(back.end - back.start >= 600)
})

test('a zoom from nonsense is refused, and the store limit is respected', () => {
  assert.equal(windowForZoom(Number.NaN, NOW, NOW), null)
  const far = windowForZoom(NOW - 400 * 86400, NOW, NOW)!
  assert.ok(NOW - far.start <= 45 * 86400 + far.step)
  assert.equal(windowForZoom(NOW - 400 * 86400, NOW - 399 * 86400, NOW), null) // all older than the store
  assert.equal(windowForZoom(NOW + 3600, NOW + 7200, NOW), null) // all in the future
})

test('readings land on their grid point; a step with no reading stays null, never 0', () => {
  const w = { start: 1000, end: 1300, step: 60, zoomed: false }
  const g = toGrid([[1000, 1], [1060, 2], [1180, 4.123456], [1340, 9], [900, 9], [1240, Number.NaN]], w)
  assert.deepEqual(g, [1, 2, null, 4.123, null, null])
})

test('busy is everything but idle; without idle it sums the other modes', () => {
  assert.equal(busyAt({ idle: [70], user: [20], system: [10] }, 0), 30)
  assert.equal(busyAt({ user: [20], system: [10] }, 0), 30)
  assert.equal(busyAt({ idle: [null], user: [null] }, 0), null)
})

test('devices add up per step, and a step no device reported stays null', () => {
  assert.deepEqual(sumDevices({ eth0: [1, null, 3], eth1: [2, null, null] }, 3), [3, null, 3])
})

test('totals, trends and time above a level', () => {
  assert.equal(integrate([10, null, 10], 60), 600) // point 0 is the step before the window
  assert.equal(integrate([99, 10, 10], 60), 1200)
  assert.equal(integrate([null, null], 60), null)
  const line = Array.from({ length: 40 }, (_, i) => 1000 + i * 2) // +2 per 60 s step
  assert.ok(Math.abs(slope(line, 60)! - 2 / 60) < 1e-9)
  assert.equal(slope([1, 2, 3], 60), null) // too few readings to call a trend
  assert.equal(timeAbove([95, 80, 91, null], 90, 300), 300)
  assert.equal(timeAbove([0, 95, 91], 90, 300), 600)
  assert.deepEqual(peak([1, 7, null, 3]), { value: 7, i: 1 })
})

test('axis ticks are round in the display unit', () => {
  const mib = 1024 ** 2
  assert.equal(scaleFor('bytesps', 37 * mib).suffix, 'MB/s')
  assert.deepEqual(niceTicks(37 * mib, mib).map((t) => t / mib), [0, 10, 20, 30, 40])
  assert.deepEqual(niceTicks(100, 1), [0, 25, 50, 75, 100])
})

test('figures print with their unit', () => {
  assert.equal(fmt('bitsps', 1_500_000 / 8), '1.5 Mb/s')
  assert.equal(fmt('bytes', 3.5 * 1024 ** 3), '3.5 GB')
  assert.equal(fmt('pct', 63.4), '63%')
  assert.equal(fmt('pct', 0.42), '0.4%')
  assert.equal(fmt('pct', null), '—')
  assert.equal(stepLabel(Date.parse('2026-12-21T14:00:00Z') / 1000, 300), '21 Dec, 13:55–14:00 UTC')
})
