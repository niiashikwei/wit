# Round 4: Wit 2.16 mockups

All 40 fixes are applied. Six are plan-only because they change production behaviour, not a board: 16 (in part: the focus trap), 28, 30 (in part: storage and the route), 31 (in part: the backfill), 38 (in part: the count-word test) and 40. Fix 2 differs from its wording in one detail, explained below.

The build passes with 35 boards, up from 30. The five new boards are:
- **Phone-delivery**, in the code row.
- **Overview-samsara**, **Overview-matrix**, **Overview-bleach** and **Overview-stormlight**, in a new "designs" row. They come from the new designs.mjs, wired into gen.mjs.

project/canvas.json lists all 35 boards. Each board's canvas `h` and its `$preview` height equal heights.json, and a script checked this.

## Fixes applied

1. **Card drill-down (Main, Overview-light, Overview-hybrid, Phone-overview, Overview-calm, and the 4 new design boards).**
   - "Why this ranks here" is now a **Details** button (`aria-expanded`, `aria-controls="why-<id>"`, `aria-describedby` naming the card).
   - Expanding a card opens Next's decisionCard body: evidence bullets with their source link, a "How to do it, and how to undo it" disclosure, and Start a 14-day trial / Apply… / Dismiss.
   - The ranking math is one collapsed line at the end, "How this was ranked": a rank sentence, then a `<dl>` of basis and inputs.
   - Open stays. Overview-light shows both disclosures open.
2. **Improvements Next and Phone-improvements.**
   - A pinned critical line reads "2 critical first, not changes: a session waits on you (Open →) · CI on main fails (Code › Delivery →)".
   - The headline starts "After the 2 critical items, start with “Shorten the e2e stage of CI” (≈$267/month expected, if you wait on each run); 6 changes, the 3 priced worth ≈$465/month expected."
   - The footnote says "(2 critical, shown above)".
   - On the phone the critical line is a two-row list with 44 px links.
   - *Deviation:* the items are in briefing rank order (the session is #1, CI #2), not CI first as the fix text listed them, so Next and Overview agree.
3. **Overview-hybrid** has no pre-filled answer on first load. Under the Try chips it reads "Answers appear here when you ask, newest first." The Ask box, the Try chips, the drop-cap headline and the Assessment stay.
4. **Cost popover.**
   - It leads with "Since 9 Sep (acme-api's first session): at least ≈$18.44", then the window table.
   - The notes are two collapsed lines, Why “at least”? ▸ and Why “+”? ▸.
   - No board had a router-savings comparison (grep found none), so there was nothing to remove.
5. **Practices: Needs a look (3).** A practice-level list sits under the tiles: 100% coverage, Requirements fully met and Research first, each with its reason and "Go to the card →". The cards now have ids (`#practices?pic=cards&item=<id>`), and the headline's tool names link to them.
6. **View notes.** The View row's right note is now that View's question (`VIEW_Q` in lib.mjs), on Practices, Improvements and Code, desktop and phone. Migration text appears only in the merge notice and the legacy variants.
7. **Hybrid Overview margin.** "In this briefing" lists #1–#5 and the Also flagged items (#6–#8) as anchors, each with its value or band and critical ones marked. "Tabs" follows.
8. **Rate line.**
   - Practices shows one line, "Your time: $100/h (default, not set) · Change", with the input and Save inside the disclosure. It is open on Hybrid.
   - The line carries the warn dot only while the default is in use; the plan says it is neutral once a rate is set.
9. **"if you wait on each run"** is on the CI card's value block in every design and on the phone, and in the headline's parenthesis.
   - The value tile subtitle is "$397 of your time (if you wait on CI; odds unknown) + $68 of tokens (72% sure)" on Overview, Calm and Improvements.
   - That subtitle is one shared constant, `VALUE_SUB`.
10. **Deploy frequency tile** reads "High · ≈$22.93 of tokens each · last deploy 22 Dec 11:20 · CI on main failing for 2 h", with the warn mark on the CI part only. The phone tile reads "last deploy 22 Dec 11:20". §3 is updated.
11. **CI bottleneck note** reads "e2e averages 198 of 462 min a week over 30 days, and is rising: 222 min a week in the last 7 days, the window Improvements reads." The evidence bullets match it.
12. **Practices index row.**
    - It adds "not ranked: practice-requirements missed 3 tasks; a missed run has no value estimate yet", linking to `#practices?pic=tools&item=practice-requirements&focus=missed`.
    - Every "not ranked" reason is now a link, on desktop, the phone, Calm, Hybrid and the 4 design boards.
    - data.mjs check() verifies that every named index item is ranked or has a reason.
13. **Cost chip.**
    - The chip is labelled "since start (9 Sep)".
    - The Cost-chip board adds the exact-counting variant as an open choice, with a "Not decided" pill: "Since start (9 Sep): $15.87 counted from Claude Code usage + ≈$5.36 estimated". It is higher than the ≈$18.44 floor because cache writes and reads are counted. check() verifies 1462+44+18+63 = 1587, 507+29 = 536 and 1587+536 = 2123 (cents).
14. **context7's last use** is reseeded to 20 Dec (2 days before today) in `MCP_LAST`. It shows on Tools ("active · last 20 Dec") and in the Keep line ("last used 20 Dec"). check() verifies that a Keep tool's last use is inside its window and within 7 days.
15. **Window naming:** "Saved in 30 days" on every card, the tile "Gain in 30 days, net", and "router saved $64.30 in 30 days" in the headline. "Saved so far" and "Gain so far" are gone.
16. **Phone sheet (Cost-chip-phone).** The sheet has `aria-modal="true"` and the header behind it is `inert`. The desktop popover stays `aria-modal="false"`. The focus trap is behaviour, so it is in §5.
17. **"All practices"** is now a button, "Turn the other 4 on", not a mixed switch. `views.js:903` is named in §1.
18. **History lead-time bands** of a day or more have a dashed outline and a "≥1 d" label. The legend and caption say "dashed: a day or more".
19. **New Phone-delivery board** (360 px):
    - the CI alert and 4 tiles;
    - the strip in a row-reverse scroller that opens at its right end, so HEAD and the failed run are in view;
    - deploys as cards (result, worst file, lines covered, lead time, Map link).
20. **Phone targets** are 44 px: the chip (two lines, 12.5 px text), Got it, and the View links. The index #n links are 44×44 with an 8 px gap.
21. **Accessible name:** `CHIP_SR` starts "Wit cost:". The phone chip shows a visible "Wit cost".
22. **Phone-improvements** has a 44 px Kind select, and Apply… sits beside Details with `aria-describedby` naming the row.
23. **Index #n links** carry hidden suffix text, e.g. "#2: CI on main fails" (`numLink`), on every board with an index.
24. **Hybrid boards** put the header first in the DOM, before `<main id="main">`, with a "Skip to content" link first (`skipLink()` in `hybrid()`).
25. **Drop cap.** The big "2" is `aria-hidden`, and the whole sentence is in visually hidden text. The `::first-letter` rule is in §4: the mockup has no rendered answer to carry a drop cap now (fix 3).
26. **Local pipeline vs Machine** are now two different sets, with no sum claim.
    - Local pipeline = test 64 + build 18 + lint 41 + scripts 23 = 146 runs, 17 failed (12%), 0.9 h lost (`PIPELINE`).
    - Machine keeps its foreground commands, 181 + 33 = 214 runs and 39 failed.
    - Both pages say the sets differ.
    - check() verifies 146/17/12%.
    - No `commandKind` change is needed.
27. **Guardrails.**
    - There are 4 rows (lines, branches, test count, "Tests not weakened"), each "holds at f90c6d1".
    - The tile reads "4 of 4 at f90c6d1, the latest report (HEAD)", via `atReport()`.
    - Calm's rule reads "the guardrails hold at f90c6d1, the latest report (HEAD)".
    - Detail strings use "→".
    - §2 says that `wit_briefing` passes HEAD's diff, memoised by sha.
28. **`deploy_commits (deploy_id, sha)`** is plan-only, in §3: it is filled in `gitDeploys` and the gh path, and joined by `dora.recent`.
29. **Lead-time caption** reads "Each deploy's median commit lead time (18 deploys)". The chart marks "p90 of deploys 5.2 d", and the Lead tile reads "High · p90 of deploys 5.2 d". §3 says the median and p90 are of deploys.
30. **Rate storage** is `witHome()`'s `rates.json` with a project override, written by a POST-only `wit_rate_set` route with a contract test (§1, §8). The board text says "Saved on this machine, not in the repo (~/.claude/wit/rates.json); a project can set its own there."
31. **Upgrade.**
    - §5 says `openStore` backfills the KEPT since-start table before the drop loop, with a pre-2.16 store test.
    - The Cost-chip board adds the state "since 24 Nov ≈$7.62+", with the popover lead "Since 24 Nov (the oldest transcript kept): at least ≈$7.62".
32. **Copy:** "odds unknown, counted as 50%" everywhere. "no past trials" is removed from the boards and data.
33. **Effort labels.**
    - `EFFORTS`, `effortLabel(h)` (round up onto the buckets, "up to X" unless exact) and `UNDO_BY_AREA` are in data.mjs, and the BRIEF effort and undo lines are computed from them. For example, e2e reads "up to a day · revert the CI config" and Explore "up to an hour · undo any time (Apply's own undo)".
    - check() covers the bucket cases.
    - §4 names the sources: `briefing.ts`, and `judge.ts` EFFORTS.
34. **Held back.** The Guardrails page has no Held back section. One line says it appears only when non-empty. Its tile is replaced by "Last trial's verdict: Kept" (context7 MCP, linking to Trials). §2 is updated.
35. **Since-you-looked line.**
    - Main, Classic light and the phone read "Since you looked yesterday 18:40: new #1 a session waits on you · #2 CI on main fails · resolved: …". On the phone it is at most 2 lines.
    - Calm reads "Nothing new since you looked yesterday 18:40."
    - Hybrid sets it in italic.
    - The 4 design boards carry it too.
    - None of these is `aria-live`.
36. **Overview in Samsara, Matrix, Bleach and Stormlight** (busy seed). Each has the headline, the since line, the critical items, the top 5 with Details (#3 opened to the drill), Also flagged, All of it, the Keep line and a tab index with #n links and the not-ranked reasons. §4 has a per-design table for all six designs.
37. **Samsara.**
    - Six realms are keyed by view:pic: Code › Delivery (turned to the top), Cost, Practices › Tools, Coach, Practices › By practice, Code › Map.
    - Briefing numbers are beads on their realms, critical ones red.
    - The hub says "2 critical · ≈$465 a month".
    - `SAM_NEXT` is a second wheel: Improvements › Next and › Trials.
    - §6 is updated.
38. **Matrix.**
    - The count word is built from the tab count ("Seven views, seven terminals").
    - The Mainframe has 7 terminals with signal bars.
    - L1 reads each terminal's line from the briefing, with #n links.
    - L2 "Trace: Next" reads briefing #1.
    - The `VIEWS.length` test is in §6 and §8.
39. **Stormlight.**
    - Overview's top 5 are spren, typed by `SL_KIND` keyed by view:pic: windspren for Code › Delivery, creationspren for Practices › Tools.
    - Tier 1 items are painspren.
    - The cap is 5, above `SL_OATH_MAX` (4).
    - Each spren is also an oath in the list.
    - §6 has the spec.
40. **Plan only:** the `.cv-lens a[aria-current]` selectors, and design dressing for every view in `PICS`, with a test (§6, §8).

## Fixes not applied, or applied only in part

None was skipped. These are mocked only as far as a static board can show them; the rest is in the plan:
- **16:** the focus trap.
- **25:** `::first-letter`.
- **28:** the table.
- **30:** storage and the route.
- **31:** the backfill code.
- **38 and 40:** the tests.

## Regressions found in the screenshots and fixed (then rebuilt)

- **Cost-chip / Cost-chip-hybrid:** empty space under the popover. The spacers went from 640 to 470 px (Classic) and from 900 to 700 px (Hybrid).
- **Improvements:** the critical line was a flex row, which left its parentheses floating. It is now flowing text.
- **Phone-improvements:** the critical links broke onto separate lines with stray "·". It is now a two-row list with 44 px links.
- **Phone-overview:** the index had no "not ranked" reasons. They are now added under Practices.
- **Overview-samsara:** the "Trials" label overlapped the next-turn hub. It was moved.
- **Overview-matrix:** the Mainframe label covered the Overview and Glossary terminals. It now sits above the picture.
- **Overview-bleach:**
  - The red slash crossed panel 1's text. It is now a stripe on each critical panel's top edge.
  - Chapter numbers now match the tab numbers.
  - The Improvements lines are added.
- **Code-delivery:** the Deploy frequency subtitle split into columns. It now flows as text.
- **Phone-delivery:** "billing/webhooks.ts" wrapped mid-word beside its score. The file name now has its own line.
- **Guardrails:** "->" became "→".
- **aria references:**
  - Collapsed Details buttons pointed `aria-controls` at ids that weren't rendered: `why-*` (new), plus `nx-card-*`, `pn-card-*` and `tip-cov`, which predate this round. Each now has a hidden placeholder.
  - On the 4 design boards, the index links for #10 and #11 pointed at `#brief-*`, which those boards don't have. They now go to the item's own page.

## Checks run

- data.mjs check() passes. Its new checks:
  - the pipeline sets;
  - the exact-counting sums;
  - the Keep tool's last use;
  - index reasons;
  - effort labels.
- All 35 boards:
  - the support.js script tag in the head and `$preview`;
  - no emoji;
  - every `aria-controls`, `aria-describedby` and `aria-labelledby` resolves;
  - no duplicate ids;
  - every `#card-`, `#flag-`, `#brief-` and `#why-` anchor resolves;
  - none of the removed copy is left ("5 of 5", "no past trials", "Why this ranks here", "Saved so far", "Gain so far", "none since", "Your rates");
  - canvas.json lists 35 boards, with heights equal to heights.json and `$preview`.
- Contrast: a new Playwright script (r4_contrast.mjs) measured every visible text node on all 35 previews. All are at least 4.5:1, except Hybrid's `aria-hidden` rank numerals: 33.6 px large text at 3.52:1, above the 3:1 large-text threshold.
- Screenshots viewed in full after the changes:
  - Overview: Main, Overview-hybrid, Phone-overview, Overview-calm, and the 4 design boards.
  - Cost chip: Cost-chip, Cost-chip-hybrid, Cost-chip-phone.
  - Practices: Practices, Practices-hybrid, Practices-machine.
  - Improvements: Improvements, Phone-improvements, Improvements-guardrails.
  - Code: Code-delivery, Code-history, Phone-delivery.

  The other boards (the hybrid twins of the views above, Tools, Products, Trials, Catalogue) share the same generators and passed the script checks.

## Plan-section edits (# 2.16: Seven tabs, lines 1371 to the end only)

Lines 1–1370 are byte-identical to the copy saved before this round (checked with cmp). The section grew from 229 to 253 lines.

- **§1**
  - Practice-level Needs a look, with card links.
  - The "Turn the other 4 on" button replaces `views.js:903`'s mixed switch.
  - Machine and Local pipeline are two different sets.
  - "Gain in 30 days, net" and "Saved in 30 days"; the headline names its window and links tool names to cards.
  - The rate is one line with Change, warn only while the default is in use, stored in `witHome()` rates.json with a project override, written by a POST-only `wit_rate_set` with a contract test; the "Saved on this machine" text.
  - View-row questions.
- **§2**
  - The four real guardrails (`tests.not-weakened` replaces the two invented ids), at the latest report's sha, with HEAD's diff passed by `wit_briefing` and memoised.
  - Held back renders only when non-empty, and its tile is replaced by the last trial's verdict.
  - Guardrails tile "4 of 4 at f90c6d1, the latest report (HEAD)".
  - The value-tile subtitle.
  - The pinned critical line and footnote.
  - The new headline.
  - View-row notes.
  - The phone's Kind select and Apply… placement.
- **§3**
  - Deploy frequency's "last deploy … · CI on main failing for 2 h", with the warn mark on the CI part only.
  - Lead time from per-deploy medians (caption, p90 of deploys).
  - The `deploy_commits (deploy_id, sha)` table (`gitDeploys`, gh path, `dora.recent`).
  - The 30-day average and 7-day bottleneck sentence.
  - Local pipeline as background commands by step (146/17/12%), a different set from Machine.
  - Dashed "≥1 d" lead-time bands.
  - The 360 px phone board.
- **§4**
  - `ciCandidates` hard-codes `techniqueConfidence(0, 0)` → "odds unknown, counted as 50%".
  - The headline with "if you wait on each run" wherever that value appears.
  - The since-looked line: mocked, at most 2 lines on a phone, italic in Hybrid, "Nothing new since…" on Calm, no aria-live.
  - Effort example "up to a day · revert the CI config".
  - Details = the decisionCard body plus a collapsed "How this was ranked".
  - `effortLabel` and `UNDO_BY_AREA` in `briefing.ts`, sourced from `judge.ts` EFFORTS, with tests.
  - #n hidden names and 44 px phone links.
  - Linked not-ranked reasons, including practice-requirements, with a test.
  - The value subtitle.
  - Hybrid's empty first load, `::first-letter`, and the aria-hidden numeral.
  - A per-design table for Classic, Hybrid, Samsara, Matrix, Bleach and Stormlight.
- **§5**
  - Chip label "since start (9 Sep)".
  - `.sr` sentence starting "Wit cost:".
  - Phone chip: 2 lines, 44 px, 12.5 px.
  - The modal phone sheet (aria-modal, inert, focus trap) vs the non-modal desktop popover.
  - The lead-first popover with two disclosures and no router comparison.
  - `openStore`'s pre-drop backfill with a pre-2.16 test.
  - The "since 24 Nov (the oldest transcript kept)" state.
  - The exact-counting choice shown on the board ($15.87 + ≈$5.36).
- **§6**
  - Samsara realms by view:pic, and `SAM_NEXT`.
  - Matrix count word from `VIEWS.length` with a test, 7 terminals, L2 = briefing #1.
  - Stormlight top-5 spren by view:pic, painspren for tier 1, cap 5.
  - `.cv-lens a[aria-current]` selectors and `PICS` dressing with a test.
  - Hybrid header first with a skip link.
  - 44 px phone targets.
  - Hybrid margin "In this briefing" list.
  - "Details" replaces "Why this ranks here".
  - ⌘K "Your time"/"rate" alias.
- **§7:** Phone-delivery; Overview in the four other designs; the cost boards' open-choice and upgrade states; the modal sheet.
- **§8**
  - Seeds: two pipeline sets, and the Keep tool's last use inside its window.
  - Slice tests:
    - rates and project override;
    - effortLabel and UNDO_BY_AREA;
    - the HEAD diff once per sha;
    - the openStore backfill;
    - the `wit_rate_set` POST-only contract;
    - Matrix count word;
    - PICS dressing.

## Repo rules

The repo's CLAUDE.md rules (`npm run verify`, TDD with 100% coverage, the practice reviewers before commits) cover production code in token-optimizer. This round changed only the scratchpad mockups and the plan file's 2.16 section, so they were not run. Nothing was committed.

## Files

- Generators:
  - /private/tmp/claude-501/s/981589459579/scratchpad/m216/gen.mjs
  - lib.mjs, data.mjs, overview.mjs, practices.mjs, improvements.mjs, code.mjs, and the new designs.mjs, all in the same folder.
- Boards: /private/tmp/claude-501/s/981589459579/scratchpad/m216/project/ (35 .dc.html files and canvas.json).
- Screenshots: /private/tmp/claude-501/s/981589459579/scratchpad/m216/shots/
- Contrast script: /private/tmp/claude-501/s/981589459579/scratchpad/m216/r4_contrast.mjs
- Plan: /Users/nii_tetteh/.claude/plans/build-a-skill-hook-serialized-abelson.md (2.16 section only).
