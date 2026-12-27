/**
 * Takes out what must not leave: passwords, keys, tokens, and what points at a person. For text that goes to a model or a
 * chat. It would rather blank too much: "what failed" survives that, a leaked password does not come back. Pure.
 */
const WORD = '(?:pass(?:word|wd|phrase)?|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|credential|auth(?:orization)?|cookie|session(?:[_-]?id)?|otp|pin)'

const RULES: [RegExp, string][] = [
  // user:password@host, in any kind of address.
  [/(\b[a-z][a-z0-9+.-]{0,20}:\/\/)[^\s/@"']+@/gi, '$1[login]@'],
  [/\b(Bearer|Basic|Digest)\s+[A-Za-z0-9._~+/=-]{6,}/gi, '$1 [secret]'],
  // name=value, name: value, "name":"value", also when the word is only part of the name: DB_PASSWORD, x-api-key.
  [new RegExp(`(["']?[\\w.-]{0,40}${WORD}[\\w.-]{0,40}["']?\\s*(?:=>|[=:])\\s*)(?:"(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|\\[[a-z]+\\]|[^\\s,;&|)}"']+)`, 'gi'), '$1[secret]'],
  [new RegExp(`(--?[\\w-]{0,40}${WORD}[\\w-]{0,40}\\s+)(?!-)\\S+`, 'gi'), '$1[secret]'],
  [/\b(password|passwd|passphrase|identified by)(\s+(?:is|was|for\s+\S+\s+is)?\s*)(["'])[^"']+\3/gi, '$1$2[secret]'],
  // mysql -pSecret, redis-cli -a secret, curl -u name:secret
  [/\b((?:mysql|mysqldump|mysqladmin|mariadb)\b[^\n|;]{0,200}?\s-p)[^\s"']+/gi, '$1[secret]'],
  [/\b(redis-cli\b[^\n|;]{0,200}?\s-a\s+)\S+/gi, '$1[secret]'],
  [/(\s(?:-u|--user)\s+["']?[^\s:"']+:)[^\s"']+/gi, '$1[secret]'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)?/g, '[token]'],
  [/\b(?:AKIA|ASIA)[A-Z0-9]{12,}|\b(?:gh[pousr]_|github_pat_|glpat-|xox[abeprs]-|sk-|sk_live_|rk_live_|rzp_live_|dop_v1_|SG\.|AIza|hf_|npm_|uk\d_)[A-Za-z0-9._-]{10,}/g, '[token]'],
  // Telegram bots write their key into the address.
  [/\bbot\d{6,}:[A-Za-z0-9_-]{20,}|\b\d{8,10}:AA[A-Za-z0-9_-]{30,}/g, '[token]'],
  [/(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,64}@(?!\d+\b)[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){0,4}\.(?!(?:service|timer|socket|mount|target|slice|scope)\b)[A-Za-z]{2,}\b/g, '[e-mail]'],
  // Long random text: hex from 32, mixed from 40 with capitals, small letters and figures.
  [/\b[0-9a-f]{32,}\b/gi, '[code]'],
  [/(?<![A-Za-z0-9+/_-])(?=[A-Za-z0-9+/_-]*[A-Z])(?=[A-Za-z0-9+/_-]*[a-z])(?=[A-Za-z0-9+/_-]*\d)[A-Za-z0-9+_-]{40,}={0,2}/g, '[code]'],
  // Phones as written here, and the 15 figures of a tracker's or phone's own number.
  [/(?<![\d.])(?:\+91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?![\d.]*\d)/g, '[phone]'],
  [/(?<!\d)\+\d{1,3}[\s-]?\d[\d\s-]{7,13}\d(?!\d)/g, '[phone]'],
  [/(?<![\d.])\d{15}(?!\d)/g, '[number]'],
  [/\b[A-Z]{2}[ -]?\d{1,2}[ -]?[A-Z]{1,3}[ -]?\d{4}\b/g, '[vehicle]'],
]

const PEM = /-----BEGIN [A-Z ]{1,40}-----[\s\S]*?(?:-----END [A-Z ]{1,40}-----|$)/g
/** No word is this long, and patterns over endless ones take for ever: a stranger could send one to stop MONTRA. */
const ENDLESS = /\S{300,}/g, LINE = 2_000

export const redact = (text: string) => text.replace(PEM, '[key]').replace(ENDLESS, '[long text]').split('\n')
  .map((l) => RULES.reduce((t, [find, put]) => t.replace(find, put), l.slice(0, LINE))).join('\n')
