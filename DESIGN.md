---
name: MONTRA
description: Every host on one floor, one cabinet per cloud, with what is wrong lit up.
colors:
  locate: "#6aa6ff"
  locate-dim: "#4a7fd0"
  alarm: "#ff5548"
  warn: "#ffb224"
  live: "#4fd585"
  live-lamp: "#3f9e66"
  floor: "#2b2a27"
  floor-seam: "#252421"
  side: "#191816"
  cabinet: "#131210"
  cabinet-edge: "#3b3934"
  rail: "#0c0b0a"
  face: "#22211e"
  face-hi: "#2d2c28"
  tape: "#0f0e0d"
  lens: "#0e0d0c"
  display: "#0a0908"
  display-lit: "#2a1c04"
  text: "#ece9e1"
  text-dim: "#b6b2a8"
  text-faint: "#9a968c"
  line: "#3d3b36"
  line-soft: "#312f2b"
  scope: "#0a0908"
  scope-grid: "#1d1c19"
  ink-1: "#f9f6f0"
  ink-2: "#c6c3bd"
  ink-3: "#95928d"
  ink-4: "#67655f"
  ink-off: "#1c1b19"
typography:
  display:
    fontFamily: "Barlow Condensed, Barlow, ui-sans-serif, sans-serif"
    fontSize: "30px"
    fontWeight: 600
    lineHeight: "26px"
    letterSpacing: "-0.01em"
    fontFeature: "tnum"
  headline:
    fontFamily: "Barlow Condensed, Barlow, ui-sans-serif, sans-serif"
    fontSize: "24px"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.005em"
  title:
    fontFamily: "Barlow Condensed, Barlow, ui-sans-serif, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: 1.25
  cabinet-title:
    fontFamily: "Barlow Condensed, Barlow, ui-sans-serif, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.5
    letterSpacing: "0.01em"
  plate:
    fontFamily: "Barlow Condensed, Barlow, ui-sans-serif, sans-serif"
    fontSize: "15px"
    fontWeight: 500
    lineHeight: 1
  plate-1u:
    fontFamily: "Barlow Condensed, Barlow, ui-sans-serif, sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: 1
    letterSpacing: "0.004em"
  switch:
    fontFamily: "Barlow Condensed, Barlow, ui-sans-serif, sans-serif"
    fontSize: "14px"
    fontWeight: 500
  body:
    fontFamily: "Barlow, ui-sans-serif, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.625
  input-touch:
    fontFamily: "Barlow, ui-sans-serif, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
  label:
    fontFamily: "Barlow, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
  tape:
    fontFamily: "Barlow Condensed, Barlow, ui-sans-serif, sans-serif"
    fontSize: "12px"
    fontWeight: 500
    letterSpacing: "0.01em"
  diag:
    fontFamily: "Barlow Condensed, Barlow, ui-sans-serif, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    lineHeight: 1
    fontFeature: "tnum"
  key:
    fontFamily: "Barlow, ui-sans-serif, sans-serif"
    fontSize: "11.5px"
    fontWeight: 500
    lineHeight: 1.3
  code:
    fontFamily: "ui-monospace, Cascadia Mono, Consolas, monospace"
    fontSize: "0.92em"
rounded:
  hairline: "1px"
  sm: "2px"
  control: "3px"
  md: "4px"
  lamp: "99px"
spacing:
  unit-gap: "1px"
  cabinet-inset: "5px"
  control-gap: "8px"
  cabinet-gap-x: "16px"
  section: "20px"
  gutter: "20px"
  cabinet-gap-y: "24px"
  gutter-md: "28px"
  page-foot: "64px"
components:
  cabinet:
    backgroundColor: "{colors.cabinet}"
    rounded: "{rounded.md}"
    padding: "5px"
  cabinet-header:
    textColor: "{colors.text}"
    typography: "{typography.cabinet-title}"
    height: "32px"
    padding: "0 8px"
  faceplate-1u:
    backgroundColor: "{colors.face}"
    textColor: "{colors.text}"
    typography: "{typography.plate-1u}"
    height: "19px"
    padding: "0 2px 0 6px"
  faceplate-1u-phone:
    typography: "{typography.plate}"
    height: "32px"
    padding: "0 6px 0 10px"
  faceplate-pointed:
    backgroundColor: "{colors.face-hi}"
  faceplate-off:
    backgroundColor: "{colors.rail}"
    textColor: "{colors.text-faint}"
  faceplate-row:
    backgroundColor: "{colors.face}"
    textColor: "{colors.text}"
    typography: "{typography.plate}"
    padding: "8px 12px"
  faceplate-row-hover:
    backgroundColor: "{colors.face-hi}"
  led:
    backgroundColor: "{colors.lens}"
    rounded: "{rounded.lamp}"
    size: "7px"
  led-live:
    backgroundColor: "{colors.live-lamp}"
  led-warn:
    backgroundColor: "{colors.warn}"
  led-alarm:
    backgroundColor: "{colors.alarm}"
  led-locate:
    backgroundColor: "{colors.locate}"
  diag:
    backgroundColor: "{colors.display}"
    textColor: "{colors.warn}"
    typography: "{typography.diag}"
    rounded: "{rounded.hairline}"
    height: "13px"
    padding: "0 4px"
  diag-lit:
    backgroundColor: "{colors.display-lit}"
    textColor: "{colors.warn}"
  diag-off:
    backgroundColor: "{colors.display}"
    textColor: "{colors.text-faint}"
  tape:
    backgroundColor: "{colors.tape}"
    textColor: "{colors.text-dim}"
    typography: "{typography.tape}"
    rounded: "{rounded.sm}"
    height: "20px"
    padding: "0 7px"
  field:
    backgroundColor: "{colors.rail}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    height: "36px"
    padding: "0 10px"
  field-phone:
    typography: "{typography.input-touch}"
    height: "40px"
  switch:
    textColor: "{colors.text-dim}"
    typography: "{typography.switch}"
    rounded: "{rounded.control}"
    height: "32px"
    padding: "0 10px"
  switch-pressed:
    backgroundColor: "{colors.cabinet}"
    textColor: "{colors.text}"
  switch-current:
    backgroundColor: "{colors.face-hi}"
    textColor: "{colors.text}"
  switch-phone:
    height: "40px"
    padding: "0 12px"
  nav-link:
    textColor: "{colors.text-dim}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    height: "36px"
    padding: "0 10px"
  nav-link-hover:
    backgroundColor: "{colors.face}"
    textColor: "{colors.text}"
  nav-link-current:
    backgroundColor: "{colors.face-hi}"
    textColor: "{colors.text}"
  sidebar:
    backgroundColor: "{colors.side}"
    width: "208px"
  icon-rail:
    backgroundColor: "{colors.side}"
    width: "56px"
  pinned-header:
    backgroundColor: "{colors.side}"
    textColor: "{colors.text}"
    typography: "{typography.headline}"
    height: "64px"
  key-cap:
    backgroundColor: "{colors.cabinet}"
    textColor: "{colors.text-faint}"
    typography: "{typography.key}"
    rounded: "{rounded.sm}"
    padding: "2px 5px"
  instrument-display:
    backgroundColor: "{colors.scope}"
    rounded: "{rounded.sm}"
    height: "182px"
  empty-slot:
    backgroundColor: "{colors.rail}"
    textColor: "{colors.text-dim}"
    rounded: "{rounded.sm}"
    padding: "24px"
---

# Design System: MONTRA

## Overview

**Creative North Star: "The Data-Centre Floor"**

MONTRA is drawn as a dim machine hall seen from the front of the racks. The page is a concrete raised floor with tile seams. One powder-black cabinet stands on it per cloud, and every host is a 1U graphite faceplate racked inside one, with its hostname silkscreened in Barlow Condensed. The only light in the room comes from LEDs and small lit displays, so light only ever comes from something that was measured. When the operator opens the overview they see every host at once. The legend line under the headline doubles as the totals. Faults show as amber and red lamps. Pointing at a unit lights its blue locate lamp and opens a readout, and from there the operator leaves for `tsh`.

The density is high and deliberately so: 77 hosts fit in the first viewport at 19px per unit, separated by 1px of rail-black. Healthy hardware is quiet. Green lamps are dimmed and have no bloom, so seventy of them sink into the plates and the few amber and red ones carry across the room. Anything that could not be measured is hatched, never dark and never zero. Neutrals lean warm, like powder-coat and concrete, so the four LED colours are the only saturated or cool things in view.

The overview has no stat-card row over a table. The floor itself is the map. Problems are carried by light, not by position, and a unit never moves when its state changes.

**Key Characteristics:**
- Warm near-black hardware on a seamed concrete floor; colour is signal only.
- Two widths of one family: Barlow Condensed for anything printed on hardware, Barlow for prose.
- LEDs in four colours plus an empty ring; hatching is the one mark for "not measured".
- Physical depth: lit top edges, recessed fields, cabinets casting short real shadows.
- Fixed slots: filters dim units in place and never move or hide them.
- Small radii (1–4px), 1px seams, cage-nut rails.

## Colors

Warm powder-coat and concrete neutrals carry the whole screen, and all saturation is spent on four lamp colours.

### Primary
- **Locate Blue** (#6aa6ff): the "you are here / you are pointing at this" lamp. It marks the current page in the sidebar, the unit under the pointer or focus, a pressed product switch, the selected Find-a-host result, the focus ring, text selection (38% mix) and the caret. It is the only blue on screen.
- **Locate Dim** (#4a7fd0): the quieter locate. Used for the border of a filter select that holds a value, and as the shadcn `--ring`.

### Secondary
- **Alarm Red** (#ff5548): silent hosts (blinking lamp, red "silent" tag, red "Silent" word), firing alert rules, the Firing cabinet's title when anything is firing, and critical meter segments. Blooms 4px.
- **Warn Amber** (#ffb224): pending rules, failed-unit counts in the diagnostic display, warning meter segments, the "Reading Teleport only" source lamp, the source-error banner lamp. Blooms 3px.
- **Live Green** (#4fd585): healthy as text and as a measured quantity, used for the readout's "Reporting", the green meter segments and the copy-confirm check.
- **Live Lamp** (#3f9e66): the healthy LED itself. It is darker than Live Green and has no bloom, so healthy lamps sit back.

### Neutral
- **Raised Floor** (#2b2a27): the page body, under a 72px grid of **Floor Seam** (#252421) lines.
- **Hall Side** (#191816): the sidebar, the phone strip and the pinned header. These are the room's walls, not hardware.
- **Powder Black** (#131210): the cabinet body. Every grouped panel is a cabinet: tables, lists, the readout, notices, the Find dialog.
- **Cabinet Edge** (#3b3934): the 1px frame of a cabinet, the field border, the scrollbar thumb.
- **Rail Black** (#0c0b0a): rails, the gaps between units, recessed field interiors, a filtered-out faceplate.
- **Graphite Face** (#22211e) / **Face Lit** (#2d2c28): the faceplate at rest, and the same plate when pointed at, hovered or current.
- **Tape** (#0f0e0d), **Lens** (#0e0d0c), **Display** (#0a0908), **Display Lit** (#2a1c04): label tape, an unlit LED lens, a dark diagnostic display, and the amber-lit display face.
- **Silkscreen** (#ece9e1), **Silkscreen Dim** (#b6b2a8), **Silkscreen Faint** (#9a968c): primary text, secondary text and meta. Faint still clears 4.7:1 on Face Lit.
- **Line** (#3d3b36) / **Line Soft** (#312f2b): dividers, the header's bottom border, the sidebar edge.

### Named Rules
**The Measured Light Rule.** Saturated colour comes only from a lamp or a lit display, so it only comes from something measured. Neutrals stay warm (hue 68–95, chroma ≤ 0.015). Never use a blue-grey neutral.

**The Quiet Green Rule.** A healthy lamp is lit at Live Lamp with no bloom. Only warn (3px), alarm (4px) and locate (4px) bloom. A green glow is never allowed.

**The Lit Display Rule.** A diagnostic display showing a count is lit. Its face turns Display Lit, its rim turns amber (#5a3d0a) and it gives off a 6px amber glow. An empty display stays dark. A zero is an empty dark display, never a printed "0".

**The One Blue Rule.** Locate blue means pointing, current or focused. It never stands for a status.

### Two lightings: Night and Day
The values above are **Night**, the dim hall and the default. **Day** is the same hall with the lights on, chosen from the Lights switch (sidebar footer; a single stepping key on the icon rail and phone strip) as Auto, Day or Night. Auto follows the device and keeps following it while the page is open. The choice is stored in `localStorage["fleet-theme"]` and applied to `<html data-theme>` by an inline script before first paint (`src/lib/theme-script.ts`), so a day-lit page never flashes dark.

Components never name a colour; they name a part of the hardware (`--lens`, `--display-lit`, `--rail-hole`, `--field`, `--bevel`, `--shade`, `--on-alarm`...), and each lighting says what that part looks like. Adding a colour literal to a component is a defect: give the part a token in both blocks of `globals.css`.

| Part | Night | Day |
|---|---|---|
| Raised floor / seam | #2b2a27 / #252421 | #d6d3cb / #c9c5bc |
| Hall side | #191816 | #eeece7 |
| Cabinet / edge | #131210 / #3b3934 | #f6f5f1 / #c6c2b8 (white powder-coat) |
| Rail | #0c0b0a | #e2dfd7 |
| Face / lit | #22211e / #2d2c28 | #fdfcfa / #eeebe5 |
| Silkscreen / dim / faint | #ece9e1 / #b6b2a8 / #9a968c | #1b1a17 / #47443d / #5b574e |
| Alarm / Warn / Live / Locate (text) | #ff5548 / #ffb224 / #4fd585 / #6aa6ff | #c4301d / #975800 / #1d7f45 / #1f63d6 |
| Alarm / Warn / Live / Locate (lamp) | same as text, Live Lamp #3f9e66 | #e5412d / #e8a11a / #4caf78 / #2f7bf2 |
| Display / lit / ink | #0a0908 / #2a1c04 / amber | #e7e4dd / #fbe7c0 / #7f4a00 |

**The Lamp Is Not The Text Rule.** In Day a state has two colours: a bright one for the lamp and lit meter segments (`--*-lamp`, `--seg-*`), and a darker one for the same state as words, dark enough to read on a white faceplate. Night uses one colour for both. A meter segment or LED takes the lamp colour; a word takes the text colour.

**The Same Hall Rule.** Day changes lighting, never layout, type, shape or meaning: hatching still means not measured, the empty ring still means unresolved, and an empty display still means zero. Every Day text pair was measured at WCAG AA before it was written, and the built pages were scanned after (2,538 text elements across seven pages, none below 4.5:1).

## Typography

**Display Font:** Barlow Condensed (with Barlow, ui-sans-serif)
**Body Font:** Barlow (with ui-sans-serif, system-ui)
**Label/Mono Font:** ui-monospace / Cascadia Mono / Consolas, for `code` and commands only

**Character:** One family in two widths. Barlow comes from road and equipment signage, which is the lettering a rack actually wears. The condensed cut fits a long hostname on a 1U faceplate without dropping below reading size. Both are loaded at 400, 500 and 600 only.

### Hierarchy
- **Display** (Barlow Condensed 600, 30px, 26px line, −0.01em, tabular): a figure read off a panel, such as meter percentages and single readings on the host bench.
- **Headline** (Barlow Condensed 600, 24px from 768px and 21px below, 1.25, −0.005em): the page title in the pinned header. On the overview it states the estate ("77 hosts across 8 clouds").
- **Title** (Barlow Condensed 600, 16–20px, 1.25): section headings, rack titles on the host page, notice and empty-slot titles (17–18px).
- **Cabinet title** (Barlow Condensed 600, 15px, +0.01em): the stencil at the top of a cabinet, with its count beside it in faint tabular plate.
- **Plate** (Barlow Condensed 500, 15–16px, line-height 1): hostnames and rule titles on faceplate rows, cards and finder results.
- **Plate 1U** (Barlow Condensed 500, 13px, line-height 1): the hostname on a floor unit at 640px and up (15px on phones).
- **Body** (Barlow 400, 14px, 1.625): explanations, legend, empty-state copy, capped at 60–90ch.
- **Label** (Barlow 400, 13px): column heads, readout keys, table meta, hints (12.5px).
- **Tape** (Barlow Condensed 500, 12px, +0.01em): facet values on label tape.
- **Diag** (Barlow Condensed 600, 11px, tabular): numerals in the diagnostic display, 16px at bench scale.

### Named Rules
**The Silkscreen Rule.** Anything printed on hardware is Barlow Condensed: hostnames, cabinet and page titles, readings, tape, displays, switch labels. Sentences are Barlow.

**The Sentence-Case Rule.** There are no all-caps labels, no eyebrows and no letterspaced kickers. Tracking stays between −0.01em and +0.01em. A section is named by its title alone. The one exception is the wordmark: the product's name is MONTRA, always in capitals, tracked +0.06em so the capitals do not crowd. It is a name, not a label, and appears only beside the mark.

**The Tabular Rule.** Every figure that can change is tabular: tables, plate text, counts, page numbers and times.

## Layout

**Frame.** The sidebar sits on the left and is 208px wide from 768px. Between 640px and 767px, the width of a laptop window split beside a terminal, it narrows to a 56px icon rail that keeps the current-page locate lamp in its corner. Below 640px it folds into a top strip: a 56px brand row with a Find button, and a horizontally scrolling row of section links. Page gutters are 20px, and 28px from 768px. Content stacks at 20px and ends with 64px of floor.

**Pinned header.** Every page has a pinned header holding the title, refresh controls on the right, and beneath them the page's toolbar: search, then filters, then the result count. On phones the filters fold behind one Filters switch that shows the active count on a locate badge, so the header stays two rows tall. The open panel folds itself away after 48px of scroll. The header publishes its height as `--head-h`. Sortable column heads pin directly beneath it, and `scroll-padding-top` is `--head-h + 16px`, so focused rows and anchors never land under it.

**URL state.** Filters, sort and page live in the address bar, written with `history.replaceState`. Values that equal their defaults are dropped from the URL. A filtered view can be pasted into an incident channel and reloads to the same rows, and Back leaves the page instead of stepping through keystrokes.

**List pages.** Search and filters sit in the pinned header, sortable heads pin beneath it, and the pager sits at the foot. The pager hides entirely when the total fits the smallest page size (25). Page sizes are 25, 50 and 100. Below 1024px a table becomes one faceplate card per row, with the whole plate as the link. Phone controls are 40px tall and inputs are 16px, so iOS does not zoom.

**The floor.** A grid of bay-wide columns, `repeat(auto-fill, minmax(220px, 1fr))` with a 12px aisle between cabinets and 24px between rows. A cabinet takes one column per bay. 220px is measured, not chosen: below it the longest hostname (`app-celery-01`) loses its suffix, so the floor changes layout before it ever squeezes a name. Order is Firing first, then clouds by host count, then a shared "Other clouds" cabinet in which clouds of four hosts or fewer (and unlabelled hosts) each get a shelf with a header. A bay holds 24 units before the cabinet gains a second bay alongside. Units are racked by product, then by name, and their slots never change with state.

Where the floor is narrower than three columns (684px, a laptop window split beside a terminal), Firing cannot stand beside a two-bay cabinet, so it lies down instead: a full-width strip with its rules in 196px columns, rather than a tower alone on its row. This is a container query on the floor, not a viewport breakpoint. A unit is 19px tall from 640px and 32px on phones, where bays stack vertically and cabinets go full width.

**Floor texture.** The body carries a 72px tile-seam grid (1px Floor Seam lines), which reads as 600mm floor tiles seen from above. It is the world's literal floor and appears on the page body only.

### Named Rules
**The Fixed Slot Rule.** A unit's position is set by product and name, never by state or filter. State changes relight a lamp or a display and leave everything else where it was.

**The Pinned Toolbar Rule.** Every list page has a pinned header holding search and filters, sortable column heads pinned beneath it, and a pager that hides when everything fits on one page.

## Elevation & Depth

Depth here is physical. The room light comes from above, so hardware gets a lit top edge, things cut into a panel get an inset shadow, and cabinets cast a short real shadow onto the floor. Glows exist only where something emits light, which means LEDs, lit displays and lit meter segments.

### Shadow Vocabulary
- **Cabinet** (`box-shadow: inset 0 1px 0 color-mix(in srgb, white 6%, transparent), 0 10px 24px -12px rgb(0 0 0 / 0.7), 0 2px 4px rgb(0 0 0 / 0.35)`): every grouped panel, plus the pressed switch in short form (`inset 0 1px 0 rgb(255 255 255 / 0.06), 0 2px 4px rgb(0 0 0 / 0.35)`).
- **Faceplate bevel** (`box-shadow: inset 0 1px 0 color-mix(in srgb, white 5%, transparent)`): the only highlight a faceplate gets.
- **Recess** (`box-shadow: inset 0 1px 2px rgb(0 0 0 / 0.6)`): fields and the copy-command well, cut into the panel.
- **Pinned header** (`box-shadow: 0 6px 14px -10px rgb(0 0 0 / 0.8)`): the header lifting off the content scrolling under it.
- **Lamp bloom** (`0 0 3px 0.5px` warn at 70%; `0 0 4px 1px` alarm or locate at 70%): the light itself, not a glow effect.
- **Lit display** (`0 0 0 1px #5a3d0a, 0 0 6px -1px` warn at 45%): a display with a count.
- **Backdrop** (`rgb(0 0 0 / 0.65)`): behind the Find-a-host dialog.

### Named Rules
**The Light-From-Above Rule.** Highlights fall only on top edges (5–6% white, 1px inset). Inset shadow means recessed. Coloured shadow means something is emitting light.

## Shapes

Hardware corners are nearly square. Cabinets are rounded at 4px, controls (fields, switches, nav links) at 3px, and tape, key caps, inner slots and the focus ring at 2px. Diagnostic displays and meter segments get 1px, and only LEDs are round. Units are separated by 1px of rail-black rather than by borders. Cage-nut rails, 9px wide with a square hole every 20px, frame every bay and every bench-scale faceplate, which keeps 1U legible.

**The hatch** is `repeating-linear-gradient(135deg, transparent 0 3px, text at 22% 3px 4px)`. It appears on a lens (4px tile), on a display, on a meter bar or reading slot, and as an 8px-tall full-width band.

### Named Rules
**The One Unknown Rule.** Hatching is the single mark for "not measured", and it survives every state. A filtered-out display goes dark but keeps its hatch, so a dark unknown can never pass for a dark zero. The only other unknown mark is the empty ring, which is the metrics lamp of an unresolved host (a lens with nothing in it, never "off").

**The Top Band Rule.** Empty and not-measured slots carry a full-width hatched band 8px tall across the top of the slot. Never use side strips or coloured left borders.

## Two watchers

The estate has two independent watchers, and the dashboard keeps them distinct rather than merging them into one health figure:

- **Grafana** watches from inside the pipeline (Alloy, VictoriaMetrics, rules). It explains why something is unhealthy.
- **Uptime Kuma** watches from outside it (its own host, its own bot). It says whether something can be reached at all.

Uptime Kuma is read directly from its `/metrics` with a read-only API key, never through Grafana, so its view survives exactly the outage it exists to catch. Where it appears:
- **Firing cabinet**: an "Uptime Kuma" shelf above the "Grafana rules" shelf. Outside comes first, because "customers cannot reach it" outranks "here is why", and the shelf is short enough to stay in the first screen on a phone. Down and pending monitors are listed; up monitors collapse into one quiet "N up" footnote.
- **Uptime page** (`/uptime`): every monitor, down first, with search, status switches, type and certificate filters, sortable columns and a pager.
- **Add monitors page** (`/uptime/add`, admins): one typed address (a web address, or host:port for a port), or any of the names nginx serves that no monitor covers. The sign-in it needs is asked for in place of the form, once; until then the list still shows, without checkboxes. The names left out because they are not public (`localhost`, bare addresses) are named, not dropped silently.
- **URLs page**: two lamps beside each nginx server name, in fixed positions so they read as two columns: **Uptime Kuma on the left, Grafana's blackbox probe on the right**. A lit lamp is that check's result; a dark lens means the check does not watch that name. Only exceptions get words, on the right of the row ("Kuma down", "Probe 502", "No answer", "Cert 12 d", "Cert expired"), so a healthy column stays quiet. A Coverage filter answers the questions directly: Failing a check, Watched by neither, Watched by Uptime Kuma, Probed by Grafana, Not in Uptime Kuma, Not probed by Grafana. Options exist only for checks that are connected. "Watched by neither" appears only when both are, because a disconnected check cannot vouch for a gap.

The probes come from `lib/probes.ts`: `probe_success` and `probe_http_status_code` from the `blackbox_public_http` job, and certificate expiry from `blackbox_public_tls`, read through Grafana like every other metric. The 535 `blackbox_tcp_traccar` probes are left out because they test localhost ports, not names. A name with several probes (http:// and https://) takes the worst result. Probes run from `probe-host`, inside the estate, which is why they sit beside Uptime Kuma rather than replacing it. Names are matched by hostname only, so a name declared on two hosts shows the same result on both, whichever host DNS actually reaches.

**The Shelf Per Source Rule.** A cabinet that gathers several sources gives each one a shelf with its own count and its own unknown state. One source being unreadable must never make another look clean, and a missing source is never folded into a total as zero.

**The Look First Rule.** MONTRA looks at an address before it adds a monitor for it, following redirects and judging the last answer as Uptime Kuma will. One that is failing is not added: a monitor on it would alert within minutes, and that must be someone's decision. It is listed first with the reason, and has its own "Add anyway"; there is no "add all anyway". An address that must never be checked (the machine itself, cloud metadata) is refused outright and has no such button. A name that only answers over http:// is added that way and the result says so, except when its certificate has expired: that is a fault to show, not to step around. What Uptime Kuma's own first check said is shown after adding, because MONTRA looked from a different server.

**The Not Connected Is Not Up Rule.** Without an API key, Uptime Kuma is "not connected": hatched, with the steps to connect it, and no figure in the sidebar. It is never drawn as "all up". A dark lens ("this check does not watch the name") is drawn only while that check is connected; while it is not, its lamp column is left out entirely, so a missing source never reads as a gap.

Lamps: down blinks red (like a silent host, it cannot be reached), pending is amber, up is the quiet live lamp, maintenance is the hatched lens of "switched off", and no data is the empty ring.

## Components

### Cabinet
*The one container.* It has a Powder Black body, a 1px Cabinet Edge frame, 4px radius, a 5px inset and the Cabinet shadow. The header is 32px tall, with the cabinet title on the left and a faint tabular count on the right. While filtering, the count reads "**n** of total" with the lit count in Silkscreen. The Firing cabinet's title turns Alarm Red when anything fires. Tables, card lists, the host readout, notices, empty slots, source banners and the Find dialog are all cabinets.

### Faceplate (1U unit)
*One host, one plate.* It is a Graphite Face row with a top bevel, holding two LEDs (metrics, then locate), the hostname in Plate 1U, an optional red "silent" tag, and a diagnostic display at the right edge.
- **Pointed or focused:** the plate goes Face Lit, its locate lamp lights, other lit units drop to 70% opacity, and a readout cabinet (288px) opens beside it, flipping left at the floor's edge. The readout is informational only, because the unit itself is the link.
- **Filtered out:** the plate drops to Rail Black, the silkscreen goes Faint, the lamps go out, the silent tag goes Line-grey and the display goes dark but keeps its hatch. The unit stays in its slot and stays a link. Filtered units go dark, never translucent.
- **Silent:** the alarm lamp blinks (1.4s, two steps, 25% trough).

### LED
*A 7px lens.* Unlit it is Lens with an inset shadow and a 1px ring. The states are `live` (Live Lamp, no bloom), `warn`, `alarm`, `locate` (each blooming), `unknown` (an empty 1.5px Faint ring) and `.hatch` (not watching: paused or broken rules, unmeasured footnotes). `data-blink` blinks it, which marks silent hosts and the finder's loading lamp. A lamp never carries meaning alone: every lamp sits next to words, an aria-label or screen-reader text.

### Diagnostic display
*The small readout on a plate.* At rest it is 13px tall with a 24px minimum width, a Display face and Warn numerals that are right-aligned and tabular. With a count it is lit (see The Lit Display Rule). It is hatched when not measured, and dark when filtered out. On the host bench it scales to 22px tall with 16px numerals.

### Tape
*Dymo label for facet values.* It is 20px tall with 7px horizontal padding, a Tape ground, a 1px #2a2824 inner ring, a 2px radius and Silkscreen Dim Tape type. It is used for environment, product, role and cloud on cards, rows and the bench faceplate.

### Buttons: the latching switch
There is no filled primary button, because the dashboards are read-only and every control is a switch. A switch is 32px tall (40px on phones) with 10px padding, Barlow Condensed 500 at 14px and Silkscreen Dim text with a transparent border.
- **Hover:** the border goes Line Soft and the text goes Silkscreen (150ms ease-out).
- **Pressed (`aria-pressed`):** it sits proud on a Powder Black body with a Cabinet Edge border and the short cabinet shadow. If it has an LED, the LED lights locate or live.
- **Current (`aria-current`):** Face Lit body with a Cabinet Edge border. Pager numbers use this.
- **Disabled:** 40% opacity.
- **Standing action** ("Clear filters", the jump to Containers): a switch already seated on Powder Black with a Cabinet Edge border.

### Inputs / Fields
*Recessed like a panel cut-out.* A field is 36px tall (40px and 16px type on phones) with a Rail Black interior, a 1px Cabinet Edge border, a 3px radius and the Recess shadow. The placeholder is Silkscreen Faint.
- **Hover:** border #4a4842.
- **Focus:** border Locate Blue, with no outline.
- **Select with a value:** border Locate Dim, text Silkscreen. Without one, text Dim, and the empty option names the facet ("Environment"), so no visible label is needed. The chevron is drawn with two gradients.
- **Search:** a 16px search glyph inset 12px, and a `/` key cap at the right that becomes a clear button once text is entered. `/` focuses the page's search and Escape clears it.

### Navigation
The sidebar runs on the Hall Side ground. The mark is a cabinet front with three units and one lit lamp, followed by the "MONTRA" wordmark (Plate 600, 19px, tracked 0.06em because it is set in capitals) and a Find-a-host field-button with a Ctrl K key cap. Nav links are 36px tall (40px on the icon rail) with a 16px icon at 80% opacity and Body type in Silkscreen Dim. Hover gives Graphite Face, and current gives Face Lit plus a locate LED, which is how a technician finds a server in a dark row. Section counts sit right in faint tabular type, and a section that cannot be measured shows no figure. The foot shows the source lamp ("Reading Teleport and Grafana"). Settings is not one of the views: it sits at the foot of the sidebar with the room’s controls (the theme switch, the source status), styled as a nav link, and below them a hairline and the signed-in username in Plate with a small "Sign out" switch. On phones Settings joins the end of the section strip and signing out lives on the Settings page. Signing out reloads the page from scratch, so no signed-in screen stays in memory for back/forward.

### Sortable column head and Pager
Column heads are Label type in Silkscreen Faint, turning Silkscreen when sorted. They carry a chevrons-up-down glyph at 60% opacity, or an up or down arrow when active, sit on Powder Black and pin at `top: var(--head-h)`. The pager reads "Showing **a–b** of n noun", followed by a Per page select and switches for Previous, numbered pages (at most seven slots with gaps) and Next. On phones it shows "p of n" in place of the numbers.

### Empty slot and Notice
An empty slot is a cabinet holding a Rail Black slot with the 8px hatched band across its top, then a title in Plate 600 at 17–18px and a body that always names the next step. A Notice adds an empty-ring LED before the title. Neither uses icons as decoration, except the Clusters placeholder's single faint 24px glyph.

### Blanking plate (loading)
Slots that hold nothing yet are filled with blanking plates: Graphite Face crossed by a centred 70%-wide band of vent slots. A line of text or a figure still to come is a plain bar at its size (`.ghost`). Everything already known is real while a page loads: its title, description, section menu, the names of its figures and filters. The header is in place at its final height, with a blinking locate lamp and the source being asked ("Reading Teleport and Grafana") where the read time will be, so nothing jumps when the answer arrives. Plates dim one after another from the top, 70 ms apart, so a page that is reading never looks like one that has stopped; with reduced motion they hold still. The parts are in `components/dashboard/skeleton.tsx`; each page states its own.

The sidebar is never part of a loading state. `app/(app)/layout.tsx` draws it once around every signed-in page, and the lit section is read from the address, so it cannot blink, empty its counts or light the wrong section. A menu link that was pressed and has nothing to show yet blinks its locate lamp.

### Meter (segmented gauge)
A percentage is shown as 20 LED segments, 7px tall with 2px gaps. Each segment takes its colour from its position on the scale: green to 75, amber to 90, red above. Lit segments bloom 3px, and unlit ones stay as dark lenses. The figure above uses Display type, coloured warn or alarm past its threshold. When the value is unmeasured, the whole bar and the figure slot are hatched. Gauges appear on the single-host bench only, as cells of one cabinet divided by 1px rail-black.

### Instrument displays (host history)
*The bench's history, drawn as instruments.* Below the meters on a host's page sits a History toolbar and a rack of displays, all showing one window of time. Each display is a cabinet holding a faceplate with a recessed window (`.scope`: Display black at night, a pale LCD grey by day, a 1px edge and an inset shadow). What is drawn inside is light. Everything comes from the metrics store through Grafana, at most 360 points a series, so 30 days arrive in about a second.

- **Toolbar** (pinned under the page header): the title, latching switches for 1 h, 6 h, 24 h, 7 d and 30 d (24 h by default; the store keeps a little over a month), the window and its resolution in words ("5 min averages"), and a blinking locate lamp with "Reading" while a new window loads. The old drawing stays, dimmed, until the new one lands. Range and zoom live in the address bar (`?range=7d`, `?from=&to=`), so a pasted link opens on the same stretch.
- **Displays**: CPU, memory, network, disk I/O, load, root disk, then two strip groups: Pressure (the kernel's stall figures for CPU, memory and I/O) and Activity (TCP connections, running processes). Each header carries the title, what the axis counts and its unit, the figure at the crosshair (or the latest), and a Table switch. Under each display, one line of what the stretch says in words: peak and when, average, time spent past the limit, totals moved, how fast the root disk is filling and when it would be full.
- **Where it goes**: rings for CPU time over the window (user, kernel, waiting on disk, taken by the hypervisor, idle), memory now (programs, cache it can give back, free), and traffic per interface and I/O per disk when a host has two or more. Then disk space per filesystem as a meter list, and container usage as ranked bars (average CPU in cores and memory, each as a share of the host).
- **Crosshair**: pointing at any display moves one locate-blue crosshair across all of them, and every header reads its value at that moment, so a spike is lined up across CPU, memory, network and disk without moving the pointer. The tooltip appears only on the display under the pointer: the time span the point stands for, the value first, then its breakdown. Arrow keys move the crosshair on a focused display (Shift for ten steps, Home and End), and a live region reads the values aloud.
- **Zoom**: dragging across a display with a mouse zooms every display to that stretch at the finest resolution that keeps it under 360 points (down to single 1-minute readings). "Back to 24 h" returns to the preset. On touch, a horizontal drag scrubs the crosshair instead, and vertical scrolling is left alone.
- **Rings** are the meter bent round: 60 LED segments in a round display window, each part lighting a run in proportion to its share, clockwise from twelve o'clock, the remainder unlit. Every part's figure and share is printed beside the ring, so nothing is read by angle alone, and that list is the ring's table. Pointing at a part, in the ring or the list, outlines its segments in locate blue and dims the rest.

**The Scale Colour Rule.** A trace that has a limit (CPU, memory, disk full) takes the meter's segment colours by its position on the scale: green to the 75% line, amber to 90%, red above, with both lines drawn dashed and numbered. A chart and a meter can never disagree about what is wrong. Only the part past the amber line glows, and only at night.

**The Phosphor Rule.** Every other trace is phosphor in one of four intensities (`--ink-1` to `--ink-4`), never a hue. Each is 15+ OKLab ΔE from the next and from an unlit segment, and the faintest is 3.4:1 on the display, in both lightings. In and out (network, disk) share one axis around a single baseline, in above and out below, so direction is told by position, not colour. Three quantities that would need three colours become small multiples in one cabinet.

**The Peak Haze Rule.** Over long ranges a step averages many readings, which would hide a spike. CPU, memory and load also carry the highest reading in each step, drawn as a haze above the line, and the caption's peak comes from it.

**The Gap Is Hatched Rule.** A step with no reading is hatched across the full height of the display, labelled "No data" where it is wide, and the line breaks. A host enrolled part-way through the window shows its missing start the same way. A display that could not be read says so, and never claims the host reports nothing.

### Labelled field
Forms (sign-in, setup, Settings) use the recessed field with its label printed above it in Label type (Barlow 13px, Silkscreen Dim), 6px above the cut-out, and an optional hint below in 12.5px Faint. Labels are always visible: these forms are filled in rarely, often on a phone, and a placeholder that vanishes on typing is not a label. A secret that is already saved is never sent back to the browser; its field stays empty with the placeholder "Set. Leave blank to keep it."

### Seated submit
A form's main act is a latching switch already seated (Powder Black, Cabinet Edge border, Silkscreen text), never a filled button. Secondary acts ("Test without saving", "Forget saved settings") are plain switches. While a form sends, the pressed switch shows a blinking locate lamp and says what is happening ("Saving and testing"); every switch in the form holds still until it answers.

### Outcome line
After a form answers, one line under it: a live lamp and a sentence for done, an alarm lamp for refused. Refusals say what to do next ("Copy it from the server log…"), never just "invalid". Passwords are never echoed back into a refused form; other fields are.

### Settings: a hub, then pages
Settings is not one long page. It is a hub and a set of pages beneath it, in one order kept in `components/settings/sections.ts`, which the hub, the side menu and the breadcrumbs all read:

- **Connections** (`/settings/connections`): Teleport, Grafana, Uptime Kuma, in the order the dashboard depends on them (which servers exist, what is wrong with them, whether they answer from outside).
- **Access**: Accounts (admins only: a list split into Admins, Operators and Viewers, each by name; "Add an account" and one page per account, where removal lives) and Your account (password, sign out).

The hub draws each group as a cabinet with its stencil title and one line on what it holds, then one faceplate per setting: its name in Plate, a line of what it is, its state as tape, and a chevron. Below 640px the tape moves under the line. Each faceplate opens its page.

**Breadcrumbs** sit before the page title in the pinned header, outermost first: *Settings / Connections / Grafana*. On a phone only the nearest parent shows, as one step back. On screens from 1024px, every page below the hub also carries the **settings menu**: a 208px column of the same groups and items, sticky under the header, with the current item on Face Lit and its locate lamp lit, the same marking the main sidebar uses. The hub has no menu, because it is the menu.

Outcomes of an add or remove are said on the page you land on ("Account x created as a viewer…"), and only when they are still true, so a hand-typed URL cannot claim them.

### Connection panel
Each connection page holds the form in a cabinet with one faceplate: an LED, the word "Connection" in Title type, a short status ("Not tested since this page opened", "Last test passed", "Last test failed"), and a tape at the right naming where its values come from ("Saved in MONTRA", "From the server's environment", "This machine's tsh login", "Not connected"). Below it, "Getting a token" (or the source's equivalent) as numbered steps, since they are a sequence, and "Where each value comes from", one tape per field. **The LED is unlit until a test runs on that panel, then green or red for what the test found.** A panel never lights green just because values are filled in: light only comes from something measured. Test results are a Rail Black slot of lamp rows (lamp, check name in Plate, sentence), so a failure reads as a red lamp beside the step that failed.

### The door
Sign-in and first-run setup sit outside the hall: no sidebar, only the wordmark and a single 420px cabinet with one faceplate, centred on the concrete floor. A one-line note under the cabinet says what to do if this is not your door ("Ask a MONTRA admin to add you").

### Terminal
The terminal is a cabinet holding a faceplate strip and a display. The strip has one lamp (locate blinking while the session starts, live while it is open, unlit once it ends, alarm if it could not start), one sentence saying what the session is doing and when it ends, and one switch: "End session", or a seated "New session" once it has ended. Below it, the display: always dark (#0a0908) in both lightings, like every other lit display in the hall, filling the height left under the header. Text is ui-monospace at 13.5px, the cursor and the `montra` prompt are locate blue, and errors from MONTRA itself are in the alarm colour. On touch screens a row of 40px key caps (Esc, Tab, Ctrl C and the four arrows) sits under the display, because a phone keyboard has none of them. The terminal is a tool, not a view: its link sits at the foot of the sidebar above Settings, shown to admins only. A host's bench page carries a seated "Open terminal" switch beside its `tsh ssh` command, which opens the terminal with that server's command waiting after sign-in.

### Key cap
A key cap is 20px minimum width with Powder Black ground, a 1px Cabinet Edge inner ring, a 1px dark bottom edge, a 2px radius and Key type in Faint. It is used for `/`, Ctrl K, Esc, ↑ ↓ and Enter.

### Alerting pages
Alerts has its own side menu, built like the settings menu: Overview, Rules and Silences; then Notifications (contact points, routing, mute timings, message templates); then Control (changes, alerting settings). Below 1024px it becomes a horizontal strip of switches under the breadcrumbs.

- **Rule editor**: six numbered sections in the order a person thinks (what to watch, when it fires, how long, who hears, the message, where it lives), with "Preview against live data" at the foot. The preview says how many series would fire now, shows the first message rendered, and where each would be delivered. Values typed are never lost to a preview or a refusal.
- **Typed confirmation** for anything hard to undo: the resource's exact name to delete it, ROUTES to replace the routing tree, the count to change rules in bulk, LOCK and ADOPT. A wrong entry is refused with what to type, and the field is cleared.
- **Arm, then act** for small reversible acts in a list (Undo on a change): the switch turns into a seated "Undo this change" beside a plain "Keep".
- **Diff**: a Rail Black slot in ui-monospace 12px, at most 420px tall and scrolling. Removed lines are prefixed with - on a faint alarm tint, added lines with + on a faint live tint, both in the normal text colour so they stay readable; unchanged lines are Faint, and long unchanged runs fold to an ellipsis.
- **Bulk bar**: appears above a list when rows are ticked; "n selected", the change, its value, the count to type, and "Apply to n". Operators see only Pause and Resume. Its outcome stays on the list after the bar closes.
- **Third parties** reuse the same parts: a list with a lamp per check (live, warn, alarm; unlit for not run
  yet and paused), the reason in words, latency, last and next run; a check page with the last result, a
  30-day strip of runs (one cell per run, coloured by result) and a latency line; the add page is the
  catalog as faceplates per category, each with a tape for its cost tier (free, costs per run, sends or
  writes), then the form. Secret fields are masked text fields, never password fields.
- **What a role cannot do is said, not hidden silently**: a page an operator cannot change shows an empty slot naming who can ("Only an admin can edit rules").

## Do's and Don'ts

### Do:
- **Do** put every grouped panel in a cabinet: Powder Black, 1px Cabinet Edge frame, 4px radius, 5px inset, the Cabinet shadow.
- **Do** keep healthy lamps at Live Lamp (#3f9e66) with no bloom, and let only warn, alarm and locate bloom.
- **Do** light a diagnostic display amber when it holds a count, and leave it empty and dark at zero.
- **Do** hatch anything not measured, and keep the hatch through every state, including filtered-out units.
- **Do** dim filtered-out units in place (Rail Black plate, Faint silkscreen, lamps off) and update the cabinet's "n of total".
- **Do** keep filters, sort and page in the URL with `history.replaceState`, and drop defaults from it.
- **Do** give every list page a pinned header with search and filters, sortable heads pinned beneath it at `--head-h`, and a pager that hides when everything fits on one page.
- **Do** turn tables into one faceplate card per row below 1024px, use a 56px icon rail from 640px to 767px, and fold the sidebar into a top strip below 640px.
- **Do** make phone controls 40px tall and inputs 16px.
- **Do** set anything printed on hardware in Barlow Condensed with tabular figures.
- **Do** keep the 72px floor-tile seam grid on the page body as the floor itself.
- **Do** draw a history trace that has a limit in the meter's colours by position, and every other trace in phosphor intensities; give every display a Table switch.

### Don't:
- **Don't** show an unknown as a zero, a dark lamp or an empty display. Use the hatch, or the empty ring for an unresolved metrics lamp.
- **Don't** move, re-sort, hide or fade a unit to translucency when it is filtered out.
- **Don't** bloom a healthy lamp or give green any glow.
- **Don't** use locate blue for a status, or introduce any other blue or a cool grey neutral.
- **Don't** mark an empty or not-measured slot with a side strip or coloured left border. The hatched band goes full width across the top.
- **Don't** use all-caps labels, eyebrows or letterspaced kickers.
- **Don't** put a stat-card row above the floor or above a list page's table. On the overview the legend line is the totals.
- **Don't** add a filled primary button. Controls are latching switches.
- **Don't** round hardware past 4px.
- **Don't** draw a missing reading as zero, or join a line across a gap. Hatch it.
- **Don't** give a chart series a hue of its own. Hue on this floor means state; identity is position, intensity or a strip of its own.
