import 'server-only'
import { readFileSync } from 'node:fs'
import https from 'node:https'
import { OPEN_AGENT } from './open-files'
import { readSnapshot, readWebRun } from './store'
import { isSerious, NO_WAZUH, SPOTS, viewAgents, type Serious, type WarningGroup, type Wazuh } from './warnings'
import { testWindow } from './websites'

/**
 * Wazuh, read only. Two accounts made for MONTRA, which can list agents and read warnings and
 * nothing else: no raw logs, no settings, no way to add or remove an agent.
 *
 * Environment only, because moving Wazuh to another server is a deploy, not a form:
 *   WAZUH_API_URL, WAZUH_API_USER, WAZUH_API_PASSWORD
 *   WAZUH_INDEXER_URL, WAZUH_INDEXER_USER, WAZUH_INDEXER_PASSWORD
 *   WAZUH_INDEXER_NAME   the name in the indexer's certificate, when the address is not in it
 *   WAZUH_CA             file with Wazuh's own certificate authority
 */
const KEEP_MS = 45_000
const WEEK = 'now-7d'
const FINDINGS = '/wazuh-findings-v5*/_search?ignore_unavailable=true'

const env = () => ({
  api: process.env.WAZUH_API_URL, apiUser: process.env.WAZUH_API_USER, apiPassword: process.env.WAZUH_API_PASSWORD,
  indexer: process.env.WAZUH_INDEXER_URL, indexerUser: process.env.WAZUH_INDEXER_USER, indexerPassword: process.env.WAZUH_INDEXER_PASSWORD,
  name: process.env.WAZUH_INDEXER_NAME, ca: process.env.WAZUH_CA,
})
export const wazuhConfigured = () => { const e = env(); return Boolean(e.api && e.apiPassword && e.indexer && e.indexerPassword && e.ca) }

const g = globalThis as unknown as { __montraWazuh?: { jwt?: { value: string; at: number }; last?: { at: number; v: Wazuh }; busy?: Promise<Wazuh> } }
const S = (g.__montraWazuh ??= {})

function call(what: string, url: string, o: { method?: string; auth?: string; bearer?: string; body?: unknown; servername?: string }): Promise<string> {
  const ca = readFileSync(/* turbopackIgnore: true */ env().ca!, 'utf8')
  return new Promise((resolve, reject) => {
    const body = o.body === undefined ? undefined : JSON.stringify(o.body)
    const req = https.request(url, {
      method: o.method ?? (body ? 'POST' : 'GET'), ca, auth: o.auth, servername: o.servername, timeout: 12_000,
      headers: { ...(o.bearer ? { Authorization: `Bearer ${o.bearer}` } : {}), ...(body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {}) },
    }, (res) => {
      const parts: Buffer[] = []
      let size = 0
      res.on('data', (c: Buffer) => { size += c.length; if (size > 20_000_000) req.destroy(new Error('too much')); else parts.push(c) })
      res.on('end', () => {
        const status = res.statusCode ?? 0
        if (status >= 200 && status < 300) return resolve(Buffer.concat(parts).toString('utf8'))
        reject(new Error(status === 401 || status === 403 ? `${what} refused MONTRA’s account.` : `${what} answered ${status}.`))
      })
      res.on('error', () => reject(new Error(`${what} stopped answering halfway.`)))
    })
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.on('error', () => reject(new Error(`${what} did not answer.`)))
    req.end(body)
  })
}

async function readAgents() {
  const e = env()
  // Wazuh's pass lasts 15 minutes.
  if (!S.jwt || Date.now() - S.jwt.at > 10 * 60_000) S.jwt = { value: (await call('Wazuh', `${e.api}/security/user/authenticate?raw=true`, { method: 'POST', auth: `${e.apiUser}:${e.apiPassword}` })).trim(), at: Date.now() }
  try {
    const r = JSON.parse(await call('Wazuh', `${e.api}/agents?limit=500&select=name,status,lastKeepAlive,version`, { bearer: S.jwt.value })) as { data?: { affected_items?: Parameters<typeof viewAgents>[0] } }
    if (!Array.isArray(r.data?.affected_items)) throw new Error('Wazuh’s list of agents was not in the expected form.')
    return viewAgents(r.data.affected_items)
  } catch (err) { S.jwt = undefined; throw err }
}

interface Source { '@timestamp': string; file?: { path?: string }; wazuh: { agent?: { name?: string }; integration?: { category?: string }; rule: { id: string; title: string; level: string } } }
const FIELDS = ['@timestamp', 'file.path', 'wazuh.agent.name', 'wazuh.integration.category', 'wazuh.rule.id', 'wazuh.rule.title', 'wazuh.rule.level']

/**
 * Our own weekly website test looks like an attack to Wazuh. Left out are only its own questions, and only
 * for the time it ran: by MONTRA's address, and by the name it shows, for sites behind one of our proxies.
 * And each server's daily look at its own websites: by the name it shows, and only from one of our servers, so
 * nobody outside can hide behind that name.
 */
const PRIVATE = ['127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16']
function ownTest() {
  const last = readWebRun(), ip = process.env.MONTRA_OWN_IP
  const ours = Object.values(readSnapshot()?.servers ?? {}).flatMap((x) => x.ips ?? [])
  const looks = { bool: { filter: [{ term: { 'user_agent.original': OPEN_AGENT } }, { terms: { 'source.ip': [...new Set(ours), ...PRIVATE] } }] } }
  return [looks, ...(last ? [last, ...(last.earlier ?? [])] : []).map((run) => {
    const [from, to] = testWindow(run, Date.now()).map((t) => new Date(t).toISOString())
    return { bool: { filter: [{ range: { '@timestamp': { gte: from, lte: to } } }], minimum_should_match: 1, should: [{ term: { 'user_agent.original': run.agent } }, ...(ip ? [{ term: { 'source.ip': ip } }] : [])] } }
  })]
}

async function search({ query, ...rest }: { query: object } & Record<string, unknown>) {
  const e = env()
  const body = { ...rest, query: { bool: { filter: [query], must_not: ownTest() } } }
  const r = JSON.parse(await call('Wazuh’s store of warnings', `${e.indexer}${FINDINGS}`, { auth: `${e.indexerUser}:${e.indexerPassword}`, servername: e.name, body })) as Record<string, unknown> & { timed_out?: boolean; _shards?: { failed?: number } }
  // Half an answer would look like "fewer warnings".
  if (r.timed_out || r._shards?.failed) throw new Error('Wazuh’s store of warnings gave only part of the answer.')
  return r
}

/** Wazuh's list of known flaws in installed software. The page Weaknesses judges those, every night, and says which ones attackers use. */
const KNOWN_FLAWS = { term: { 'wazuh.integration.name': 'wazuh-vd' } }
/** "Not found", "forbidden" and the like. The attack was tried and did nothing. An error of the server (500) is not on this list. */
const REFUSED = { range: { 'http.response.status_code': { gte: 300, lt: 500 } } }
const LOUD = { terms: { 'wazuh.rule.level': ['high', 'critical'] } }

/** Events a person should look at, newest first. `from` is a time in ms or an Elasticsearch date. */
export async function readSerious(from: number | string): Promise<{ list: Serious[]; more: boolean }> {
  const r = (await search({
    size: 300, sort: [{ '@timestamp': 'desc' }], _source: FIELDS, track_total_hits: 1000,
    query: { bool: {
      filter: [{ range: { '@timestamp': { gte: typeof from === 'number' ? new Date(from).toISOString() : from } } }],
      must_not: [KNOWN_FLAWS, REFUSED],
      minimum_should_match: 1,
      should: [LOUD, ...SPOTS.map((p) => ({ prefix: { 'file.path': p } })), { wildcard: { 'file.path': '/home/*/.ssh/*' } }],
    } },
  })) as { hits: { total: { value: number }; hits: { _id: string; _source: Source }[] } }
  const list = r.hits.hits.map(({ _id, _source: s }): Serious => ({ id: _id, server: s.wazuh.agent?.name ?? 'Unknown server', rule: s.wazuh.rule.id, title: s.wazuh.rule.title, level: s.wazuh.rule.level, path: s.file?.path, at: Date.parse(s['@timestamp']) }))
  return { list: list.filter((e) => isSerious(e.level, e.path)), more: r.hits.total.value > r.hits.hits.length }
}

async function readRefused(): Promise<Wazuh['refused']> {
  const r = (await search({ size: 0, track_total_hits: true, query: { bool: { filter: [{ range: { '@timestamp': { gte: WEEK } } }, LOUD, REFUSED] } }, aggs: { a: { cardinality: { field: 'source.ip' } } } })) as { hits: { total: { value: number } }; aggregations?: { a: { value: number } } }
  return { count: r.hits.total.value, addresses: r.aggregations?.a.value ?? 0 }
}

async function readGroups(): Promise<{ list: WarningGroup[]; more: boolean }> {
  type B = { key: string; doc_count: number; t: { hits: { hits: { _source: Source }[] } } }
  const r = (await search({
    size: 0, query: { range: { '@timestamp': { gte: WEEK } } },
    aggs: { s: { terms: { field: 'wazuh.agent.name', size: 200 }, aggs: { r: { terms: { field: 'wazuh.rule.id', size: 60 }, aggs: { t: { top_hits: { size: 1, sort: [{ '@timestamp': 'desc' }], _source: FIELDS } } } } } } },
  })) as { aggregations?: { s: { sum_other_doc_count: number; buckets: { key: string; r: { sum_other_doc_count: number; buckets: B[] } }[] } } }
  const s = r.aggregations?.s
  if (!s) return { list: [], more: false }
  return {
    more: s.sum_other_doc_count > 0 || s.buckets.some((b) => b.r.sum_other_doc_count > 0),
    list: s.buckets.flatMap((b) => b.r.buckets.map((x): WarningGroup => {
      const h = x.t.hits.hits[0]._source
      return { server: b.key, rule: x.key, title: h.wazuh.rule.title, level: h.wazuh.rule.level, category: h.wazuh.integration?.category ?? 'other', count: x.doc_count, last: Date.parse(h['@timestamp']) }
    })),
  }
}

export async function getWazuh(): Promise<Wazuh> {
  if (!wazuhConfigured()) return NO_WAZUH
  if (S.last && Date.now() - S.last.at < KEEP_MS) return S.last.v
  return (S.busy ??= (async () => {
    const [a, gr, se, re] = await Promise.allSettled([readAgents(), readGroups(), readSerious(WEEK), readRefused()])
    const errors = [...new Set([a, gr, se, re].flatMap((x) => (x.status === 'rejected' ? [x.reason instanceof Error ? x.reason.message : 'Wazuh could not be read.'] : [])))]
    const v: Wazuh = {
      configured: true, errors,
      agents: a.status === 'fulfilled' ? a.value : null,
      groups: gr.status === 'fulfilled' ? gr.value.list : null,
      serious: se.status === 'fulfilled' ? se.value.list : null,
      refused: re.status === 'fulfilled' ? re.value : null,
      more: (gr.status === 'fulfilled' && gr.value.more) || (se.status === 'fulfilled' && se.value.more),
    }
    // A failure is not kept, so the next page view tries again.
    S.last = errors.length ? undefined : { at: Date.now(), v }
    return v
  })().finally(() => { S.busy = undefined }))
}

/** Servers with an agent that has reported at least once. */
export const agentNames = async () => new Set((await readAgents()).filter((a) => a.state !== 'never').map((a) => a.name))

/** For the watcher: agents and only what is new, always fresh. */
export async function readForWatch(from: number): Promise<Pick<Wazuh, 'agents' | 'serious' | 'errors'>> {
  try {
    const [agents, s] = await Promise.all([readAgents(), readSerious(from)])
    return { agents, serious: s.list, errors: [] }
  } catch (e) { return { agents: null, serious: null, errors: [e instanceof Error ? e.message : 'Wazuh could not be read.'] } }
}

/** For the daily report: each half on its own, so one that fails does not take the other with it. */
export async function readForReport(from: number): Promise<{ agents: Wazuh['agents']; serious: Wazuh['serious']; more: boolean }> {
  const [a, s] = await Promise.allSettled([readAgents(), readSerious(from)])
  return { agents: a.status === 'fulfilled' ? a.value : null, serious: s.status === 'fulfilled' ? s.value.list : null, more: s.status === 'fulfilled' && s.value.more }
}
