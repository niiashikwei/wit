# Round 5: fixes to the Wit 2.16 mockups

All 34 confirmed fixes are in, either in the mockups or in the plan section (or both). Some go a little differently from the fix as written, so that totals still add up; each is explained in "Fixes applied differently from their wording" below.

**Build.** `./build.sh` runs cleanly. `project/canvas.json` lists all 35 boards, and every height in it matches `heights.json` and each board's `$preview`.

**Screenshots.** I looked at the changed boards:
- Main
- the Cost-chip boards (desktop, Hybrid and phone)
- Practices and Phone-tools
- Code-delivery, Code-history-hybrid and Phone-delivery
- Improvements, Improvements-guardrails and Improvements-trials
- Phone-overview and Phone-improvements
- Overview in the Bleach, Matrix, Samsara, Stormlight and Hybrid designs
- Practices-machine-hybrid

**Regressions fixed after the first build.**
- **Cost-chip boards:** the popover is shorter now, which left a big gap under it. COST_GAP went from 470/700 to 400/640.
- **Samsara wheel:** the rank numbers on the red beads read as low contrast in the new check, and the next-turn wheel's text was 10.2 px on screen. The bead numbers are now 12.5 units and say which colour they sit on (`data-on`), and the wheel is drawn at 180 px instead of 170.
- **Overview-hybrid:** the drop-cap numerals were flagged at 3.5:1. They are large text, so the check now applies the 3:1 large-text rule there.
- **Phone keep footnotes:** the wording on Phone-improvements and Phone-overview now matches the desktop: "counted in the value a month".

## Fixes applied (and what changed)

1. **Guardrails, Classic and Hybrid.**
   - A red line is pinned above the tiles: "CI on main fails since c4e91a2 (Code › Delivery →): critical #2 in Overview's briefing; 3 tests fail locally at c4e91a2, which no guardrail checks."
   - The headline reads "Coverage and test count hold at f90c6d1; CI on main is failing, which guardrails don't check."
   - Plan §2: added.
2. **Also flagged tile (Main, Calm, Phone-overview).**
   - The tile is now "Also flagged · 3 · Code 2 · Cost 1 · of 6 not priced".
   - Calm reads "1 below, 2 in the cards · of 6 not priced".
   - "Not priced" is worked out as 11 items − 2 critical − 3 priced = 6.
   - Plan §4: key numbers and honest states.
3. **Value subtitle.**
   - It now reads "$397 of your time ($267 if you wait on CI + $130 of hook waits; odds unknown) + $68 of tokens (72% sure)".
   - It is built from the e2e and coverage-gate expected values. The generator throws if they don't add up to 397.
   - Plan §2 and §4: all three places that quote it.
4. **Practices headline and tile.**
   - Headline: "6 practices on, net ≈−$113 of your time in 30 days: coverage-gate.sh's 2.6 h of waiting outweighs what they save (make it faster: ≈$130/month, #4); also Explore runs on Opus and practice-requirements missed 3 tasks."
   - Tile: "≈−$113 · gained ≈$147 (task time × $100/h), spent ≈$260 waiting on coverage-gate.sh; router's $64.30 of tokens apart". The router's tokens use the same 30 days.
   - Why −$113 and not −$123: see "applied differently" below.
5. **Overview-hybrid order.**
   - The order is now Assessment line, then "Ask the briefing", then "What needs you, most pressing first".
   - Plan §4: the Hybrid first-load text and the per-design table.
6. **Samsara and Stormlight.**
   - The wheel column (Samsara) and the scene figure (Stormlight) are `position: sticky; top: 16px; align-self: start`.
   - Plan §4: the table, plus a sentence covering every design.
7. **Strip callout (Code-history, Code-history-hybrid, Phone-delivery).**
   - The "3 commits waiting · HEAD f90c6d1" box now sits above the flag labels. Its right edge is at HEAD, and a leader line runs down to HEAD, so it no longer covers v3.14.4's pole.
   - The strip has more room at the top (top 56, base 146).
   - Generator check: `checkLabels()` throws if any label box crosses another deploy's pole. The boxes checked are the flag labels, the callout, the leader, the "CI failed" labels and the "≥1 d" labels. It passes on every board.
   - Plan §3: added, with a unit test.
8. **Value block on every design (Samsara, Matrix, Bleach, Stormlight).**
   - Every priced card now shows "worth $x if it works · n% sure (or odds unknown, counted as 50%) · effort · undo".
   - Critical cards show their impact line instead ("since 22:00 · fix/billing-retries", "3 commits waiting since c4e91a2").
   - Plan §4: required for every design.
9. **Keep footnote.**
   - It now reads "Neither is a change, so neither is counted in the value a month" on every design, the phone and Improvements.
   - Plan §2 and §4: §4 also says the value a month adds both bases (your time and tokens), split in the tile's subtitle.
10. **Next numbering.**
    - Next's rows and phone cards carry their briefing rank: 3, 4, 5, 9, 10, 11.
    - A note under the critical line reads "Rows carry their rank in Overview's briefing. #6–#8 are flagged, not changes (Overview)", with a link to `#overview?focus=also-flagged`.
    - Applies to Improvements, Improvements-hybrid and Phone-improvements.
    - Plan §2: added.
11. **coverage-gate target.**
    - The basis, Details (a third drill bullet), the Next row and the Practices card link now add "if its p50 falls to 0.5 s, half its 1 s budget (the rule's target)".
    - Plan §2: added.
12. **Next tile.**
    - "Minutes a week to win back · 110 min · 74 CI (if you wait on each run) + 36 waiting on coverage-gate.sh · ≈55 expected".
    - Plan §2: improvements.minutesPerWeek.
13. **Delivery headline.**
    - "…so a release now would likely ship a failing build (inferred); …", on the desktop, Hybrid and the phone.
    - Plan §3: added.
14. **Phone chip.**
    - The second line reads "since 9 Sep ≈$21.23+". That figure comes from fix 31; it was $18.44 before.
    - Plan §5: added.
15. **Matrix L1.**
    - Each terminal line is now built from parts, `{ids, text, notRanked: [{text, href}]}`, and its #n links come from item ids through `numLink`.
    - The regex over HTML is gone. That regex had matched `#5cff94` inside a style attribute.
    - New `check.mjs` fails a board whose visible text contains "font:" or a #rrggbb colour. It passes on all 35 boards.
    - Plan §6: added.
16. **View nav below 640 px.**
    - New `viewScroller()`: an overflow-x:auto nav with `scroll-padding-inline: 32px`, a mask-image edge fade on the side with more Views, and 44 px links.
    - Used on Phone-tools, Phone-improvements and Phone-delivery.
    - On Phone-delivery the row is reversed, so it opens with Delivery in view and Map, Dependencies and the rest a scroll left. The screenshot shows Delivery selected at the right end.
    - Plan §6: added next to the tab-bar rule, with a 360 px e2e.
17. **Overview-bleach.**
    - The open card #3 spans the full row and holds its Details panel, so the panel follows its card in the DOM. Cards #4 and #5 take half a row each.
    - The detached drill `<div>` after the `<ol>` is gone.
    - Plan §4: the table, plus "panel inside or straight after its card" for every design.
18. **Items set in ~/.claude.**
    - Rows show a status, not a switch: a check mark and "On", with the name's sub-line "set in ~/.claude; change it there" on the desktop.
    - Phone cards show "✓ On · set in ~/.claude; change it there" under the name (visible on notify.sh in Phone-tools).
    - Plan §1: added.
19. **SVG chart text.**
    - Every chart is now drawn at its container's pixel width (Classic 528/1100, Hybrid 454/960), so 1 unit is 1 px:
      - Practices' scatter, timeline and machine spark;
      - Delivery's deploys and lead-time charts;
      - the strip.
    - On the phone the strip has a fixed 1100 px width inside its scroller.
    - `check.mjs` checks SVG text: its size on screen must be at least 11 px (font size × the screen CTM), and its fill must have at least 4.5:1 contrast against the svg's background, or against the shape named in `data-on`.
    - Plan §3 (phone strip) and §6 (chart text).
20. **Phone targets.**
    - `swPhone()` gives every phone switch a 52×44 button around its 46×26 track.
    - The "Only candidates to remove" label is 100% wide with min-height 44.
    - Phone-overview's index tab-name links are flex with min-height 44.
    - Plan §6 phone-targets line, and §1's checkbox.
21. **Desktop Classic h1.**
    - It now reads "Code › Delivery", with the View in a muted, 400-weight span.
    - Each board's `<title>` (its document.title) is the View first, e.g. "Delivery · Code · Wit".
    - Plan §6: added.
22. **Trials.**
    - The trial is reseeded to 3 sessions since. The tile reads "Sessions since · 3 of 5 · needed on each side before a verdict (MIN_SESSIONS)".
    - Every row reads "not yet clear", with wide intervals.
    - The verdict reads "none yet: 2 more sessions since, then Wit compares".
    - Plan §2: `trialView` returns `comparePeriods` rows while a trial runs, and `endTrial` saves the verdict's headline and figures in trials.json, with tests.
23. **Practices gain.**
    - The How worked out text is replaced: "Task time saved with it on: 54–80 min … midpoint 67 min × your rate, $100/h, the default = ≈$112. Task time saved × your rate assumes you wait on the task. Its tokens are apart: $9.80 saved." 100% coverage is likewise 14–28 min → ≈$35, with tokens $3.10.
    - `data.mjs` checks that midpoint × rate equals each usd figure.
    - Plan §1: `measure()` and `practicesReport` take from/to, with a test; the midpoint × rate basis; gain.usd shown apart as tokens.
24. **Hook waiting by hook.**
    - Research first's card reads "no waiting (SessionStart hooks aren't counted as waits)".
    - TOOL_WAIT puts coverage 2.6 h and research 0.
    - The gain tile reads gained ≈$147, spent ≈$260.
    - Delivery's Waiting panel names `wit_quality` and the longest-hook rule.
    - Plan §1: `process.hookWait.byHook` in quality.ts, with a test.
    - Plan §3: `wit_quality` added to Delivery's inputs.
25. **CI bottlenecks.**
    - The panel reads "Critical-path min/wk over 30 days, all branches: 495 min (33 runs a week, 15 min average). Queue is the wait for a runner."
    - Queue is its own 33 min bar.
    - The panel says "e2e averages 198 of 495".
    - Plan §3 and §8 now use the mean.
    - Why 495 and 15 rather than 462 and 14: see "applied differently" below.
26. **Lines covered.**
    - The figures are now ≈100%, ≈92% and ≈74%, under the header "Lines covered ≈".
    - The note reads "estimated from each touched file's line rate in today's report (≈)", on the desktop and the phone.
    - Plan §3: added.
27. **Local pipeline.**
    - The panel is now a Step / Runs / Failed / Stopped table, with the steps by name:
      - npm test 52/7/1
      - npm run lint 41/4/0
      - npm run build 18/2/0
      - npm run sim 14/1/1
      - npm run test:e2e 12/2/2
      - ship.sh merge 9/1/0
    - An All row reads 146 / 17 (12%) / 4, with "0.9 h lost to failed runs (their own time)" under it.
    - `data.mjs` checks the totals.
    - Plan §3: described as `localPipeline` returns it. No `stepKind()` was needed.
28. **Since-you-looked line.**
    - The SEEN data now stores `{id: [tier, expectedUsdMonth, title ≤ 80 chars]}` under the key `wit-brief-seen:acme-api:30d`.
    - Every board renders "resolved: “Make session-start.sh faster”", with no reason given.
    - Plan §4: the schema, and the rendering without a reason.
29. **§3 lead times.**
    - The `gh` path fills deploy_commits and stores each deploy's median lead time.
    - The strip's bands are drawn from each deploy's median lead time (1.9 d, 2.9 h, 9 h, 2.4 d, 6.1 h). The caption reads "each deploy's median commit lead time, drawn back from the deploy".
    - Plan §3: both added.
30. **§1 coverage().**
    - Plan only: `coverage()` returns up to 10 missed gate events `{session, ts}` per tool, with a test, and "See the 3 missed tasks" lists those sessions.
31. **Exact counting decided (§5).**
    - The popover lead reads "Since 9 Sep (acme-api's first session): ≈$21.23", then "$15.87 counted from Claude Code's usage + ≈$5.36 estimated · ≈21M tokens · up to ≈$28.03 if all $6.80 …".
    - The chip reads "since start (9 Sep) ≈$21.23+".
    - "At least", "Why at least?" and the Not-decided block are gone.
    - The board's comparison figure is now "How reads are counted", with three cases: alone in its turn, a shared turn, after compaction.
    - The upgrade state reads "since 24 Nov ≈$8.63+".
    - Plan §5: the "floor" and "open choice" paragraphs are replaced by the decided rule, with tests for a lone result, parallel results and a compaction.
32. **Plan choices.**
    - §5: a KEPT `project_days(project, day, part, tokens, usd, est)` table, plus first_seen.
    - §4: `wit_overview` points to `wit_briefing` and drops its own improvements order.
    - §5: on the phone, By part is a window radio group (already drawn on Cost-chip-phone).
    - §8: COST-n becomes BUD-13 onward, assigned in slice 0.
33. **§4 answer shape (plan only).**
    - The shape adds `flagged: [id]`, `tabs: [{tab, page, band, line, ids, notRanked: [{text, href}]}]`, `keep: {id, title, valueUsdMonth, grade}` and `more: {count}`.
    - The snapshot key is now `wit-brief-seen:<project>:<range>`.
    - A unit test checks that the strip and the index come only from the answer.
34. **Cost popover.**
    - The separate window table is folded into By part as two rows under Total: "Counts from" and "Machine-wide, apart" (with "to ≈$y if all of it was acme-api's").
    - The separate Since start row is gone. Total's since-start cell says "the figure above", so the lead line is the one place the since-start figure is stated.
    - On the phone, the sheet uses the same rows as a `dl`.
    - Plan §5: rewritten.

## Fixes applied differently from their wording, and why

- **Fix 4 (net ≈−$123).** Fix 24 makes "spent" $260, not $270, so gained ≈$147 − spent ≈$260 = **≈−$113**. The headline and tile use the computed −$113 so they agree with the tile's parts. Plan §1 says the same.
- **Fix 25 (462 min, 14 min average).** The old four stages already add up to 462. Adding queue as its own bar while keeping 462 would mean changing stage figures quoted elsewhere (e2e's 198, the 110/92/62). So queue (33 min) is added on top: **495 min = 33 runs × 15 min mean**, and `data.mjs` checks it.
  - The "Median critical path 14 min" tile stays a median.
  - The bars and §8's seed now use the mean, as the fix asks.
- **Fix 31: all windows recounted.** Counting reads from usage deltas changes every window, not only since start. The whole cost model was recounted with the same rule, and it adds up:
  - 1 h ≈$0.05 = 0.04 + 0.01;
  - 1 d ≈$0.70 = 0.61 + 0.08 + 0.01;
  - 30 d ≈$8.89 = 7.35 + 0.29 + 0.44 + 0.18 + 0.63;
  - since start ≈$21.23 = 19.69 + 0.29 + 0.44 + 0.18 + 0.63;
  - $15.87 counted = 14.62 + 1.25 (the judges and benchmarks), and ≈$5.36 estimated = 5.07 + 0.29.
  - The chip, its screen-reader sentence, the popover, the Hybrid margin and the Plan §5 chip line all use these figures.
- **Fix 14 / fix 31 (chip "+").** The chip keeps its trailing "+" ("since 9 Sep ≈$21.23+"). The "+" no longer means "reads are a floor". It now means untagged machine-wide spend is kept apart, which is still true. "Why “+”?" says so.
- **Fix 21 (document.title).** The mockups are static boards, so the title is set in each board's `<title>`, as "Delivery · Code · Wit". There is no script setting document.title.
- **Fix 27.** It offered two options; I took "top steps by name, as localPipeline returns them", so `stepKind()` is not added to §3.

## Fixes not applied

None. Fixes 30, 32 and 33, and the spec parts of 22, 23, 24 and 29, change only behaviour behind the pages, so they went into the plan section and not into the mockups:
- 30: `coverage()`'s missed events;
- 32: KEPT table, `wit_overview`, BUD ids;
- 33: the answer shape and its test;
- 22: `trialView` and `endTrial`;
- 23: from/to in `measure()`;
- 24: `byHook` in quality.ts;
- 29: the `gh` path.

## Mockup files changed (m216/)

- **data.mjs:**
  - covgate target;
  - SEEN schema and title;
  - STAGES_30D queue and CI_WEEK;
  - PIPELINE steps;
  - TOOL_WAIT;
  - GAIN, GAINED, SPENT;
  - recounted cost checks.
- **lib.mjs:**
  - recounted WO and CHIP_SR;
  - `swPhone`, `homeStatus`, `viewScroller`, `chartW`;
  - the Classic h1 and `S.docTitle`.
- **overview.mjs:**
  - VALUE_SUB and NOT_PRICED;
  - Also flagged tile;
  - Calm text;
  - since line;
  - phone index targets;
  - Hybrid Ask order;
  - popover and chip rewrite;
  - COST_GAP.
- **improvements.mjs:**
  - tiles;
  - trials reseed;
  - guardrails pinned line and headline;
  - rank numbering and flagged note;
  - phone view scroller;
  - keep footnote.
- **practices.mjs:**
  - headline and gain tile;
  - How worked out;
  - Research first's waiting;
  - home status;
  - phone switches, checkbox and scroller;
  - chart widths.
- **code.mjs:**
  - new strip: callout, median bands, pole check, fixed px width;
  - chart widths;
  - headline;
  - CI bars with queue;
  - lines covered ≈;
  - Local pipeline table;
  - Waiting source;
  - phone scroller.
- **designs.mjs:**
  - `valueMore()` value block on every design;
  - keep footnote;
  - sticky picture columns;
  - Matrix L1 from parts;
  - Bleach open card with Details inside;
  - SVG bead text size and `data-on`.
- **check.mjs (new).** It checks:
  - text contrast (4.5:1, or 3:1 for large text);
  - SVG text size (at least 11 px on screen) and fill contrast;
  - no "font:" or #rrggbb in visible text;
  - canvas.json lists every board, with heights matching heights.json and `$preview`;
  - every board keeps the .dc.html shape.
- **build.sh:** runs `node check.mjs "$PWD"` after the previews.

## Plan-section edits (lines after 1370 only)

The edits were made with `r5_plan.py`: 53 replacements, each asserted to match exactly once. Afterwards, lines 1–1370 were diffed against `plan_before_r5.md` and are unchanged. The file grew from 1623 to 1636 lines.

- **§1:**
  - "How worked out" text and the gain spec: from/to, midpoint × rate basis, tokens apart (fix 23).
  - `process.hookWait.byHook` with a test, and Research first's "no waiting" (fix 24).
  - `coverage()`'s missed events (fix 30).
  - Home-folder status, not a control (fix 18).
  - Checkbox label is the 44 px target (fix 20).
  - Gain tile ≈−$113 with its parts (fixes 4, 24).
  - New headline (fix 4).
- **§2:**
  - coverage-gate's target in basis and Details (fix 11).
  - Keep footnote (fix 9).
  - `trialView` and `endTrial`, with tests (fix 22), and the Sessions since tile (fix 22).
  - "Minutes a week to win back" tile (fix 12).
  - Value subtitle (fix 3).
  - Next rows by briefing rank, with the #6–#8 note (fix 10).
  - Guardrails pinned CI line and headline (fix 1).
- **§3:**
  - The gh path fills deploy_commits with the median (fix 29), and the strip bands use the median (fix 29).
  - Headline "likely … (inferred)" (fix 13).
  - CI bottlenecks: 495 min, mean, queue bar, "198 of 495" (fix 25).
  - Lines covered ≈ with its note (fix 26).
  - Local pipeline by step name (fix 27).
  - Waiting from `wit_quality` by hook (fix 24).
  - Callout above the flags, with the label-versus-pole test (fix 7).
  - Phone strip at a fixed pixel width (fix 19).
- **§4:**
  - Keep: neither counted; the value a month adds both bases (fix 9).
  - Answer shape: flagged, tabs, keep, more, with the strip/index test (fix 33).
  - `wit_overview` drops its own order (fix 32).
  - Since-looked key `<project>:<range>` with title, and "resolved" without a reason (fix 28).
  - Full value block on every design (fix 8).
  - Also flagged tile and its calm text (fix 2).
  - Hybrid order, in the text and the table (fix 5).
  - Table: Samsara and Stormlight sticky (fix 6), Bleach Details inside its panel (fix 17).
  - A paragraph for every design: value block, panel inside or straight after its card, sticky picture (fixes 6, 8, 17).
- **§5:**
  - Chip figures (fixes 14, 31).
  - The ≈ reason, the chip's sr sentence and the phone chip's second line (fixes 14, 31).
  - Phone window radio group (fix 32).
  - Popover lead, and one By part table with Counts from and Machine-wide rows (fixes 31, 34).
  - KEPT `project_days` plus first_seen (fix 32).
  - Upgrade state ≈$8.63 (fix 31).
  - Decided read counting, replacing "floor" and "open choice" (fix 31).
  - Tests: lone, parallel, compaction, radio group (fixes 31, 32).
- **§6:**
  - Matrix L1 from parts, with the "font:" / #rrggbb board check (fix 15).
  - Phone targets: switches, checkbox labels, tab-name links (fix 20).
  - View nav below 640 px with a 360 px e2e (fix 16).
  - Classic h1 and document.title (fix 21).
  - Chart text at least 11 px, and the contrast check reading SVG text (fix 19).
- **§7:** the cost-chip board shows how reads are counted (fix 31).
- **§8:**
  - CI seed reconciles by the mean, queue included (fix 25).
  - Slice 0 assigns BUD-13 onward, and the requirements list says BUD-13 onward (fix 32).
