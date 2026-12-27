# MONTRA

An infrastructure dashboard over Teleport, Grafana and Uptime Kuma. Next.js 16, Tailwind 4, shadcn/ui.

    pnpm dev --port 3200

## First run: accounts and connections

Every page and API route needs a signed-in account. On first start, with no
accounts yet, MONTRA prints a one-time **setup code** to its log and saves it to
`setup-code.txt` in its data folder. Open `/setup`, enter the code, and create the
first admin account. The code proves you can reach the machine, not just the URL,
so nobody who merely finds a fresh deployment can claim it. It is deleted once
the account exists.

Then **Settings** connects the three sources. It is a hub with a page per thing:
*Settings / Connections / Teleport, Grafana, Uptime Kuma*, and *Settings / Accounts*
(with an add page and one page per account) and *Your account*. Each connection
page has a "Test" that runs before anything is saved:

| source | what to give it |
|---|---|
| Teleport | nothing on a laptop (uses your `tsh login`); on a server, a Machine ID (`tbot`) identity file and the proxy address |
| Grafana | address and a service-account token with the Viewer role; the metrics datasource is picked automatically if there is only one. To edit alerting from MONTRA, a second token with the **Editor** role (never Admin) |
| Uptime Kuma | address and a read-only API key. To add monitors from MONTRA, an admin also signs in to Uptime Kuma there once: the password is passed on and never saved, the session is kept encrypted |

Every source is optional. A missing one degrades its panels to "not connected",
never to healthy or zero.

**Where values come from**, in order: saved in Settings, then the server's
environment (`.env.local`, see `.env.example`), then a built-in default. So an
existing `.env.local` keeps working, and Settings shows which source each panel
is using. Two values are environment-only on purpose: `TSH_PATH` (which program
MONTRA runs, so no form can point it at another executable) and `MONTRA_SECRET`.

**Accounts.** Three roles. Admins change connections, accounts and alerting;
operators (on call) also pause rules and silence alerts; viewers read the
dashboards and change only their own password. Passwords are hashed with scrypt.
Sessions are signed cookies (HttpOnly, SameSite=Lax, Secure in production) that
last 7 days. Changing a password signs that account out everywhere else, and
removing an account signs it out at once. Five wrong passwords for one account,
or from one address, lock that key for 15 minutes.

**The data folder** (`MONTRA_DATA_DIR`, default `.montra/` next to the app) holds
`users.json`, `settings.json` and `secret.key`. Saved tokens are encrypted
(AES-256-GCM) with a key derived from the secret. That keeps them out of anything
that copies the JSON. It does not protect against someone who can read the whole
folder, unless `MONTRA_SECRET` is set in the environment instead. Back the folder
up with the server; losing `secret.key` signs everyone out and makes saved
secrets unreadable, so they would need entering again.

## The server list on a deployed MONTRA: a Teleport bot

The dashboards read Teleport as MONTRA itself, never as a person. On a server
that is a Machine ID bot: role `montra-inventory` (lists every server, has no
logins, so it cannot SSH anywhere), bot `montra`, and `tbot` running as a
service that keeps `/var/lib/montra/tbot/out/identity` renewed, pointed to by
`TELEPORT_IDENTITY_FILE`. Set up once; every account, viewers included, then
sees the full list with nothing to configure.

## The terminal (admins only)

`/terminal` is a browser terminal that runs **`tsh` and nothing else**, as the
person using it. It exists so an on-call engineer can reach a server from the
same screen, phone included, without MONTRA ever holding access of its own.

- **Everyone signs in to Teleport as themselves, once a day.** Each admin has
  their own Teleport folder (`<data>/teleport/<username>`), used by their
  terminals and nobody else's, so after one `tsh login` every terminal they open
  is ready, greeting them with who they are and how long the sign-in has left.
  It is wiped when they sign out of MONTRA, change their MONTRA password, are
  removed (each of which also closes their open terminals), run `tsh logout`,
  or leave it unused for a day; Teleport expires the certificates inside after
  12 hours regardless. Each terminal still gets its own private temp folder and
  a clean environment, so it never inherits the server's own Teleport settings
  (`TELEPORT_IDENTITY_FILE` for the inventory bot, `TELEPORT_PROXY`).
  **The trade-off:** while an admin is signed in to
  Teleport, their MONTRA session reaches what their Teleport roles allow.
  Viewers never have a terminal or a Teleport sign-in.
- **Allowed:** `tsh login`, `logout`, `status`, `ls`, `ssh`, `version`, with
  each subcommand's flags checked against an allowlist (`src/lib/terminal/policy.ts`).
  Refused: anything that touches the MONTRA machine itself, so `scp`, identity
  files, port forwarding, `--local`, `-o`, `--log-dir`, jump hosts, agent
  forwarding, `--insecure`, `kube` and `db`. Words are split like a shell would,
  but no shell runs: they become `tsh`'s argument list directly. `--` is put
  before the server name, so a remote command's words are never read as flags.
- **Sign-in on a server:** Teleport here uses its own password sign-in, which
  works from anywhere. If that changes to single sign-on, use
  `tsh login --headless` on a deployed MONTRA, because the sign-on would call
  back to the server's own localhost.
- **Audit:** every start, command (as its argument list) and end, with the
  MONTRA user and address, is appended to `audit.log` in the data folder.
  Passwords are typed into `tsh`'s own prompt and never logged. Teleport records
  the SSH sessions themselves.
- **Limits:** three terminals per person, twelve in all, each in this one
  server process; a restart ends them all. A hard stop (a crash, `kill -9`)
  skips the cleanup, so those folders stay until MONTRA next opens a terminal,
  when it removes any left by processes that no longer exist.
- **Needs:** the Teleport proxy set under Settings, `tsh` installed on the
  MONTRA server, and the prebuilt `@lydell/node-pty` binary for its platform
  (Linux x64/arm64, macOS, Windows; installed automatically). On Windows the
  terminal uses ConPTY with cursor inheritance, so screens are not wiped
  between commands.
- **Phones:** under the display, keys a phone keyboard lacks: Esc, Tab, Ctrl C
  and the arrows.

**Behind plain HTTP** on anything other than localhost, production cookies are
Secure and the browser will drop them: serve it over HTTPS (a Teleport app does
this for you), or set `MONTRA_INSECURE_COOKIES=1` knowingly.

## Alerting: configured from MONTRA

Everything Grafana alerting holds can be read and changed under **Alerts**:
rules (an editor with starters, a live preview and trial mode), silences, contact
points with a test-send, the routing tree with a simulator, mute timings and
message templates. Build and test it against a throwaway Grafana, never the real one.

- **Two Grafana tokens.** Reads use the Viewer token. Writes use a separate
  Editor token (`GRAFANA_ALERTS_TOKEN`), and without it every edit control says
  why it is off. Settings checks each token's real permissions and warns if
  either has more than it needs.
- **Every change is checked.** MONTRA snapshots the resource, writes it, reads it
  back and compares. If Grafana stored something else, the snapshot is put back.
  Each change is recorded under Alerts › Changes with a diff and an undo, and
  announced to a contact point if one is chosen.
- **Someone else's edit is never overwritten.** A save is refused if the resource
  changed since the page opened (content hash; Grafana's `version` for mute
  timings and templates).
- **Guards against floods.** A rule that would fire for 50+ series right now asks
  for a second confirmation; 500+ is refused. **Trial mode** sends a new rule's
  notifications only to MONTRA (`/api/alerting/trial`, a signed webhook) until it
  is promoted.
- **Changes made outside MONTRA** show under Changes as a diff, to adopt or put
  back. An export of the whole configuration (secrets redacted) is written every
  day and on demand; the last 30 are kept.
- **The lock** (Alerts › Alerting settings) marks everything as provisioned, so
  Grafana's own UI shows it read-only and MONTRA is the one place to edit. It is
  one-way. Break-glass: silences still work in Grafana; anything else through the
  provisioning API with the Editor token.
- **Grafana 13 quirks handled**: pause and resume go through the rule's group
  (a single-rule write ignores them), and the lock writes whole groups and then
  verifies (a single-rule write with unchanged content is skipped).

## Third parties: scheduled checks of the services the team depends on

**Third parties** in the sidebar runs a check per service on a schedule you set (every 5 minutes to weekly,
in IST): is our key still accepted, is the account active, is the balance or quota used up, does the
endpoint answer in time.

- **The catalog** (`src/lib/checks/catalog/`): 65 provider checks, each matched to the provider's own
  documentation, plus generic HTTP, TLS-certificate and DNS checks. Each entry says what it calls, what one
  run costs, and the smallest key that will do.
- **Keys** are entered once per check, encrypted at rest with the server secret, never sent back to a
  browser, never logged; error text is scrubbed of them. Admins add and edit checks; operators run one now
  or pause it; viewers read.
- **Judging**: 401/403 is a rejected key, 402 billing, 429 quota, 5xx the provider, plus whatever each
  provider reports in its body (Slack `ok`, Google `status`, Razorpay's 400…). Slow answers warn.
- **Not paging on blips**: a scheduled failure is retried 20 s later before it counts; a run-now failure is
  confirmed by the scheduler. Messages go to a contact point you choose, at most one per check an hour, plus
  a daily summary. Results are also at `/api/checks/metrics` (Prometheus text, its own bearer token).
- **Cost guards**: free checks may run every 5 minutes, metered ones hourly unless an admin accepts the cost,
  canary checks (which send an email or write an object) every 6 hours at most. Enforced on the server.
- **The scheduler** runs inside MONTRA (every 30 s; at most 4 checks at once; next-run times stored, so a
  restart neither skips nor repeats). `MONTRA_CHECKS_SCHEDULER=off` stops it.
- Tests: `pnpm test` (schedule maths, judging, AWS SigV4 against AWS's published examples, JWTs).

## The design decisions, and why

**It is a sovereign application, not a marketing dashboard.** Someone who already
knows this estate looks at it for long stretches, often beside a terminal. So the
base is dark, low-contrast and desaturated, the type is small, and the tables are
dense. Colour is reserved for exceptions only — a healthy host is grey. If
everything is coloured, nothing stands out, and the one row that matters is the one
that gets missed.

**Unknown is never rendered as zero.** Every figure that cannot be measured shows
`—` with the reason beneath it. This is the single most important rule in the app.
The fleet it reports on has repeatedly been misled by tools that said "healthy"
when they could not see: one host shipped metrics into a dead address for days with
`systemctl is-active` reporting fine, another was firewalled off and silently
invisible for four. A dashboard that prints `0 silent hosts` because the metrics
query failed is worse than one that admits it does not know.

**"Enrolled" and "reporting" are separate columns.** They are different facts, and
the gap between them is the number that hides outages. It sits in the summary strip
as `Silent`, next to `Reporting`, so the comparison is unavoidable.

**Facets, not a hierarchy.** A host belongs to a cloud *and* an environment *and* a
product *and* a role simultaneously. Any tree forces one of those to be primary and
buries the other three. The facet values come straight from Teleport labels, so the
vocabulary is the team's own — nothing to translate or learn.

**Exceptions sort first.** The default order puts silent hosts at the top, then
unknown, then healthy. The question being asked is "what is wrong", not "what is
alphabetically first".

**Metrics are proxied through Grafana.** `/api/datasources/proxy/uid/<uid>/…`
rather than talking to VictoriaMetrics directly. One credential, and no need to add
this app to a firewall allowlist — an allowlist that silently drops a quiet client
leaves a host unwatched without anybody noticing.

**The shell renders before the data.** `tsh ls` takes a second or two, which lands
in the band where a spinner is not enough. The layout paints immediately and the
content streams in behind a skeleton of the same shape, so nothing jumps.

## Layout

    src/lib/types.ts      shapes taken from real `tsh ls --format=json` output
    src/lib/config.ts     every source optional; saved settings, then environment, then defaults
    src/lib/store.ts      the data folder: atomic JSON files, the server secret, encryption
    src/lib/auth/         accounts, scrypt, signed sessions, throttling, the setup code;
                          dal.ts is the one place that decides who is asking
    src/proxy.ts          sends visitors without a live session to /login (optimistic only;
                          every data read re-checks the session itself)
    src/app/(app)/        every signed-in page; layout.tsx draws the sidebar once around them, so
                          moving between pages never redraws it (login and setup sit outside)
    src/app/(app)/settings/ the hub, connections/<source>, accounts (list, new, [username]), profile
    src/lib/terminal/     policy.ts (what may run), sessions.ts (PTY, line editor, private
                          Teleport folder, limits, audit), gate.ts (admin + same-origin)
    src/app/api/terminal/ create a session; [id]: its output stream, keystrokes, end
    src/components/settings/sections.ts  the one ordered list of settings pages: hub, side
                          menu and breadcrumbs all read it, so they cannot drift apart
    src/lib/teleport.ts   inventory; probes several paths because tsh is often not on PATH
    src/lib/grafana.ts    alert rules + PromQL through the datasource proxy
    src/lib/alerting/     alerting: http.ts (read/edit tokens, retries), changes.ts (snapshot,
                          apply, read back, restore; the change log and drift), rules.ts,
                          notify.ts (contact points, routing, mute timings, templates), am.ts
                          (silences), route-sim.ts, preview.ts, trial.ts, starters.ts,
                          inventory.ts (export, baseline, lock check)
    src/app/(app)/alerts/ the Alerts pages; actions.ts holds every write, each gated by role
    src/lib/checks/       third-party checks: catalog/ (one file per category), sign.ts (SigV4, JWTs),
                          http.ts, judge.ts, schedule.ts, store.ts, run.ts, scheduler.ts, notify.ts, metrics.ts
    src/app/(app)/third-parties/  list, add (catalog then form), check, edit, settings; actions.ts
    src/lib/fleet.ts      joins the two, collects per-source errors instead of throwing
    src/lib/uptime-kuma.ts  Uptime Kuma's /metrics, read directly (not via Grafana) so the
                          outside view survives a pipeline outage; needs UPTIME_KUMA_API_KEY
    src/lib/kuma/         adding monitors to Uptime Kuma, which has no API for it: link.ts (its own
                          Socket.IO channel over plain HTTP), plan.ts (what to add and how; pure),
                          look.ts (is it answering now?), write.ts (the only code that changes
                          anything there, and all it can do is add)
    src/app/(app)/uptime/ the monitor list; add/ (one address or port, or the names nginx serves
                          that nothing watches yet)

**Testing anything that writes to Uptime Kuma:** never against the real one. Start a throwaway,
`docker run -d --name montra-kuma-test -p 127.0.0.1:3011:3001 louislam/uptime-kuma:2.5.13`, make an
account in it, then point `UPTIME_KUMA_URL` at it.

## Not built yet

Kubernetes, databases and per-host detail pages. The cluster has no metrics in this
stack at all today (`kube_pod_info` and friends return nothing), so a Kubernetes
page would currently be an empty shell — it needs collection first, which is
tracked in the parent project's checklist.

## The identity problem, and why "Unresolved" exists

The estate uses two naming schemes that do not line up. Teleport knows a host as
`celery-1`; its metrics arrive as `ip-10-0-1-23`. `vps-1` reports as
`web`, `reporting-1` as `db1`, `server-001` as
`bm.example.com`.

The first version of this dashboard joined on the Teleport name alone, found
nothing for a third of the hosts, and labelled them **silent**: red figures claiming
an outage that was not happening.

That is precisely the failure this project keeps being bitten by, reproduced by
the tool built to catch it. So the join now distinguishes three states:

| state | meaning |
|---|---|
| **reporting** | a metrics instance was matched to this host |
| **silent** | matched, and confirmed not delivering — a real outage |
| **unresolved** | no instance matched the name; nothing is known either way |

`unresolved` is rendered in amber as a coverage gap and never counted as silent.
Fixing it properly needs a reliable identity mapping between Teleport and the
metrics labels — until that exists, the honest answer is that the dashboard
cannot tell, and it says so.

## The host map

`src/data/host-map.json` maps each Teleport node name to its OS hostname, which
is what the metrics `instance` label uses. The two often differ:
`celery-1` reports as `ip-10-0-1-23`, `reporting-1` as `db1`,
`vps-1` as `web`, `server-001` as `bm.example.com`.

It ships empty. Fill `map` with `"teleport-name": "os-hostname"` for the servers
where the two differ (run `hostname` on each), again after adding or renaming servers.

## Security

The pages read what other tools find: Wazuh, a Trivy scan of the servers' software lists, a weekly website test, the
DigitalOcean API, and MONTRA's own port test from outside. The scripts that run on the servers and fill the `security-*.json`
files are not part of this copy; without them those parts say that nothing was measured.

Servers whose name contains `customer` are treated as somebody else's: they are not tested from outside, and nothing about
them is sent to a model. Change the pattern in `src/lib/security/prober.ts` and `src/lib/reports/explain.ts`.

## Daily reports

*Analysis, Daily reports*: one report per server each morning (06:30 IST, *Analysis, Settings*), made from Grafana, Uptime Kuma,
Wazuh and MONTRA's own security checks. It only reads. The status comes from fixed rules in `src/lib/reports/rules.ts`, whose
limits are at the top of the file.

- Files in the data folder: `report-<day>.json` (90 days), `reports-index.json`, `reports-outages.json`, `reports-settings.json`, `reports-state.json`
- `MONTRA_REPORTS=off` switches the schedule and the notes off
- Explanations by AI and the morning message are off until switched on in *Analysis, Settings*. `MONTRA_AI_URL` and `MONTRA_AI_MODEL` change the
  gateway and the model (default `claude/claude-opus-5`), `MONTRA_AI_KEY` holds its key (secrets.env). What leaves is written by `src/lib/reports/explain.ts`
  and blanked by `redact.ts`; `reports-ai.json` counts the day's tokens
