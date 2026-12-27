// Run: node --test src/lib/kuma/
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { KumaLinkError, openLink } from './link.ts'

/**
 * As much of Uptime Kuma's side as the link meets. Like the real one it accepts a
 * connection at once, listens only `deafMs` later, and drops whatever came before.
 */
async function fakeKuma(t: TestContext, { deafMs = 0, answer = true, status = 200 } = {}) {
  const seen = { early: 0, posts: 0, overlap: 0, pongs: 0, byes: 0 }
  let out: string[] = []
  let held: http.ServerResponse | null = null
  let listening = false
  const flush = () => { if (held && out.length) { held.end(out.join('\x1e')); held = null; out = [] } }
  const say = (...packets: string[]) => { out.push(...packets); flush() }
  const server = http.createServer((req, res) => {
    if (status !== 200) { res.writeHead(status).end('no'); return }
    const url = new URL(req.url ?? '/', 'http://x')
    if (!url.searchParams.get('sid')) { res.end('0{"sid":"s1","upgrades":[],"pingInterval":25000,"pingTimeout":20000}'); return }
    if (req.method === 'GET') { held = res; flush(); return }
    if (++seen.posts > 1) seen.overlap++
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => setTimeout(() => {
      seen.posts--
      res.end('ok')
      if (body === '40') {
        say('40{"sid":"n1"}')
        // Two packets in one body, and a ping among them, as the real one does.
        setTimeout(() => { listening = true; say('42["info",{"v":1}]', '2', '42["loginRequired"]') }, deafMs)
      } else if (body === '3') seen.pongs++
      else if (body === '1') seen.byes++
      else if (!listening) seen.early++
      else if (answer) {
        const m = body.match(/^42(\d+)(\[.*)$/)!
        const [event, arg] = JSON.parse(m[2]) as [string, unknown]
        say(`42["heard",${JSON.stringify(event)}]`, `43${m[1]}[${JSON.stringify({ ok: true, arg })}]`)
      }
    }, 5))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  t.after(() => { server.closeAllConnections(); server.close() })
  return { address: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, seen }
}

test('nothing is asked before Uptime Kuma is listening', async (t) => {
  const { address, seen } = await fakeKuma(t, { deafMs: 150 })
  const link = await openLink(address, 3_000)
  assert.deepEqual(await link.ask('login', 'x'), { ok: true, arg: 'x' })
  assert.equal(seen.early, 0)
  await link.close()
})

test('answers find their question, events are heard, pings are answered', async (t) => {
  const { address, seen } = await fakeKuma(t)
  const link = await openLink(address, 3_000)
  const heard: string[] = []
  const stop = link.on((event, args) => heard.push(`${event}:${String(args[0])}`))
  const all = await Promise.all(['a', 'b', 'c'].map((x) => link.ask(x, x.repeat(3))))
  assert.deepEqual(all, [{ ok: true, arg: 'aaa' }, { ok: true, arg: 'bbb' }, { ok: true, arg: 'ccc' }])
  assert.deepEqual(heard, ['heard:a', 'heard:b', 'heard:c'])
  stop()
  await link.ask('d', 1)
  assert.equal(heard.length, 3)
  assert.equal(seen.pongs, 1)
  assert.equal(seen.overlap, 0, 'one POST at a time')
  await link.close()
  assert.equal(seen.byes, 1)
  await assert.rejects(link.ask('late'), KumaLinkError)
})

test('a Kuma that stops answering ends in a timeout, not a wait forever', async (t) => {
  const { address } = await fakeKuma(t, { answer: false })
  const link = await openLink(address, 400)
  await assert.rejects(link.ask('login', 'x'), (e: KumaLinkError) => e.kind === 'timeout')
})

test('something else at the address, or nothing at all, says so', async (t) => {
  const { address } = await fakeKuma(t, { status: 302 })
  await assert.rejects(openLink(address, 1_000), (e: KumaLinkError) => e.kind === 'protocol')
  await assert.rejects(openLink('http://127.0.0.1:1', 1_000), (e: KumaLinkError) => e.kind === 'unreachable')
})
