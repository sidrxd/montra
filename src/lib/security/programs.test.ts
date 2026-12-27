// Run: node --test src/lib/security/*.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EMPTY_PROGRAMS, hear, programKey, programMessage, programRows, quietWatchers, readFound, type Found } from './programs.ts'

const M = 60_000, H = 60 * M, D = 24 * H
const miner: Found = { sign: 'miner', user: 'nobody', file: '/tmp/.x/xmrig', from: '/usr/bin/bash', box: '' }
const job: Found = { sign: 'job', user: 'root', file: '/etc/cron.d/new', from: '', box: '' }

test('report: read line by line; anything else is refused or dropped', () => {
  assert.deepEqual(readFound('WATCH 1\nminer\tnobody\t/tmp/.x/xmrig\t/usr/bin/bash\t\t12\n'), [miner])
  assert.deepEqual(readFound('WATCH 1\n'), [])
  assert.equal(readFound('INFO host=a\n'), null)
  assert.deepEqual(readFound('WATCH 1\nconstructor\ta\t/x\nminer\troot\t\nhello'), [])
  assert.equal(readFound(`WATCH 1\nhidden\tr\u0007oot\t/var/.a${'b'.repeat(900)}`)![0].user, 'root')
  assert.equal(readFound(`WATCH 1\nhidden\troot\t/var/.a${'b'.repeat(900)}`)![0].file.length, 200)
  assert.equal(readFound(`WATCH 1\n${'temp\ta\t/tmp/x\n'.repeat(500)}`)!.length, 40)
})

test('program: told once, not again while it runs, and again after a day without it', () => {
  const a = hear(EMPTY_PROGRAMS, 'web', [miner], D)
  assert.equal(a.untold.length, 1)
  const told = { ...a, untold: [] }
  const b = hear(told, 'web', [miner], D + 2 * M)
  assert.deepEqual([b.untold, Object.values(b.programs)[0].first, Object.values(b.programs)[0].last], [[], D, D + 2 * M])
  assert.equal(hear(b, 'web', [miner], D + 23 * H).untold.length, 0)
  assert.equal(hear(b, 'web', [miner], 3 * D).untold.length, 1)
  assert.equal(hear(told, 'other', [miner], D + 2 * M).untold.length, 1)
})

test('job: the same change is one message, a later change is another', () => {
  const a = { ...hear(EMPTY_PROGRAMS, 'web', [job], D), untold: [] }
  const b = hear(a, 'web', [job], D + 4 * M)
  assert.equal(b.untold.length, 0)
  assert.equal(hear(b, 'web', [job], D + 3 * H).untold.length, 1)
})

test('expected: no message, listed last, and never forgotten', () => {
  const key = programKey('web', miner)
  const s = hear({ ...EMPTY_PROGRAMS, accepted: { [key]: { reason: 'our test', by: 'x', at: 1 } } }, 'web', [miner, job], D)
  assert.deepEqual(s.untold, [programKey('web', job)])
  assert.deepEqual(programRows(s, D).map((r) => [r.sign, Boolean(r.accepted), r.running]), [['job', false, false], ['miner', true, true]])
  assert.ok(hear(s, 'web', [], 60 * D).programs[key])
})

test('names that change with every start are one program', () => {
  assert.equal(programKey('a', { ...miner, file: '/tmp/go-build1234/b001/main' }), programKey('a', { ...miner, file: '/tmp/go-build99/b002/main' }))
  assert.notEqual(programKey('a', miner), programKey('a', { ...miner, box: 'shop' }))
})

test('one server cannot fill the list', () => {
  let s = EMPTY_PROGRAMS
  for (let i = 0; i < 300; i++) s = hear(s, 'web', [{ ...miner, file: `/tmp/${String.fromCharCode(103 + (i % 20))}${'xyz'.repeat(1 + Math.floor(i / 20))}` }], D + i)
  assert.equal(Object.keys(s.programs).length, 60)
  assert.ok(s.untold.length <= 60)
})

test('message: a miner is urgent, a job is not, and it says what to do', () => {
  const [m, j] = [{ ...miner, server: 'web', first: 1, last: 1 }, { ...job, server: 'db', first: 1, last: 1 }]
  assert.equal(programMessage([]), null)
  assert.deepEqual([programMessage([m])!.urgent, programMessage([m])!.summary], [true, 'A crypto miner may be running on web'])
  assert.match(programMessage([m])!.lines[0], /^web: a program that looks like a crypto miner: \/tmp\/\.x\/xmrig \(as nobody, started by \/usr\/bin\/bash\)$/)
  assert.match(programMessage([m])!.lines.at(-1)!, /do not restart/)
  assert.deepEqual([programMessage([j])!.urgent, programMessage([j])!.summary], [false, 'A new scheduled job or service on db'])
  assert.match(programMessage([m, j])!.summary, /2 servers/)
})

test('quiet: after three hours without a word', () => {
  const s = hear(hear(EMPTY_PROGRAMS, 'a', [], D), 'b', [], D + 3 * H)
  assert.deepEqual(quietWatchers(s, D + 3 * H + M), ['a'])
})
