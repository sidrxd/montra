# MONTRA

> This is the public copy. Server names, domains and logins from the estate it was built for are
> replaced with examples (`teleport.example.com`, `celery-1`, `ops`), and the two fleet data files
> in `src/data/` ship empty. Fill them for your own fleet (see "The host map" below), then sign in
> to `/setup` with the code MONTRA prints on first start.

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
| Grafana | address and a service-account token with the Viewer role; the metrics datasource is picked automatically if there is only one |
| Uptime Kuma | address and a read-only API key |

Every source is optional. A missing one degrades its panels to "not connected",
never to healthy or zero.

**Where values come from**, in order: saved in Settings, then the server's
environment (`.env.local`, see `.env.example`), then a built-in default. So an
existing `.env.local` keeps working, and Settings shows which source each panel
is using. Two values are environment-only on purpose: `TSH_PATH` (which program
MONTRA runs, so no form can point it at another executable) and `MONTRA_SECRET`.

**Accounts.** Admins change connections and accounts; viewers read the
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
  **The trade-off, chosen 2026-12-16:** while an admin is signed in to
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
has already cost this fleet four days of blindness on one host.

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
    src/app/settings/     the hub, connections/<source>, accounts (list, new, [username]), profile
    src/lib/terminal/     policy.ts (what may run), sessions.ts (PTY, line editor, private
                          Teleport folder, limits, audit), gate.ts (admin + same-origin)
    src/app/api/terminal/ create a session; [id]: its output stream, keystrokes, end
    src/components/settings/sections.ts  the one ordered list of settings pages: hub, side
                          menu and breadcrumbs all read it, so they cannot drift apart
    src/lib/teleport.ts   inventory; probes several paths because tsh is often not on PATH
    src/lib/grafana.ts    alert rules + PromQL through the datasource proxy
    src/lib/fleet.ts      joins the two, collects per-source errors instead of throwing
    src/lib/uptime-kuma.ts  Uptime Kuma's /metrics, read directly (not via Grafana) so the
                          outside view survives a pipeline outage; needs UPTIME_KUMA_API_KEY

## Not built yet

Kubernetes, databases and per-host detail pages. The cluster has no metrics in this
stack at all today (`kube_pod_info` and friends return nothing), so a Kubernetes
page would currently be an empty shell — it needs collection first, which is
tracked in the parent project's checklist.

## The identity problem, and why "Unresolved" exists

The estate uses two naming schemes that do not line up. Teleport knows a host as
`celery-1`; its metrics arrive as `ip-10-0-1-23`. `vps-1` reports as
`web`, `reporting-1` as `db1`, `server-001` as
`bm.example.com`. Of 77 Teleport nodes, only 49 have a metrics instance matching
the name Teleport uses.

The first version of this dashboard joined on the Teleport name alone, found
nothing for the other 28, and labelled them **silent** — 28 red figures claiming
an outage that was not happening. 73 hosts were reporting perfectly well.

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
is what the metrics `instance` label uses. 24 of 77 nodes differ:
`celery-1` reports as `ip-10-0-1-23`, `reporting-1` as `db1`,
`vps-1` as `web`, `server-001` as `bm.example.com`.

Before it existed the join matched on Teleport names alone and reported
**28 healthy hosts as silent**. With it: **73 reporting, 4 unresolved** — and the
4 are genuine, three of them nodes where no login works at all.

Both data files ship empty in this repository; fill them for your own fleet:

- `src/data/host-map.json`: `{ "<teleport node name>": "<its OS hostname>" }`. Get it by running
  `hostname` on each node, for example with `tsh ssh <login>@<node> hostname`.
- `src/data/host-logins.json`: `{ "<teleport node name>": "<a login that works there>" }`, used to
  prefill `tsh ssh` and the terminal's "Open terminal". Unlisted nodes fall back to `ops`.

Try several logins per node when you build them: a sweep that assumes one login silently reports
healthy hosts as unreachable.
