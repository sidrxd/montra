import 'server-only'
import { inOrder, question, readAnswer, RULES, skipped, wantsWords } from './explain'
import { istDay } from './due'
import { readSettings, readSpent, writeSpent } from './store'
import type { DayReport, Explained, ServerReport } from './types'

/**
 * Asks the company's model gateway, one short question per server. It has no tools and sees only what question() wrote.
 *   MONTRA_AI_URL, MONTRA_AI_MODEL, MONTRA_AI_KEY (the key belongs in secrets.env)
 */
export const gateway = () => ({
  url: (process.env.MONTRA_AI_URL || 'https://llm.example.com/v1').replace(/\/$/, ''),
  model: process.env.MONTRA_AI_MODEL || 'claude/claude-opus-5',
  key: process.env.MONTRA_AI_KEY || '',
})
const SECONDS = 90, AT_ONCE = 2, ANSWER = 1_600
/** After this many failures in a row the gateway is down, and asking on only delays the report. */
const GIVE_UP = 4

/** Streamed, because the gateway drops a long answer that is not. */
async function ask(prompt: string): Promise<{ text: string; tokens: number }> {
  const g = gateway()
  const res = await fetch(`${g.url}/chat/completions`, {
    method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(SECONDS * 1000),
    headers: { 'content-type': 'application/json', ...(g.key ? { authorization: `Bearer ${g.key}` } : {}) },
    body: JSON.stringify({ model: g.model, stream: true, stream_options: { include_usage: true }, max_tokens: ANSWER, messages: [{ role: 'system', content: RULES }, { role: 'user', content: prompt }] }),
  })
  if (!res.ok || !res.body) throw new Error(res.status === 401 || res.status === 403 ? 'The model gateway refused the key.' : `The model gateway answered ${res.status}.`)
  let text = '', rest = '', used = 0
  const words = new TextDecoder()
  for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
    rest += words.decode(part, { stream: true })
    if (rest.length + text.length > 200_000) throw new Error('The model gateway did not stop answering.')
    const lines = rest.split('\n')
    rest = lines.pop()!
    for (const l of lines) {
      if (!l.startsWith('data:') || l.includes('[DONE]')) continue
      const o = JSON.parse(l.slice(5)) as { error?: { message?: string }; choices?: { delta?: { content?: string } }[]; usage?: { total_tokens?: number } }
      if (o.error) throw new Error(`The model gateway: ${String(o.error.message).slice(0, 150)}`)
      text += o.choices?.[0]?.delta?.content ?? ''
      used = o.usage?.total_tokens ?? used
    }
  }
  return { text, tokens: used || guess(prompt) }
}
/** On the high side: what an answer may cost when the gateway does not say. */
const guess = (prompt: string) => Math.ceil((RULES.length + prompt.length) / 3) + ANSWER

const say = (e: unknown) => ((e as { name?: string }).name === 'TimeoutError' ? `The model gateway took more than ${SECONDS} seconds.` : e instanceof Error ? (e.message === 'fetch failed' ? 'The model gateway did not answer.' : e.message) : String(e)).slice(0, 200)

/** Adds the words to a finished report. Whatever goes wrong here, the report stays as it was. */
export async function explain(r: DayReport): Promise<DayReport> {
  const set = readSettings(), today = istDay(Date.now())
  if (!set.ai) return r
  const words = new Map<string, Explained>(), why = new Map<string, ServerReport['notExplained']>()
  const queue = inOrder(r.servers.filter(wantsWords)).filter((s) => { const no = skipped(s); if (no) why.set(s.server, no); return !no })
  const wanted = queue.length
  let spent = readSpent(today), reserved = 0, own = 0, failures = 0, problem = ''
  const pay = (n: number) => { spent += n; own += n; writeSpent(today, spent) }
  const one = async (): Promise<void> => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      const q = question(s, r), most = guess(q)
      if (failures >= GIVE_UP) { why.set(s.server, 'failed'); continue }
      // Counted before it is asked, with the other one still under way.
      if (spent + reserved + most > set.tokens) { why.set(s.server, 'limit'); continue }
      reserved += most
      try {
        let got: Explained | null = null
        for (let i = 0; i < 2 && !got; i++) {
          if (i && spent + reserved > set.tokens) break
          try {
            const a = await ask(q)
            pay(a.tokens)
            const said = readAnswer(a.text)
            if (said) got = { ...said, model: gateway().model, tokens: a.tokens }
            else problem = 'The model answered, but not in the form it was asked for.'
          } catch (e) {
            problem = say(e)
            // It may have been charged all the same.
            pay(most)
          }
        }
        if (got) { words.set(s.server, got); failures = 0 } else { why.set(s.server, 'failed'); failures++ }
      } finally { reserved -= most }
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, one))
  const limit = [...why.values()].filter((w) => w === 'limit').length, failed = [...why.values()].filter((w) => w === 'failed').length
  return {
    ...r,
    ai: { wanted, written: words.size, tokens: own, ...(failed && problem ? { problem } : {}), ...(limit ? { limit } : {}) },
    servers: r.servers.map((s) => ({ ...s, ...(words.has(s.server) ? { explained: words.get(s.server) } : {}), ...(why.has(s.server) ? { notExplained: why.get(s.server) } : {}) })),
  }
}

/** Does the gateway answer someone who has no key? Null when it did not answer at all. */
export async function openToAll(): Promise<boolean | null> {
  try { return (await fetch(`${gateway().url}/models`, { cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(12_000) })).ok } catch { return null }
}

export const spentToday = () => readSpent(istDay(Date.now()))
