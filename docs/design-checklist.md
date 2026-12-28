# Dashboard design checklist

Every new or changed dashboard view, dialog and drawer is checked against this list before it ships (UI-20). Each item is a yes/no question. A "no" is a bug to fix, not a judgement call.

## The checklist

### Hierarchy
- H1. The view's headline is one plain sentence that answers its question, and it comes first.
- H2. There is one primary action per screen at most, drawn as the solid button. Everything else is a plain or ghost button.
- H3. Key numbers come before charts, and charts come before tables. Details stay hidden until asked for (UI-9).
- H4. A dialog's title says what will happen ("Scan the public registries?"). The safe choice comes first and has focus.

### Density
- D1. A view shows 3–4 key numbers, no more (UI-9).
- D2. Secondary items sit under one disclosure ("More recommendations (n)", "Show details") instead of stacking up.
- D3. Nothing scrolls sideways at 360 px. Long paths and ids wrap.
- D4. Empty states say why the area is empty and what fills it. They never show a blank or a 0 that means "unknown".

### Copy
- C1. Numbers are honest. Unknown is "–" or "not known yet", unpriced is "unpriced" (never $0), and a price from a model family carries ≈.
- C2. A verdict names its basis: the interval, the confounders, a mixed result, and "too early" when there is too little data.
- C3. Anything that reaches the network, spends money or writes a file says so before it happens, and names the hosts, the cost or the file.
- C4. Plain words over jargon. Each metric has a registry definition behind its ⓘ.
- C5. A product is always named next to its colour swatch. Identity never rests on colour alone.

### Focus order and keyboard
- F1. The tab order follows the reading order: project, switch, product lens, branch, range, Compare…, refresh, then the view.
- F2. Every control can be reached and used with the keyboard and shows a visible focus ring.
- F3. Opening a dialog or drawer moves focus into it. Escape closes it and returns focus to the control that opened it.
- F4. Live updates never drop keyboard focus. A re-render puts focus back on the same control.
- F5. axe-core finds no serious or critical violation in light or dark (WCAG 2.2 AA). Motion respects reduced-motion.

## Walk (Wit 2.0)

Checked against the headless-Chrome screenshots from `WIT_UI_SHOTS=<dir> npm run test:ui`, in light and dark. Each row was a pass after the fixes listed.

| Surface | H | D | C | F | Fixes made during the walk |
|---|---|---|---|---|---|
| Scope bar (lens, Switch…, Compare…) | ✓ | ✓ | ✓ | ✓ | Lens chips carry a swatch and a name (C5). The tab order is asserted by a test (F1). |
| Overview (targets headline) | ✓ | ✓ | ✓ | ✓ | The 4th key number became "Targets met" so the view stays at 4 (D1). |
| Cost (budget, own spend, products) | ✓ | ✓ | ✓ | ✓ | Unpriced parts read "n unpriced", never $0 (C1). The meter has a text equivalent. |
| Setup (products, ranking, What changed) | ✓ | ✓ | ✓ | ✓ | "tokens not recorded" replaces a blank cost (C1). Each change links to a before/after comparison. |
| Discover (decision card, More, Scan) | ✓ | ✓ | ✓ | ✓ | One solid "Start a 14-day trial" (H2). Other recommendations moved under More (D2). Low evidence grades are muted. |
| Discover details (needs, trials, bench) | ✓ | ✓ | ✓ | ✓ | Trials show the period confounder (C2). Focus stays on Bench's button across live re-renders (F4: `renderSdlc` now restores focus). |
| Scan dialog | ✓ | ✓ | ✓ | ✓ | Hosts are listed one per line with spacing, and Cancel has focus (H4, C3). |
| Bench dialog | ✓ | ✓ | ✓ | ✓ | It names the run count, the estimate and the `--yes` it stands for (C3). |
| Compare drawer | ✓ | ✓ | ✓ | ✓ | The verdict sentence comes first, then intervals per metric and "What else might explain it" (C2). Escape returns focus to Compare… (F3). |
| Project switcher | ✓ | ✓ | ✓ | ✓ | Long paths wrap inside the dialog (D3). Projects are left-aligned link buttons. "Choose a folder…" no longer stretches full width. A bad pasted path keeps focus in the box (F3). |

## Walk (Wit 2.12)

Checked against Playwright screenshots of the large sim (`npm run bench:sim -- large`'s project: 1,308 files, 701 flagged) in Classic and Hybrid, light and dark: the Code tab's four Views, the legend, the Map at L0 to L3 and 2.5D. Each row was a pass after the fixes listed. Hybrid was removed in slice 7 (UX-29), after this walk: its notes below are kept as history, and the removed-design notice was walked in Classic, light and dark, at 1440 and 360 px.

| Surface | H | D | C | F | Fixes made during the walk |
|---|---|---|---|---|---|
| Code › Map | ✓ | ✓ | ✓ | ✓ | The Views links were the browser's link blue in Classic, Samsara and Matrix; they take the design's link colour now, checked in every design, light and dark (C4). Each module's family strip ("cycles 234 · complexity 701 · hotspot 17") sits in its header, cut to whole segments (H3). |
| Code › Dependencies, Matrix, Tests | ✓ | ✓ | ✓ | ✓ | No fix needed: the graph, the matrix with its table and Tests' key numbers read in both designs and schemes. On the large sim What to look at first is mostly "Nothing imports" rows (its 50-insight cap), so the picture sits below a long list; noted for 2.13 (D2). |
| Map legend | ✓ | ✓ | ✓ | ✓ | No fix needed: the tones, the families with their counts, "2 more kinds, none here" and the filled/hollow key read in both schemes (C5: each glyph has its name). |
| Map zoom levels | ✓ | ✓ | ✓ | ✓ | No fix needed at L0 to L3; the strip shows on L0 and L1 headers and the selection ring on L3 (F2). In Hybrid's narrower column the Map's labels and strips draw at about 8 px, small but legible. |
| Map 2.5D | ✓ | ✓ | ✓ | ✓ | The large sim's city lost its canvas (Chrome dropped the context while rastering the sides' brightness filters): the sides are shaded by a black overlay now, and a canvas the browser restores is drawn again (F4). The module's strip sits on its roof. |
| Map stage island | ✓ | ✓ | ✓ | ✓ | No fix needed: the level chip, zoom controls, Fit and the 2.5D and turn buttons stay inside the stage at every level, and the key hint wraps under it (D3). |
| Removed-design notice | ✓ | ✓ | ✓ | ✓ | No fix needed: one line above the headline, in the merge notice's panel style, naming the removed design and saying the page is Classic (C2), its Dismiss button reached by Tab with a visible ring, and focus moving to the page's title once dismissed (F3); it wraps at 360 px with no sideways scroll (D3). The design bar's three lens tiles keep their row at 360 px. |

## Walk (Wit 2.13)

Checked against Playwright screenshots of History on a small seed in Classic, Samsara and Matrix, light and dark, at 1440 px and at 360 px. The seed was mute.spec's: a release, then an AI product's commit that makes an import cycle. The views walked were the stage at the playhead, a brush of B by the keys, a step, play, a summary item opened and followed, Mute, and the narrow sheet. Each row was a pass after the fixes listed.

| Surface | H | D | C | F | Fixes made during the walk |
|---|---|---|---|---|---|
| History strip | ✓ | ✓ | ✓ | ✓ | No fix needed. The strip, the From and To pickers and the transport sit above the picture in every design. The summary's headline leads the panel (H1). The range label says "v1.0.0 → 58dab1f (2 commits)" with its readiness under it (C1). |
| History sheet | ✓ | ✓ | ✓ | ✓ | No fix needed. At 360 px the strip, the pickers and the map stack with no sideways scroll, and the panel is the sheet's "History details" peek under the map (D3). The 44 px controls and Esc and Back are asserted by `code-history-narrow.spec.ts` and `code-history-mute.spec.ts` (F3). |
| History brush | ✓ | ✓ | ✓ | ✓ | No fix needed. While the keys hold a draft, the To picker shows the new end and the panel keeps the range the link holds until the keys stop, then says the moved end once (C2; `code-history-keys.spec.ts`). |
| History play | ✓ | ✓ | ✓ | ✓ | No fix needed. Play becomes Pause in place, and the status line names the commit drawn ("317a206 'feat: b reads a' 29 May 2026, 1 of 2"). The Matrix design draws ⋯ in its monospace font, which reads as a dash but keeps its name "More" (C4). |
| History step | ✓ | ✓ | ✓ | ✓ | No fix needed. Home puts the playhead on A + 1, the changed file is outlined, and the stage's tree keeps keyboard focus (F4). |
| Following a summary item | ✓ | ✓ | ✓ | ✓ | No fix needed. Architecture → #1 → Show me opens src/api with b.ts selected, and the status line says "Module: src/api, 2 items, 2 flagged" (the level line added while fixing the slice 14 reviews). |
| Mute | ✓ | ✓ | ✓ | ✓ | Mute was drawn as the browser's own grey button, unlike Copy as Markdown, in every design and both schemes. It now takes the design's button style (`btn hm-mute`), red first in `history-timemap.test.ts` (H2, C4). Its pressed state, the status line and focus staying on it are asserted by `code-history-mute.spec.ts`. |

## Walk (Wit 2.15: the WebGL2 city)

Checked against Playwright screenshots of 3D (`#code?d3=0`) on the canvas seed at 400 files, under SwiftShader, so `data-renderer` was `webgl2` in every shot. Shots were taken in Classic and Samsara, light and dark, at 1440 px and 360 px. Matrix was not walked: on this seed its Code view did not finish loading within the 20 s wait while the machine was under load, so its row is left for the release walk. L4 has no row, because it moved to 2.17.

| Surface | H | D | C | F | Fixes made during the walk |
|---|---|---|---|---|---|
| WebGL2 city (Classic) | ✓ | ✓ | ✓ | ✓ | No fix needed. The city draws in the stage with the level chip, 3D and the turn buttons above it, and the key hint under it, in light and dark. At 360 px the city scales into the column and the hint wraps, with no sideways scroll (D3). Picking, turns and context loss are asserted by `code-3d.spec.ts` (F2, F4). |
| WebGL2 city (Samsara) | ✓ | ✓ | ✓ | ✓ | No fix made. In dark, the tiles of a seed with no flags are dark brown on near-black, and the file edges are faint. This matches Samsara's 2.5D canvas, which uses the same palette, so it is noted for the release walk on a flagged project rather than changed here (C4). |
| Forced colours and no WebGL2 | ✓ | ✓ | ✓ | ✓ | No fix needed. The 2.5D canvas draws instead (`data-renderer=canvas`), asserted by `code-3d.spec.ts`. |
