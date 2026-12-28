# Round 1: Wit 2.16 mockups

All 35 fixes are applied; 7 of them only in part or with a deviation, listed at the end. The build passes: 29 boards (up from 8). project/canvas.json lists all 29, with heights from heights.json. Every changed PNG in shots/ was checked, and the regressions found were fixed and rebuilt.

## How the generator is organised now
gen.mjs is split into modules:
- lib.mjs: tokens, themes, components, page and board.
- data.mjs: one source for every figure, plus a check() that throws if any total stops adding up.
- overview.mjs, practices.mjs, improvements.mjs, code.mjs: the boards.

gen.mjs writes boards.json. canvas.mjs and shoot.mjs read it, so a board can't go missing from the canvas or the screenshots. build.sh clears the old boards and shots first.

The figures data.mjs checks:
- hooks 3,219 runs, p95 31 s; agents 235 runs.
- Value a month ≈$395 = 179 + 131 + 81 + 4.
- 18 deploys.
- CI 462 min/wk = 14 min × 33 runs = 222 + 102 + 83 + 55.
- The conversions: $224, $238 and $8.

The board list:
- **Overview:** Main (Classic dark), Overview-light, Overview-hybrid, Overview-calm, Phone-overview.
- **Cost chip:** Cost-chip, Cost-chip-hybrid.
- **Practices:** Practices, Practices-tools, Practices-products and Practices-machine, each in Classic dark and Hybrid; plus Phone-tools at 360 px.
- **Improvements:** Improvements (Next), Improvements-trials, Improvements-guardrails and Improvements-catalogue, each in Classic dark and Hybrid; plus Phone-improvements at 360 px.
- **Code:** Code-delivery and Code-history, each in Classic dark and Hybrid.

## Fixes applied
1. **Delivery deploy rows.** Recent deploys now has Files, Change risk (low/medium/high plus score) and Changed lines covered columns. Each row has a "Map →" link to its diff (#code?pic=map&diff=…). The v3.14.0 row says "fixed by 9f2d1e0 in v3.14.1, restored in 3.5 h", and that commit links to History. The Timeline left Delivery (see 33).
2. **One source for runs and p95.** Practices, Tools and Overview take runs and p95 from one data.mjs field. They name the population: "hooks ran 3,219 times, p95 31 s; agents ran 235 times". The hint figure is labelled "Skill hints" (9 of 16). Practice cards list only "Its own tools". A single line above the cards says practice-rules carries all 5 rule-based practices (1,284 runs, p95 22 ms, 0 blocks).
3. **Next list columns.** There is one Sure column, holding the percentage the ranking uses (C shows as 40%), with the grade as small text ("A · measured here", "C · widely used"). Effort and switching cost are merged into "Effort · undo". Trust 78/100 is gone. The source names (Backlog/Actions/Discover) are replaced by "evidence: <Tab › View>" links, worded the same as on Overview.
4. **Cross-tab briefing.** New unpriced items:
   - Code › Map hotspot: billing/webhooks.ts, change risk 0.82, band bad.
   - Code › Delivery: change failure rate 11%, 2 of 18 deploys needed a fix, band warn.
   - Cost rising: ≈$412.80, up ≈$63 (18%), band warn.

   They rank at the end of tier 2 by band. Each "Every tab, in a line" row that is warn or bad either links to its items ("In the briefing: #n") or says "not ranked: <reason>". The All of it filter shows a count per tab (Overview 1, Code 3, Cost 1, Improvements 7, …).
5. **Critical impact lines.** Critical cards show an impact line instead of "Critical ranks before any value · Observed":
   - "14 min · session stopped · since 22:00 · fix/billing-retries"
   - "2 h · no deploy possible · since c4e91a2 · 3 commits waiting"
6. **Missing boards added.** Code › History (deploy, failed-CI and lead-time markers; the "not per commit: shown for A..B" row). Practices › Products and Machine. Improvements › Trials, Guardrails and Catalogue. Every board now has a Classic dark and a Hybrid (light, paper) version, and Overview also has Classic light. See the deviation below.
7. **Chip lower bound.** The chip reads "30d ≈2.3M (≥$7.85) · since Sep 2026 ≈5.8M (≥$18.44)". Its title tooltip explains ≥ and points to the popover's machine-wide note (id wo-machine).
8. **Seeds agree on the waiting session.** The Timeline's events end by 22:00. A hatched band reads "waiting on you since 22:00". This matches critical #1, which has waited 14 min since 22:00.
9. **CI seed reconciled.** The panel reads "Critical-path min/wk, all branches: 14 min median × 33 runs a week = 462 min" (e2e 222, build 102, unit 83, lint 55). The e2e caching saving comes from the same 33 runs: about 1 min each, 33 min/wk → $238 → ≈$131 at 55%.
10. **Wait estimate and Practices dollars.** The coverage-gate fix now reads "p50 35.5 s, 30.5 s over a 5 s budget × 61 runs/week = 31 min/week" (was 45 min from the p95). Practices dollars carry ≈ and "at $100/h (default)":
    - TDD ≈$112 and coverage ≈$35 each have a "How worked out" tip (TDD: 67 min ÷ 60 × $100/h).
    - Gain so far ≈$211 = ≈$147 at $100/h + $64.30 router tokens.
11. **Next list structure.** The list is an `<ol>` of `<li>`. Each item has an h3, an "evidence:" link and a `<dl>` (Expected a month / Worth if it works / Sure / Effort · undo). The dt labels are visually hidden, and the visible header row is aria-hidden. The layout uses subgrid. The disclosure button has aria-expanded, aria-controls="nx-card-<id>" and the name "Details: <title>". The opened decision card sits inside its li.
12. **Phones and scrollers.** Phone-improvements (360 px) shows each row as a card: kind and title, then "≈$179 a month · 80% sure · an hour", then a Details disclosure. Phone-tools (360 px) shows each tool as a card with its switch top-right and Runs/p95/Blocks in a `<dl>`. Every horizontal scroller (Tools tables, deploys, Timeline, the History strip, the Next list and others) has tabindex=0, role=region and an aria-label.
13. **Status shapes.** statusDot draws shapes as well as colours: good is a check in a circle, warn a diamond, bad a triangle, no band a dashed ring, unknown a ring. Each has role=img and keeps its aria-label. This is used on every Overview board and wherever a band appears.
14. **Card order and names.** briefCard's DOM order is h3 (id bt-<id>), why, value, chips, actions; grid-template-areas places them on screen. The Open link and the Why button have aria-describedby set to the card's h3.
15. **Deploys chart.** "Needed a fix" segments are hatched and print "1 fix" beside them. Each week is a `<g role=img>` with its own label (e.g. "1 Dec: 5 deploys, 1 needed a fix").
16. **Off switches.** Each item in the "Off, switch on:" row is a single role=switch button that includes the practice name, min-height 36 px. Off tracks have a 1.5 px border in the muted ink (≥3:1 against the surface in both themes); the same applies to the sw() switch.
17. **Heading levels.** Practices groups (Cost, Testing, Design, Requirements, Process) are h2. Delivery's Deploys, Lead time, CI, CI bottlenecks, Recent deploys, Review, Local pipeline and Waiting are h2. Tools has h2 for Wit, This project and Home folder, and for Rules, MCP & built-in, Work vs orchestration, Usage and Timeline.
18. **Phone chip and Why button.** "Why here" has no aria-label, so its name is its visible text. The compact chip gets its name from a visually hidden "Wit's own cost:" prefix rather than an aria-label (deviation below).
19. **Try and Drop unpriced.**
    - Try the TypeScript language server: "Value unknown until trialled", C, 40%.
    - Drop changelog-writer: "Not priced: Discover doesn't price a removal", A, 90%.

    Both rank at the end of tier 2 by grade and are left out of every sum, on Overview, the Hybrid prose and ring (dashed unpriced segments), Next, phones and Catalogue.
20. **Weekly actions to monthly.** The Explore→Haiku action reads "$16–$28/week × 4.33 = $69–$121", expected ≈$81 at 85%. The basis is named in Why. The plan adds the unit test (§4).
21. **Tier-1 rule 2 from CI.** Critical #2 is "CI fails on main: 3 tests in the integration stage". The first failing run after the last green one (b71f09d) is at c4e91a2, with 3 commits waiting. It is shown on Overview, the Delivery alert and History's markers. The plan specs it from ci_runs, with the "tests failing locally (branch unknown)" fallback.
22. **Improvements as points.** Fix rows have a single "worth $224 if it works" with no range. Session-start shows "50% sure (unknown)" / "unknown: 0.5" and its basis says so.
23. **How the briefing reads its inputs.** Specified in plan §4: it reads through resultCache with the tabs' keys, sits in WARM_INPUTS after them, follows the page's range (Discover's days to match), and the MCP path gets a cold budget in bench:sim. The mockup's footnote names the range.
24. **Delivery metrics and lead-time buckets.**
    - Added: cost per deploy (≈$22.93 of tokens each), a time-to-restore row (5.0 h median: 6.5 h, 3.5 h), and Review (72% / 9% / 68%), Local pipeline (214 runs, 18% failed, 3.1 h lost) and Waiting (4.7 h; hooks 2.7 h at 7.6 s a prompt; on you 2.0 h) panels.
    - The lead-time histogram uses dora's five buckets (<1 h, <1 day, <1 week, <1 month, longer).
    - compare.*'s home is named: Improvements › Trials, which has a "Compare anything" panel; plan §6 says so too.
25. **Untagged spend rule.** Chosen: every window shows untagged spend apart. The popover's window table has a "Machine-wide, apart" column (none / none / $2.10 for 22 Nov–18 Dec / $6.80 for 9 Sep–18 Dec), and the note says which windows. The plan rewrites the 30d test to match and caches since-start as a closed-days total in meta plus a live tail, with a bench gate.
26. **Removal candidates.** "Candidate to remove" appears only on changelog-writer, which has Discover's remove: recommendation, and links to "Drop: not priced · Next". notify.sh says "no practice". The picker is dropped; the practice served is found by name and says "matched by name".
27. **Old links.** Plan §6 adds resources → {practices, pic: machine} and process/live → {practices, pic: tools}, plus a test that no LEGACY_TABS target is a removed view. The Machine View's note says "old #resources links land here".
28. **Ranges labelled.** Any range is labelled unweighted, with the expected value beside it: "worth $69–$121 if it works · 85% sure" under ≈$81 expected. This holds on Overview cards, the Hybrid prose and Next's "Worth if it works" column. A raw range never sits bare under an expected figure.
29. **Improvements value tile.** It shows ≈$395, "4 priced changes, expected", the same as Overview's Value a month and the Improvements headline. discover.value ($44/mo, "its top priced: Keep TDD (A)") moved to Catalogue's key numbers.
30. **Merge notice.** Each destination is a link (Practices › Tools, Improvements › Next, Code › Delivery), and the notice names where the Timeline (Practices › Tools) and Right now (Overview) went. It appears on Classic, Hybrid and the phone (compact). Legacy variants are on Practices › Tools ("You opened Setup; it's Practices › Tools now…") and Code › Delivery ("You opened Flow; it's Code › Delivery now…").
31. **Former Setup sections.** The Tools filter has All 23 · Hooks 5 · Skills 2 · Agents 6 · Rules 3 · MCP & built-in 7, plus status Any · Active · Missed 1 · Idle 1, with an active/missed/idle status in every row. Tools adds "Rules that blocked or warned" and "MCP and built-in" tables, Work vs orchestration (29.3/7.4/3.7/0.8 of 41.2M) and Usage, speed and effect (leader-line labels). Products, Machine, Trials, Guardrails and Catalogue now have boards. The plan's §1 places them.
32. **Right now and Health.** A Right now row sits under the key numbers ("1 waiting · 3 running · 5 finished, 1 failed") and opens to Waiting / Sessions working / Finished lately; it is open on Overview-light. Card 1's evidence points at it. Health 72 reads "Worst stage: Delivery, needs a look" and links to #code?pic=delivery.
33. **Timeline moved.** It is in Practices › Tools, under the tool tables, and no longer on Delivery. Plan §1 and §3 are updated, and the merge notice says where it went.
34. **Tier labels and the Critical tile.** The Tier 2 chip is gone; "Critical" is the only tier label. The Critical tile's subtitle reads "1 waiting · 1 failing on main".
35. **Keep rows.** "Keep the TDD practice on" is out of the change count (7 changes) and out of valueUsdMonth. It shows as "already earning ≈$40 a month" under the actionable rows on Next and Phone-improvements, and apart in Overview's All of it.

## Not applied, or applied with a deviation
- **6 (in part).** The Hybrid versions of the non-Overview boards reuse the Classic components on Hybrid's paper theme with its margin index. They are not prose-first rewrites like Overview-hybrid. "Light and dark" is covered as Classic dark plus Hybrid light (and Overview in Classic light too), not every board in both themes of both designs: that would mean 58 boards.
- **18 (deviation).** The compact chip gets its accessible name from a visually hidden "Wit's own cost:" prefix instead of the suggested aria-label. An aria-label that doesn't start with the visible text would itself break label-in-name (2.5.3), the issue this fix addresses.
- **4 (in part).** The cross-tab items are unpriced: no input gives dollars for CFR, Cost rising or a hotspot, so none was invented. notify.sh is not a briefing item. It isn't a Discover removal (it runs 301 times), so per fix 26 it is "no practice", not a candidate.
- **5 (in part).** The critical cards have no $ estimate, because no input gives one. The fix asked for one only in that case.
- **13.** Hybrid already used glyphs. The new shapes come from the shared statusDot, so Hybrid's index and tables get them too.
- **26.** The picker option taken was "drop it", so no storage or write tool is specified.
- **31.** Work vs orchestration and Usage are placed in Practices › Tools, not Cost.

## Other changes made along the way
- The data was rebalanced so that every total adds up exactly:
  - coverage gate 31 min/week → $224 → ≈$179;
  - session-start 1.1 min/week → $8 → ≈$4;
  - value a month ≈$395 (was ≈$568);
  - minutes saved a week 65 = 31 + 33 + 1.1.
- Regressions fixed after review:
  - Overview-light's Right now tables stretched; now aligned to the top.
  - The phone's "Right now" label wrapped; now nowrap.
  - The Hybrid cost popover covered the margin chip; moved left.
  - The open TDD tip overlapped its tool chip; now inline and after the details button.
  - The practice-rules line wrapped its tag.
  - Tools scatter labels overlapped; now in columns with leader lines.
  - The Tools table's practice column was cramped in Hybrid; column widths tightened, numbers nowrap.
  - The CPU sparkline's 50% label sat on the line; moved above.
  - The Catalogue "Round cost" was wedged in one column; it now spans both arms.
  - The lead-time chart's labels hit the top; axis raised to 12.
  - On the History strip, the v3.14.0 and v3.14.1 flags overlapped (v3.14.0 now flies left), and the "CI failed" labels moved below the axis, clear of the flags.
- canvas.mjs lays the boards out in 7 rows (overview, states, practices, practices2, improvements, improvements2, code). It throws if a board has no height or row.

## Plan-section edits (only "# 2.16: Seven tabs", lines 1371 to the end)
The rest of the file is unchanged: checked byte for byte against a copy taken first.
- **§1 Practices**
  - Cards: h2 group headings; "Its own tools" only, with the shared practice-rules carrier in one line above; ≈ and "How worked out" on rate-based dollars.
  - Tools: filters by kind (with Rules and MCP & built-in) and by status (Active/Missed/Idle); three scope tables; Rules and MCP tables.
  - Practice served: found by name, with no picker; "candidate to remove" only with Discover remove:<id>, else "no practice".
  - Work vs orchestration, Usage, speed and effect, and the Timeline (moved from Setup) sit under the Tools tables; a 360 px card layout for phones.
  - Machine adds command times and receives #resources links.
  - "Skill hints" label; the headline names its populations; Removed now says the Timeline goes to Practices › Tools.
- **§2 Improvements**
  - Next: an `<ol>`/`<dl>` row structure with one Sure column ("50% (unknown)" when missing), Effort · undo and "evidence:" links; unpriced rows labelled and placed after the priced ones; 360 px cards.
  - Keep: shown apart as "Already earning", never counted.
  - Trials hosts compare.*.
  - Key numbers use briefing.valueUsdMonth; discover.value moves to Catalogue's key numbers.
  - New headline wording.
- **§3 Delivery**
  - No Timeline.
  - Adds cost per deploy, deploys per week with fixes hatched, time to restore, dora's five lead-time buckets, a CI-on-main alert, CI bottlenecks reconciling to median × runs, deploy rows (files, change risk, changed-line coverage, Map diff link, hotfix commit → History), and the Review, Local pipeline and Waiting panels.
  - History: marker toggles and a legend; the A..B row adds failed CI on main and links to Delivery; a commits-with-a-marker table.
- **§4 Briefing**
  - Tier-1 rule 2 from ci_runs (main, first failing sha after the last success, failed stage; the "tests failing locally (branch unknown)" fallback).
  - Critical items carry an impact line, never summed.
  - Conversions: usd/week × 4.33 with a basis and a unit test; an improvement's value is a point; ranges labelled unweighted beside expected; a missing confidence is 0.5 "(unknown)".
  - Unpriced items (Discover try/remove, points, banded findings) at the end of tier 2 by band, then confidence or grade, labelled and left out of sums.
  - Cross-tab items: Delivery CFR, Cost rising, Code hotspot. Keep excluded from counts and valueUsdMonth.
  - Cards: Critical as the only tier chip; value with "worth $x if it works · n% sure"; DOM order and aria-describedby.
  - All of it: per-tab counts, Keep apart. The tab index uses shape marks and "In the briefing: #n" / "not ranked: reason".
  - Right now row (renderStatus). Critical tile subtitle; Health subtitle and link to its worst stage.
  - resultCache, WARM_INPUTS, range and the MCP cold budget. Honest-state links point to Practices › Tools.
- **§5 Cost since start**
  - The chip shows ≥ on 30d and since start, with a tooltip; the phone chip has a hidden "Wit's own cost:" prefix.
  - The popover has a window table (with a machine-wide-apart column) and a By part table.
  - Untagged spend is apart in every window (30d test rewritten); since-start is cached as a closed-days total plus a live tail, with a bench gate. The test list is updated to match.
- **§6 Links**
  - LEGACY_TABS gains resources → machine and process/live → tools, with a test that no target is a removed view.
  - The merge notice has links, names where the Timeline and Right now went, and shows on every design and the phone, with legacy-link variants.
  - compare.* homed in Improvements › Trials.
- **§7 Mockups:** the board list and which design and theme each has.
- **§8 Build:** sim seeds add failed CI on main and the cross-tab items, a Timeline that ends at the waiting point, and a reconciled CI seed; bench:sim adds the MCP cold budget and the since-start chip budget.

The repo's CLAUDE.md rules (npm run verify, TDD, reviewers) cover production code in token-optimizer, so they were not run for this scratchpad mockup work.
