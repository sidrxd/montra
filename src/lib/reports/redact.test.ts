import { test } from 'node:test'
import assert from 'node:assert/strict'
import { redact } from './redact.ts'

// All made up, and in two pieces where a scanner for leaked keys would take them for real ones.
const GONE: [string, string][] = [
  ['DB_PASSWORD=hunter2', 'hunter2'], ['password: hunter2,', 'hunter2'], ['{"password":"hun\\"ter2 x"}', 'ter2'], ["pwd => 'hunter2'", 'hunter2'],
  ['x-api-key: abcd1234', 'abcd1234'], ['--password hunter2 --host a', 'hunter2'], ['token=abc.def&x=1', 'abc.def'],
  ['postgres://app:hunter2@10.0.0.1:5432/db', 'hunter2'], ['redis://:hunter2@cache', 'hunter2'], ['Authorization: Bearer abcdef123456', 'abcdef123456'],
  ['Authorization: Basic dXNlcjpwYXNz', 'dXNlcjpwYXNz'], ['mysql -u root -phunter2 -e x', 'hunter2'], ['redis-cli -h a -a hunter2 ping', 'hunter2'], ['curl -u me:hunter2 http://a', 'hunter2'],
  ['CREATE USER x IDENTIFIED BY "hunter2"', 'hunter2'], ["password for app is 'hunter2'", 'hunter2'],
  ['jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abcDEF123', 'eyJ'], ['key AKIA' + 'ABCDEFGHIJKLMNOP', 'AKIA'], ['ghp_' + 'abcdefghijklmnopqrstuvwxyz0123456789', 'ghp_'],
  ['https://api.telegram.org/bot123456789:' + 'AAabcdefghijklmnopqrstuvwxyz0123456/send', 'AAabc'], ['id 0123456789abcdef0123456789abcdef', '0123456789abcdef'],
  ['sig aB3dE5fG7hI9jK1lM3nO5' + 'pQ7rS9tU1vW3xY5zA7bC9', 'aB3dE5'], ['from ravi.kumar@example.co.in failed', 'ravi'], ['call 98765 43210', '43210'], ['sms to +919876543210', '9876543210'], ['+44 20 7946 0958', '7946'],
  ['imei 356938035643809 lost', '356938035643809'], ['vehicle DL 01 AB 1234', '1234'], ['-----BEGIN RSA ' + 'PRIVATE KEY-----\nabc\n-----END RSA ' + 'PRIVATE KEY-----', 'abc'], ['Set-Cookie: sid=abc123; path=/', 'abc123'],
]
test('secrets and people are taken out', () => { for (const [text, secret] of GONE) assert.ok(!redact(text).includes(secret), `${text} -> ${redact(text)}`) })

test('what the report is about stays', () => {
  for (const t of [
    '/ is 90% full. It fills by 99.4 GB a day, counted since space was freed on 23 Dec: full in about 26 hours.', 'certbot.service has failed.', 'Agent is down, since before 10:24 IST (https://app.example.com).',
    '1,21,07,491 lines in the system log mention an error.', 'Shellshock attack attempt - 198.51.100.7', 'connection to 10.0.0.9:8428 refused', 'Dec 27 10:24:20 probe-host postgres[12345]: disk full', 'geo-postgres-1 has 1798337539 seconds', 'getty@tty1.service has failed.',
    'systemctl status celery-push_api.service; journalctl -u celery-push_api.service -n 50',
  ]) assert.equal(redact(t), t)
})
test('it does not run away on long text', () => { const t = Date.now(); redact('a-'.repeat(50_000)); redact('password'.repeat(5_000)); redact('9'.repeat(60_000)); redact('password mysql a@b '.repeat(5_000)); redact('mysql -u '.repeat(9_000)); redact('-----BEGIN A-----'.repeat(3_000)); redact('--a-secret-'.repeat(25).concat(' ').repeat(300)); assert.ok(Date.now() - t < 2_000, `${Date.now() - t} ms`) })
