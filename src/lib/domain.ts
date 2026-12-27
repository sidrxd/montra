/** Country suffixes that are not domains themselves: app.example.net.in belongs to example.net.in, not net.in. */
const TWO_PART_SUFFIXES = new Set(['co.in', 'net.in', 'org.in', 'firm.in', 'gen.in', 'ind.in', 'co.uk', 'org.uk', 'com.au'])

/**
 * The registrable domain a name belongs to, for the domain filter:
 * api.example.com → example.com, app.example.net.in → example.net.in.
 * Bare IPs and dotless names (localhost) are grouped, not split into fragments like "41.235".
 */
export function domainOf(name: string) {
  const n = name.replace(/^\*\./, '').toLowerCase()
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(n) || n.includes(':')) return 'IP address'
  const parts = n.split('.')
  if (parts.length < 2) return 'No domain'
  const two = parts.slice(-2).join('.')
  return TWO_PART_SUFFIXES.has(two) && parts.length > 2 ? parts.slice(-3).join('.') : two
}
