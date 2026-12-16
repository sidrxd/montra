# UX review — MONTRA dashboard (then named Fleet), 2026-12-15

## What this is, and what it is not

An **expert evaluation**: heuristic review plus a measured accessibility audit against
the running app. That is the right method here — there are two or three engineers who
run this estate, no external user base, and the product is three days old. A usability
lab study would be the wrong instrument.

**It is not user research.** Nobody has watched an operator use this during a real
incident, and that is the single most valuable thing still missing. A plan for it is at
the end.

### Checked against the running app

| | |
|---|---|
| Contrast | measured, every text/background pair, resolved through a canvas |
| Touch targets | measured, every focusable element |
| Keyboard | tabbed through; focus ring confirmed with a real `Tab`, not programmatic focus |
| Landmarks / labels | queried from the DOM |
| Widths | 375px and ~1440px, all four pages |

### Not checked

- No screen reader was run. Landmarks and names are present, but "has an accessible
  name" is not the same as "is usable with VoiceOver or NVDA".
- No colour-blind simulation. The status ramp leans on green/amber/red and pairs colour
  with text everywhere it matters, but that is reasoning, not a test.
- No performance profiling under a slow connection.
- No real task observation. See the plan below.

## Findings

Severity follows the standard scale; frequency is not meaningful with no participants,
so these are expert judgements, not measured rates.

### Fixed during this review

| # | Finding | Severity | Fix |
|---|---|---|---|
| 1 | **No navigation at all below 768px.** The rail is `hidden md:flex`, so on a phone the only reachable page was whichever one you landed on. An on-call engineer checking from a phone could not reach Alerts. | **Critical** — prevents the task entirely | Horizontal nav row below `md`, 6 links, verified present |
| 2 | **No `<main>` landmark.** Nothing to jump to; assistive tech had to traverse the rail on every page. | High | `<main id="content">` wrapping the content column |
| 3 | **No skip link.** Six rail links before content, on every page, every time. | High | Skip link, visible on focus |
| 4 | **Sidebar counts failed contrast** at 4.11:1 against the 4.5:1 needed at 11px. | Moderate | `--text-faint` lifted; re-measured, zero failures across 10 pairs |

### Open

| # | Finding | Severity | Note |
|---|---|---|---|
| 5 | **The table is the only view of 77 hosts.** Scanning for "what is wrong" works because silent sorts first, but there is no way to see shape — nothing answers "is this concentrated in one cloud or spread everywhere". | Moderate | A grouped or density view would answer it; deliberately not built on a guess |
| 6 | **No per-host detail.** Clicking a row does nothing. The natural next question after spotting a host is "what is wrong with *this* one", and the app has no answer. | Moderate | Needs the metrics join to be reliable first — see the identity gap in README |
| 7 | **Figures do not refresh.** The page is a snapshot; freshness is in the rail but nothing updates without a reload. | Moderate | Fine for a tool you open and read. Wrong if it goes on a wall |
| 8 | **No empty state has been seen in anger.** They are written and designed, but the only one exercised was "no URLs" before the token existed. | Low | Worth forcing each once |

## Anti-slop check

Run against the usual tells:

- **Decorative gradient, glassmorphism, glow** — glow is present and is the one thing
  worth defending. It is not decoration: only measured values emit light, and unmeasured
  ones stay dark deliberately, so measured and unmeasured are distinguishable at a glance.
  Remove it and the honesty signal goes with it. The backdrop blur on the top bar is
  closer to decoration and could go.
- **Grids of identical icon-title-sentence cards** — none.
- **Emoji as icons** — none; lucide throughout.
- **Fake stats, lorem ipsum, invented features** — none. Every figure traces to Teleport
  or Grafana, and the four unbuilt sections are empty routes rather than mockups.
- **All-caps eyebrows, middle-dot meta strings, "→" on buttons** — avoided.
- **Mixing unrelated styles** — one palette, one typeface, one radius scale.

One genuine slop risk remains: **four nav items lead nowhere.** Containers and Clusters
are links to routes that do not exist. That is a promise the interface does not keep.

## What actually needs research

The questions this review cannot answer, in order of value:

1. **Watch one real incident.** Not a scripted task — the next time something fires,
   observe which screen gets opened, what gets checked, and where the operator leaves
   the app for a terminal. Every exit to a terminal is a feature the dashboard is
   missing. One session is worth more than any amount of heuristic review.
2. **Ask what they checked this morning, and how.** A five-minute story-based question
   to each of the two or three operators — about the last real thing they looked up, not
   what they would like. Past behaviour, not opinion.
3. **Tree-test the six sections** before building Containers and Clusters. Give each
   person eight real questions ("where would you find out whether chatwoot is running?")
   and see which label they pick. Cheap, and it settles the IA before code exists.

None of these needs a lab, a script, or more than an hour in total.
