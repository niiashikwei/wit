# Hybrid design paradigm: "Verdict, then evidence"

Status: removed in 2.12 (UX-29) with Bleach and Stormlight; kept as history. It was the spec for engineers. Rationale and sources: `docs/ux-research.md`. Constraints: Node/TypeScript server, vanilla JS, no libraries, no network, WCAG 2.2 AA, keyboard-first, light and dark, reduced-motion aware, usable down to 360 CSS px.

## 0. Idea in one paragraph

Every view is a martini glass: one authored sentence answering the view's question (the stem), three or four key numbers, then a controlled widening into "Why?" and details. The four reading levels are a discrete semantic zoom: the same object is re-drawn, not scrolled to. Navigation is a quiet left rail plus ⌘K; the scope bar is always visible and always plain-language. Uncertainty and evidence grade are part of every number, not a footnote.

Signature ideas:
1. **Answer line**: a generated sentence per view whose strength is capped by its evidence grade (it cannot say "Helping" for a Too early result).
2. **Level dial**: levels 1-4 as a keyboard-reachable semantic zoom (keys 1-4), remembered per view, with "changed since last visit" markers that survive collapse.
3. **Certainty glyph**: every figure carries a small shape-coded grade mark and a range on demand; "≈" always has a range one keypress away.
4. **One radial composite** (the "Pulse") on Overview, always twinned by a ranked bullet list.
5. **Teaching palette**: ⌘K rows show their shortcuts; the palette is the single index of views, scopes, glossary terms and actions.
6. **Bullet-graph target language** across Flow, Quality, Cost and Practices, with a shared scale in small multiples.

## 1. Layout

Regions (desktop, at least 1024 px):

```
+--------+---------------------------------------------------+
| Rail   | Scope bar (sticky, one row)                       |
| 208 px |---------------------------------------------------|
|        | L1 Answer line (h1 + sentence + grade glyph)       |
| views  | L2 Key numbers (3-4 tiles, one row)               |
|        | L3 "Why?" (disclosure, closed by default)         |
|        | L4 Details (tabs: Chart, Table, Method)           |
+--------+---------------------------------------------------+
```

- Grid: 8 px base; content column max 1120 px, centred; gutters 24 px (16 px at under 768 px; 12 px at 360 px).
- Density: comfortable by default (row height 40 px), compact toggle (row 32 px). Both keep targets at least 24 by 24 CSS px (WCAG 2.5.8); interactive targets are 40 px by default.
- Level 1 and 2 together fit one viewport at 1280 by 720 and at 360 by 640 without scrolling (Few's one-screen rule). Level 3 opens inline below; level 4 below that.
- Wide screens (at least 1280 px): when level 3 or 4 is open, level 1-2 stay pinned in a 320 px left column of the content area (overview+detail), so the headline never scrolls away. Under 1280 px, the headline collapses to a one-line sticky summary (see 8).
- Scope bar: Project, Product lens, Branch, Range, Compare. Each is a button with a visible value ("Project: wit, Range: 30 days"), never an icon-only control. It sticks to the top; the sticky bar must not cover focus (WCAG 2.4.11), so `scroll-padding-top` equals bar height plus 8 px.
- Landmarks: `header` (scope bar), `nav` (rail), `main` (one `h1`), `aside` (level 3 where side-by-side), `footer` (data freshness, version).

## 2. Navigation model

- Rail lists: Overview, Flow, Quality, Cost, Practices, Setup, Coach, Discover, Improvements, Glossary. Order matches importance of the headline question; Improvements shows a count badge (text, not colour only).
- URL hash per view and level: `#/cost?level=3&why=2`. Back button steps through levels and views. Scope is stored in the query, so every state is linkable.
- ⌘K (Ctrl+K elsewhere) opens the palette from anywhere, including with the focus in a chart. "/" opens it too, unless typing in a field.
- At under 768 px the rail becomes a bottom sheet opened by a labelled "Views" button; the scope bar becomes a single "Scope: wit, 30 d" button opening a sheet.
- No breadcrumbs: depth is at most view and level.

## 3. The four levels

| Level | Name | Holds | Key |
|---|---|---|---|
| 1 | Answer | `h1` view name, answer sentence, verdict chip, grade glyph, one "changed" marker | 1 |
| 2 | Numbers | 3-4 tiles: value, unit, delta vs previous range, bullet or sparkline, grade glyph | 2 |
| 3 | Why? | A disclosure region: the 3 strongest drivers, each a sentence plus mini chart, and confounders | 3 |
| 4 | Details | Tabs: Chart (full form for the view), Table (accessible twin), Method (definitions, sample size, formulas) | 4 |

Rules: keys 1-4 jump to and focus the heading of that level and set `aria-expanded` on the toggles of the levels at and above it (the levels below stay collapsed, so 3 means "show up to Why?"). A level never hides a verdict or grade belonging to levels above it. The last level used per view is stored in `localStorage` (key `wit.level.<view>`); if storage is unavailable, default to 2.

## 4. Chart forms per view

Rule: position and length encodings first (Cleveland and McGill), one chart form per question, a table twin always.

| View | L1 answer asks | L2 tiles | L4 chart form and why |
|---|---|---|---|
| Overview | "Is AI-assisted work going well this range?" | Verdict count (Helping, No difference, Hurting, Too early), spend, shipped, top improvement | The **Pulse** radial composite (5-8 spokes, each a normalised score 0-100, a ring at the target) plus a ranked bullet list as the real encoding. Radial for gist only; the list carries the numbers. Daily series below as a small-multiples strip (one row per measure, shared x, own y). |
| Flow | "Is work moving faster or slower?" | Cycle time, time to first change, prompts per change, queue time | **Bullet graphs** (actual vs target vs previous) for tiles; **horizontal box plot or dot strip** per stage because durations are skewed; timeline of what changed under it. |
| Quality | "Is the code holding up?" | Test pass rate, rework rate, review findings, defects | **Slope chart** (before vs after a change) per measure, with interval whiskers; **small multiples** by product lens on a shared scale. |
| Cost | "What is spend buying?" | Spend, cost per change, cache hit rate, ≈ waste | **Stacked bar by day** is rejected for the main view (the baseline moves for upper segments); use **line plus ranked bars** (position on common scale), and a **bullet graph** vs budget. Waste values carry ≈ with range. |
| Practices | "Which practices help?" | Practices on, verdict counts, strongest effect, evidence grade | **Dot plot with intervals** (practice by effect), sorted by effect, shape-coded by verdict; a **verdict table** is the twin. |
| Setup | "Is my setup healthy?" | Hooks slow/noisy, unused skills, agents, MCP load | **Ranked bars** of cost or time per hook, skill, agent; a **matrix** (small multiples) of what ran when. |
| Coach | "What should I change in my prompts?" | Weakest prompt score, recurring miss, improvement trend, prompts reviewed | **Before/after text diff** is the main form; **sparkline** per criterion. Text first, chart second. |
| Discover | "What could I try, keep, switch or drop?" | Top recommendation, ≈ value a month, switching cost, trials running | **Ranked list with bullet graphs** (value vs cost on one scale), grade glyph per row; scatter of value vs cost only as an optional tab (shape-coded). |
| Improvements | "What should I do next?" | Open count, top value ≈, applied, snoozed | **Ordered list** of cards, ranked by ≈ value minus cost; **timeline** of applied changes with result markers. No chart as the main form: this is an action list. |
| Glossary | "What does this term mean here?" | (none: skip L2; show term count only) | **Searchable definition list**, each with "Where used" links and an example number. |

Colour usage across all: one hue family per verdict, shape redundancy, no more than 4 hues per chart (see 7).

## 5. Interaction model

Keyboard map (global unless noted):

| Key | Action |
|---|---|
| ⌘K / Ctrl+K, "/" | Open palette |
| g then o, f, q, c, p, s, a, d, i, l | Go to Overview, Flow, Quality, Cost, Practices, Setup, Coach (a), Discover, Improvements, Glossary (l) |
| 1 2 3 4 | Set reading level |
| [ and ] | Previous / next range preset |
| p | Project picker; also b branch, r range, m compare, l lens (single-key when focus is not in an input; ignored with modifier) |
| j / k | Next / previous row in the focused list |
| Enter / Space | Activate |
| . | Actions menu for the focused item |
| ? | Shortcut sheet |
| Esc | Close the top-most layer (palette, popover, sheet), then collapse level 3-4 |

Keys are documented in a `?` dialog and in the palette. All single-key shortcuts can be turned off in Setup (WCAG 2.1.4); they are inactive while a text field, combobox or dialog holds focus.

Focus:
- Visible focus ring: 3 px solid `--focus` with 2 px offset (contrast 3:1 or more against both adjacent colours; see 7).
- On level change, move focus to that level's heading (`tabindex="-1"`) and announce via a polite live region "Level 3, Why?".
- On view change, focus `h1` and announce the answer sentence in the same live region.
- Charts are one tab stop each (a `role="group"` with the summary). Arrow keys move between points inside; Home/End jump to first/last; Esc returns to the group; Tab leaves.
- Modals trap focus and restore it to the opener.

Palette (⌘K):
- `role="dialog"` with an input `role="combobox"` and a `role="listbox"` of results (APG combobox pattern), `aria-activedescendant` for selection.
- Result groups: Go to, Scope, Glossary, Actions, Recent. Row shows label, type, and shortcut.
- Fuzzy match on label and aliases; empty query shows Recent and Suggested for the current view. Open under 100 ms; results under 50 ms for local data.
- Scope parsing: typing "cost wit last 7 days" resolves to view, project and range, shown as a preview chip row before Enter.
- Every palette command has a visible control equivalent.

Transitions: see 6. Persisted state: scope, level per view, density, theme override.

## 6. Motion

| Event | Motion (default) | Reduced-motion alternative |
|---|---|---|
| Level open/close | Height and opacity, 160 ms ease-out | Instant swap, no animation |
| View change | Content cross-fade, 120 ms | Instant |
| Palette open | Fade and 4 px rise, 120 ms | Instant |
| Chart load | Marks draw from baseline over 240 ms | Marks appear in final position |
| Value change (live refresh) | Tile value cross-fades 120 ms, with a "changed" dot | Value swaps, with a "changed" dot and a text "updated" in the live region |

Rules: `@media (prefers-reduced-motion: reduce)` sets all durations to 0 (and the JS reads `matchMedia` so it never schedules animation). No looping animation, no parallax, no auto-advancing content. Nothing flashes. Animation never carries information that is not also in text. A manual "Reduce motion" toggle in Setup overrides the OS setting in the same direction only.

## 7. Tokens

All values computed as WCAG 2.x relative-luminance contrast. Text needs 4.5:1; large text and graphics, borders of controls and focus need 3:1.

### Light

| Token | Hex | Role | Contrast |
|---|---|---|---|
| `--bg` | #FFFFFF | page | |
| `--surface` | #F4F6F9 | cards, rail | |
| `--text` | #14181F | body | 17.79 on bg, 16.44 on surface |
| `--text-muted` | #4A5260 | secondary | 7.87 / 7.27 |
| `--border-strong` | #7B8494 | control borders, chart axes | 3.77 / 3.48 |
| `--border` | #D9DEE6 | decorative separators only | n/a (not required) |
| `--accent` | #0A58C7 | links, selected, primary series | 6.49 / 6.00 |
| `--focus` | #0A58C7 | focus ring | 6.49 / 6.00 |
| `--helping` | #0B6E4F | Helping verdict | 6.25 / 5.78 |
| `--hurting` | #B3261E | Hurting verdict | 6.54 / 6.04 |
| `--nodiff` | #4A5260 | No difference | 7.87 / 7.27 |
| `--tooearly` | #8A5A00 | Too early | 5.93 / 5.47 |
| `--series-2` | #B14A00 | second series | 5.46 / 5.04 |
| `--on-accent` | #FFFFFF on `--accent` | button text | 6.49 |
| helping tint bg `#E3F3EC` | with `--helping` text | verdict chip | 5.45 |

### Dark

| Token | Hex | Role | Contrast |
|---|---|---|---|
| `--bg` | #0E1217 | page | |
| `--surface` | #171C24 | cards, rail | |
| `--text` | #E8EBF0 | body | 15.72 on bg, 14.31 on surface |
| `--text-muted` | #A9B1BE | secondary | 8.70 / 7.91 |
| `--border-strong` | #7E8898 | control borders, axes | 5.25 / 4.77 |
| `--accent` | #7DB2FF | links, primary series | 8.67 / 7.89 |
| `--focus` | #9CC5FF | focus ring | 10.60 / 9.64 |
| `--helping` | #4CC38A | Helping | 8.48 / 7.72 |
| `--hurting` | #FF8A80 | Hurting | 8.23 / 7.49 |
| `--nodiff` | #A9B1BE | No difference | 8.70 / 7.91 |
| `--tooearly` | #E5B04A | Too early | 9.52 / 8.66 |
| `--series-2` | #F0A15B | second series | 8.91 / 8.11 |
| `--on-accent` | #0E1217 on `--accent` | button text | 8.67 |
| helping tint bg `#12281E` | with `--helping` text | verdict chip | 7.03 |

Palette logic: the verdict hues are derived from the Okabe-Ito family (blue, bluish green, vermillion, orange) darkened or lightened until they pass; they are never the only cue. The hue pair green/red is separated by luminance and by shape. Hue-only cues are banned: verdict = hue plus glyph plus word.

Verdict glyphs (shape-coded, 16 px, with text label always beside or in an accessible name): Helping = filled up-triangle; Hurting = filled down-triangle; No difference = hollow circle with bar; Too early = dashed hollow circle. Evidence grade glyph: 1-4 filled pips with the word (for example "Strong", "Moderate", "Weak", "Anecdotal") for the grades Wit defines.

Theming: `prefers-color-scheme` default, manual override stored in `localStorage`; `color-scheme: light dark` on `:root`; `forced-colors: active` falls back to `CanvasText` / `Highlight` system colours with 2 px borders on all marks (SVG uses `currentColor`).

Typography: system UI stack (`ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`), numerals `font-variant-numeric: tabular-nums`; mono for IDs, paths. Scale (rem, base 16 px): 0.8125 caption, 0.9375 body-s, 1 body, 1.125 lead, 1.375 h3, 1.75 h2, 2.25 answer line on desktop (1.5 at 360 px), 2.75 key-number value (2 at 360 px). Line-height 1.5 body, 1.2 headings, measure at most 72ch. Min text 13 px; never set text below 12 px. Reflows and works at 200% text size and at 400% zoom (1.4.10).

Spacing: 4, 8, 12, 16, 24, 32, 48 px. Radius 6 px (controls), 10 px (cards). Elevation by border and surface shift, not shadow, so it survives forced-colors.

## 8. Uncertainty and evidence-grade treatment

- Every key number has: value, unit, delta vs the previous range, grade glyph. If the grade is below "Moderate", the value renders with "≈" and the grade word is visible (not only in a tooltip).
- "≈" rule: figures that come from counterfactual estimation use "≈"; selecting the figure (Enter) opens an inline popover "Probably between A and B (about 80%)", the sample size and the method link. The same text is in the DOM as a visually hidden suffix, so a screen reader reads "about 12 minutes saved, probably between 4 and 18".
- Ranges are written in words first, then drawn as an interval band or whisker. The popover states the interval describes the average, not any one session (Hofman et al., 2020).
- Compare results show a 20-dot quantile dotplot in Why? (level 3), one dot per 5% of the distribution, shape and hue by side.
- Verdict logic is the existing product rule; the UI never softens or strengthens it. The answer sentence template: "<Verdict> <effect>, <grade word> evidence from <n> sessions." For Too early: "Too early to say: <n> of <needed> sessions so far."
- Too early is shown as a progress bullet (sessions so far vs needed) so the state looks like progress, not failure.
- No red for Too early or No difference. Red and "Hurting" only appear together.

## 9. States

| State | Treatment |
|---|---|
| Empty (no sessions yet) | `h1` plus a plain sentence ("No sessions in this scope yet"), what produces data, and one button ("Widen the range" or "How Wit collects data"). Charts are replaced by their empty frame with the text; no placeholder fake data. |
| Too early | The view renders normally, but L1 says "Too early to say" with the progress bullet; tiles show the measure so far with a dashed outline; Discover and Improvements still list what is known, labelled by grade. |
| Loading | Skeleton blocks sized to final layout (no layout shift), `aria-busy="true"` on the region; after 1 s a text "Reading your history" appears; after 10 s offer "Cancel". Reduced motion: static skeleton, no shimmer. |
| Partial data | A banner `role="status"` names the gap ("Branch data missing for 3 sessions") and links to the Method tab; numbers get the lower grade. |
| Error | `role="alert"` message in plain words: what failed, whether data is safe, one retry button, and a "Copy details" button. The rest of the page stays usable. |
| Offline/stale | Wit is local; "stale" means the collector has not written since N minutes: footer text "Last updated 14 min ago" and a Refresh button. |

## 10. Responsive behaviour (360 px)

- Single column; rail becomes the "Views" button, scope bar becomes the "Scope" button; both open bottom sheets (`role="dialog"`, focus trapped, Esc and a visible Close).
- Level 1 shows `h1` (1.5 rem), sentence, verdict chip. Level 2 tiles become a 2-column grid (a 1-column stack under 340 px); each tile at least 44 px tall.
- Wide-screen pinned headline becomes a one-line sticky summary with the verdict glyph, word and the view name (40 px tall; focus padding accounted).
- Charts: same forms, simplified: bullet graphs stay, small multiples stack, the Pulse radial hides and its ranked list shows (the list is always the data). Axis labels at least 12 px, at most 4 ticks. No horizontal scroll for the page (1.4.10); data tables get `overflow-x:auto` in a focusable `region` with a label.
- Touch: no hover-only content; every tooltip is also a tap/Enter popover. Palette is a full-screen sheet; its trigger is a visible "Search" button.
- Tested widths: 360, 768, 1024, 1280, and 400% zoom at 1280 (which equals 320 px).

## 11. Accessibility semantics

Page: `lang`, a skip link "Skip to main content", landmarks per section 1, one `h1`, headings h2 per level (`Answer`, `Key numbers`, `Why?`, `Details`).

Levels: toggles are `<button aria-expanded aria-controls>`; regions `role="region" aria-labelledby`.

Key-number tile: `<div role="group" aria-labelledby=name aria-describedby=summary>`; summary text, for example "Cost per change: 4.20 dollars, down 12 percent from the previous 30 days, moderate evidence". Delta direction is text ("down 12 percent"), not colour or arrows alone.

Charts: each chart is an `<figure>` with `<figcaption>` stating the finding and an SVG `role="img"` with `aria-labelledby` (title) and `aria-describedby` (long description: trend, min, max, latest, anything crossing a target). A "View as table" button toggles the real `<table>` (with `<caption>`, `<th scope>`), which is the accessible twin and is also the Table tab. Interactive charts expose points as focusable children in a `role="group"` with `aria-roledescription="chart"`, `aria-label` per point containing the category, value, unit and range. Roving tabindex, arrow keys, Home/End. Sparklines: `role="img"` with the text "trend, 14 days: up from 3.1 to 4.2" and are decorative duplicates where adjacent text already says it (`aria-hidden`, text exists nearby).

The Pulse: `role="img"` labelled "Pulse: 6 measures, 4 at or above target, 2 below", `aria-describedby` pointing at the ranked list; the list is the primary content. No information lives only in the radial.

Verdict chip: `<span>` with the glyph `aria-hidden` and the word always in text; grade glyph pips `aria-hidden` with a text word.

Live regions: a single polite region (`role="status"`) for level, view, scope changes, refresh; errors via `role="alert"`. Announce at most one message per user action.

Palette: APG combobox plus listbox; `aria-expanded`, `aria-controls`, `aria-activedescendant`; result count announced ("5 results").

Forms and controls: all inputs labelled, errors associated via `aria-describedby`, minimum target 24 px (40 px default), no drag-only interactions (reordering in Improvements has Move up/down buttons, 2.5.7), no time limits, no auto-refresh that moves focus.

Audit: each chart form passes the Chartability intermediate set (14 items) before merge, a keyboard-only run, a 200% text and 400% zoom run, forced-colors and reduced-motion runs, and a screen-reader run (VoiceOver plus NVDA) on one view per release.

## 12. Per-view layout notes (beyond section 4)

- **Where Why? and details live**: Why? is an inline disclosure directly under Key numbers (level 3); details are tabs below it (level 4). On wide screens the Why? opens in the right pane so the headline stays visible.
- **Improvements**: each card: action sentence, ≈ value a month with range, switching cost, grade glyph, buttons (Apply, Compare, Snooze). "Apply" is never the default focus after opening (avoid accidental changes). Applied items move to a Changes timeline with result markers (Helping, No difference, Hurting, Too early) once enough data exists.
- **Glossary**: term list with a search input; each term has plain definition, formula, "Seen in" links; deep links from any underlined term in the product open the term in a popover and the full entry on Enter.
- **Timeline of what changed**: a thin strip under the daily series on every view that has a time axis; markers are focusable buttons with labels (date, change). It is also part of the table twin as a "Changes" column.
- **Targets**: drawn as a marker on every bullet graph; set in a popover with a numeric input (no sliders without a text equivalent).

## 13. What the Hybrid borrows and rejects

### From Samsara (wheel-of-life radial)

| Borrow | Why |
|---|---|
| One radial composite (the Pulse) on Overview only | A radial shape shows balance and unevenness at a glance, which suits the "how is everything" headline. |
| A "balance" reading: which spoke is the weakest | Directs the eye to the next improvement. |
| Circular progress for Too early (sessions needed) | Natural for "n of m", but redrawn as a bullet when comparing. |

| Reject | Why |
|---|---|
| Radial as the main navigation | Angles are harder to scan and to operate by keyboard than a list; spokes have no natural order. |
| Radial for comparing across measures or time | Polygon area depends on axis order; each spoke has its own scale (research section 9). |
| Rings as the only encoding | Fails Chartability's non-visual and text-alternative checks unless twinned; the Hybrid twins it with the ranked list. |
| Radial layouts at 360 px | Labels collide; the list stands alone there. |

### From Google Earth (globe, semantic zoom, layers, time slider)

| Borrow | Why |
|---|---|
| Semantic zoom for the four levels | The same object re-rendered at different scales matches "headline, numbers, why, details". Discrete, not continuous. |
| Layers as the product lens and compare toggles | Layers (Claude Code, Codex, others) switch what is drawn on the same frame. They are check-able controls, not hidden menus. |
| A time slider as the Range control | The Range preset plus a keyboard-accessible two-handle range input with text fields (a drag alternative, 2.5.7). Not a scrubbing animation. |
| History and bookmarks as "Recent" in the palette | Fits the Shneiderman history task. |

| Reject | Why |
|---|---|
| Globe or any spatial metaphor | Wit's data has no geography; a map would add decoration with no encoding (data-ink). |
| Free pan and zoom | Breaks keyboard-first and 360 px; the levels give the same control with fewer moves. |
| Animated fly-to transitions | Motion sickness risk, conflicts with calm and reduced-motion; the swap is an instant or 120 ms fade. |
| Time-lapse playback | Animation carrying information; replaced by a static timeline of changes. |

## 14. Build notes

- Everything above is CSS custom properties plus vanilla JS; charts are hand-written SVG helpers (bullet, dot-with-interval, slope, sparkline, quantile dotplot, ranked bars, Pulse), each with a mandatory `describe()` that emits the text alternative and table twin from the same data array, so the two cannot diverge.
- Contrast tokens above are unit-testable: one test per token pair asserting the ratio in this document (computed by relative luminance).
- Per CLAUDE.md, each behavioural rule here (answer sentence caps by grade, key handling, reduced-motion, focus movement, text twin per chart) needs a failing test before its code.
- Open decisions for the product owner: grade words (names and number of pips), the Pulse spoke set, whether single-key shortcuts default to on.
