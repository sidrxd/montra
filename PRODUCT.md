# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The two or three engineers who run a server estate. They know every host by name.
They open MONTRA on a laptop next to a terminal, during normal work and during incidents, and
on a phone when they are on call and something has fired. (Confirmed 2026-12-15.)

## Product Purpose

One read-only view of the whole estate: which hosts are enrolled in Teleport, which are
delivering metrics, which alert rules are firing or paused, which URLs each host serves, and
what runs on each host. Success is answering two questions within seconds of opening it:
what does the fleet look like, and what in it is wrong.

## Positioning

MONTRA joins two sources nobody else joins for this estate: Teleport inventory (`tsh ls`) and
Grafana (alert rules, plus PromQL through the datasource proxy). It keeps three states apart that
other tools blur: reporting, silent (matched and confirmed not delivering), and unresolved (the
host's Teleport name could not be matched to a metrics instance). It never shows an unknown as
zero.

## Operating Context

- Read beside `tsh` and a shell; the operator leaves MONTRA for a terminal to act.
- The overview loads as a snapshot; `tsh ls` takes one to two seconds, so the shell paints first
  and content streams in.
- On a phone, during on-call, the check is short: is it real, where is it, how big.

## Capabilities and Constraints

- Pages: Overview, Hosts, host detail, Alerts, URLs, Containers. Clusters is a placeholder: the
  Kubernetes cluster has no metrics in this stack yet.
- Facets come straight from Teleport labels: cloud, environment, product, role. A host belongs to
  all four at once; none is primary.
- Real figures on 2026-12-15: 77 hosts, 49 reporting, 28 unresolved, 77 alert rules (14 firing,
  26 paused), 173 server names.
- Identity gap: Teleport names and metrics instance names differ on 28 hosts
  (celery-1 reports as ip-10-0-1-23). Unresolved is a coverage gap, never an outage.
- The dashboards are read-only: MONTRA itself never changes a server and holds no access of its own.
- One exception, chosen 2026-12-16: the **terminal** (admins only). It runs `tsh` and nothing else, as
  the signed-in person's own Teleport identity, which they sign into inside the terminal once a day; it is
  kept for them alone until it expires, they run tsh logout, or they sign out of MONTRA.
  What they do there is theirs, under their Teleport roles, and Teleport records it under their name.
- Behind its own sign-in (since 2026-12-15). Admins connect sources and manage accounts in
  Settings; viewers read. First run is guarded by a one-time setup code from the server log.

## Brand Commitments

- Name: MONTRA, always in capitals. (Renamed from Fleet by the user, 2026-12-15.)
- A left sidebar for navigation stays. (User decision, 2026-12-15.)
- The user's bar: "it should be beautiful". The previous dark build was rejected as not good
  enough.

## Evidence on Hand

All figures come from Teleport and Grafana at request time. No invented hosts, stats, or
features. Unbuilt sections are empty routes, not mockups.

## Product Principles

1. Unknown is never zero. A figure that cannot be measured shows a dash and the reason.
2. Exceptions first. Healthy is quiet; what is wrong is the loudest thing on the screen.
3. The fleet is the map. The first screen shows every host at once, with problems on top of it.
4. Facets, not a hierarchy. The team's own label vocabulary is the navigation.
5. Hand off to the terminal. Every host name is something the operator can copy into `tsh ssh`.

## Accessibility & Inclusion

WCAG 2.2 AA contrast, full keyboard use with visible focus, colour never the only signal for a
state, usable at 375px wide.
