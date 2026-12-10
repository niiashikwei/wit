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
