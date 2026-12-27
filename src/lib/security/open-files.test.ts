import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EMPTY_OPEN, hearOpen, openKey, openMessage, openRows, quietLooks, readOpen, type OpenState } from './open-files.ts'

const line = (...v: (string | number)[]) => v.join('\t')
const ENV = line('settings', 'https://demo.example.in', '/ptt-test/', '.env', 1, '2026-08-05', 1)
const DOCS = line('docs', 'https://a.example.in', '/user_docs/', '', 9476, '2026-02-21', 112)
const report = (lines: string[], end = 'END 2 7 ') => ['OPEN 1', ...lines, end, ''].join('\n')
const hear = (s: OpenState, lines: string[], now: number, end?: string) => hearOpen(s, 'srv', readOpen(report(lines, end))!, now)

test('only a whole report counts', () => {
  assert.equal(readOpen('WATCH 1\n'), null)
  assert.equal(readOpen(`OPEN 1\n${ENV}\n`), null, 'cut off on the way')
  assert.deepEqual(readOpen(report([])), { found: [], folders: 2, complete: true })
  assert.equal(readOpen(report([ENV], 'END 2 600 yes'))!.complete, false)
  const r = readOpen(report([ENV, DOCS]))!
  assert.equal(r.complete, true)
  assert.deepEqual(r.found[0], { kind: 'settings', site: 'https://demo.example.in', folder: '/ptt-test/', example: '.env', count: 1, newest: '2026-08-05', names: 1 })
})

test('what a hacked server writes is kept short, and never becomes a link elsewhere', () => {
  const evil = [
    line('settings', 'javascript:alert(1)', '/', 'x', 1, '', 1), line('nonsense', 'https://a.in', '/', 'x', 1, '', 1), line('__proto__', 'https://a.in', '/', 'x', 1, '', 1),
    line('settings', 'https://a.in/@evil.example', '/', 'x', 1, '', 1), line('settings', 'https://a.in', 'no-slash', 'x', 1, '', 1), line('backup', 'https://a.in', '/', `${'x'.repeat(500)}\u202e`, 'many', 'soon', -4),
  ]
  const { found } = readOpen(report(evil))!
  assert.equal(found.length, 1)
  assert.equal(found[0].example.length, 200)
  assert.deepEqual([found[0].count, found[0].newest, found[0].names], [1, '', 1])
  assert.equal(readOpen(report(Array.from({ length: 90 }, () => ENV)))!.found.length, 60)
  assert.equal(readOpen(report(Array.from({ length: 90 }, () => ENV)))!.complete, false, 'there may be more, so nothing counts as solved')
})

test('the first look is the starting point, later ones are news', () => {
  let s = hear(EMPTY_OPEN, [DOCS], 1000)
  assert.deepEqual(s.untold, [])
  assert.equal(openRows(s).length, 1)
  s = hear(s, [DOCS, ENV], 2000)
  assert.equal(s.untold.length, 1)
  assert.equal(s.changes[0].kind, 'found')
  assert.equal(openRows(s).find((r) => r.kind === 'people')!.since, 1000, 'known since the first look')
  const m = openMessage(s.untold.map((k) => s.found[k]))!
  assert.equal(m.urgent, true)
  assert.match(m.lines[0], /^demo\.example\.in\/ptt-test\/\.env \(srv\): settings anyone can download\.$/)
  assert.doesNotMatch(m.lines.join(' '), /https?:/)
})

test('solved only when every website answered', () => {
  let s = hear(EMPTY_OPEN, [ENV], 1000)
  s = { ...s, accepted: { [Object.keys(s.found)[0]]: { reason: 'a demo', by: 'x', at: 1 } } }
  assert.equal(openRows(s)[0].accepted?.reason, 'a demo')
  s = hear(s, [], 2000, 'END 2 9 yes')
  assert.equal(Object.keys(s.found).length, 1, 'a website was down')
  s = hear(s, [], 3000)
  assert.equal(Object.keys(s.found).length, 0)
  assert.deepEqual(s.accepted, {}, 'if it comes back, someone has to look again')
  assert.equal(s.changes[0].kind, 'gone')
  s = hear(s, [ENV], 4000)
  assert.equal(s.untold.length, 1)
})

test('a folder shared by many websites is one finding, whichever answered', () => {
  const other = DOCS.replace('a.example.in', 'b.example.in')
  assert.equal(openKey('srv', readOpen(report([DOCS]))!.found[0]), openKey('srv', readOpen(report([other]))!.found[0]))
  assert.notEqual(openKey('srv', readOpen(report([ENV]))!.found[0]), openKey('srv', readOpen(report([ENV.replace('demo', 'live')]))!.found[0]))
})

test('verdicts, words and links', () => {
  const rows = openRows(hear(EMPTY_OPEN, [
    DOCS, ENV, line('backup', 'https://a.in', '/', 'old #1.zip', 1, '2026-01-02', 1), line('backup', 'https://a.in', '/db/', 'all.sql.gz', 3, '2026-01-02', 1),
    line('code', 'https://a.in', '/app/', '.git/config', 1, '2026-01-02', 1), line('code', 'https://a.in', '/src/', 'app.ts', 19, '2026-01-02', 1), line('listing', 'https://a.in:8443', '/live/', '', 645, '', 1),
  ], 1000))
  const by = (folder: string, kind?: string) => rows.find((r) => (r.links[0]?.text ?? r.title).includes(folder) && (!kind || r.kind === kind))!
  assert.equal(by('/user_docs/').verdict, 'act', 'thousands of people’s files')
  assert.equal(openRows(hear(EMPTY_OPEN, [DOCS.replace('9476', '21')], 1000))[0].verdict, 'look', 'a person has to judge')
  assert.deepEqual(by('/user_docs/').links, [], 'no link to people’s documents')
  assert.equal(by('/user_docs/').title, 'in /user_docs/, 9,476 files, the newest on 21 Feb 2026, the same folder on 112 websites')
  assert.equal(by('/ptt-test/').title, 'written on 5 Aug 2026')
  assert.equal(by('old #1').links[0].href, 'https://a.in/old%20%231.zip')
  assert.equal(by('old #1').verdict, 'look')
  assert.equal(by('/db/').verdict, 'act', 'a copy of a database')
  assert.equal(by('.git').verdict, 'act', 'code with its whole history')
  assert.equal(by('/src/').verdict, 'look')
  assert.equal(by('/live/').verdict, 'act')
  assert.equal(by('/live/').site, 'a.in:8443')
})

test('a server that stops looking is noticed', () => {
  const s = hear(EMPTY_OPEN, [], 0)
  assert.deepEqual(quietLooks(s, 47 * 3_600_000), [])
  assert.deepEqual(quietLooks(s, 49 * 3_600_000), ['srv'])
})
