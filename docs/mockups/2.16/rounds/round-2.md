# Round 2: Wit 2.16 mockups

32 of the 34 fixes are applied in full. Fixes 5 and 20 are applied in part, because their remainder is production code (see the end). The build passes with 29 boards, and project/canvas.json lists all 29 at their measured heights: each board's canvas `h` and its `$preview` height equal heights.json.

All 29 PNGs changed, and I looked at each one. The regressions I found are fixed and rebuilt:
- Cost-chip: the taller popover covered the "At 640 px" figure and the "What changed" list. Both boards' spacers are now taller and the popover is 760 px wide.
- Code-history: the "3 commits waiting" callout text spilled out of its box. The box is now wider.
- Code-delivery-hybrid: the "Its diff" header was clipped. The column widths were changed and the table's min-width lowered from 1000 to 940 px, so it fits the Hybrid column.
- Practices-tools: "over its 1 s budget" wrapped onto 4 lines. The p95 column is now wider.

data.mjs check() was extended and passes. It now checks:
- the value a month: 267 + 130 + 81 = 478, made of $397 of your time and $81 of tokens;
- minutes a week: 74 + 36 = 110;
- the minutes → dollars conversions, from the real formulas;
- that tier 2 is ordered by expected value;
- that the Local pipeline equals the sum of Machine's commands (214 runs, 39 failed, 18%);
- that History's table rows equal the strip's markers (5 deploys, 2 failed CI runs, 3 waiting: 10 in all);
- Health 69 (busy) and 81 (calm), from health.ts' formula;
- that the parts of Wit's own tokens add up: 30d $7.85, since start $18.44, ceiling $25.24.

## Fixes applied
1. **Also flagged, not priced** (Main, Overview-light, Overview-hybrid, Phone-overview, calm).
   - The tier-then-$ order is kept.
   - A strip under the cards shows up to 3 compact cards (`flaggedOf`): the worst banded unpriced items, one per source page, that aren't already cards. Each has its statusDot, a one-line impact and Open.
   - On the busy boards these are the billing/webhooks.ts hotspot, change failure rate 11% and Cost rising.
   - Calm fills all 5 card slots (3 priced, then the hotspot and CFR) before its strip, which holds Cost rising.
   - Specified in plan §4.
2. **Tiles.**
   - The Waiting tile is gone. The new tile is "Flagged, not priced: 3 (Code 2 · Cost 1)", linking to #also-flagged. On calm it reads "… · 2 are cards".
   - Right now drops its waiting count when card #1 is the waiting item. Phone included, it now reads "3 running · 5 finished, 1 failed". Its open table is titled "Waiting on you (1, card #1)".
3. **Per-View key numbers** (Improvements).
   - Trials: Running 1 (ast-grep MCP, day 4 of 14) · Finished "kept 1 · reverted 1" · Sessions to a verdict ~6.
   - Guardrails: Holding 5 of 5 (on each of 262 changes) · Held back 1, with its problem string · Changes checked 262.
   - Next keeps its own numbers: 110 min, ≈$478, 1 trial, Holding 5 of 5.
4. **No removed tabs or ids in the copy.**
   - The Drop row reads "Not priced: removals aren't valued yet".
   - Catalogue's tile is "Catalogue's value: Not priced". Its 2 changes, a Try and a Drop, have no dollar value, and Keep is not named.
   - Catalogue's headline no longer calls Keep TDD a pick. Its scan text starts "Wit scans the MCP registry…".
   - Trials' compare panel no longer lists compare.* ids. Lead time says "five buckets: under an hour, a day, a week, a month, and longer".
   - The rank-why Inputs row says "Improvements' CI-stage rule" or "Improvements' slow-hook rule", not wit_improvements.
   - Next's note is now "Recommendations to try, switch or drop…".
   - Tools' note says "the Catalogue's scan" instead of Discover.
   - Left as they are: the merge notices and the "Was Discover's scan" View note, which tell the user where things moved.
5. **Phone tab bar** (in part). A shared `phoneTabs()` in lib.mjs draws a mask-image edge fade only on a side with more tabs, with the selected tab scrolled to "nearest" clear of the fade:
   - Phone-overview and Phone-tools fade on the right only.
   - Phone-improvements is scrolled to Improvements and fades on both sides.
6. **"By practice".** The default Practices View is "By practice" (pic `cards`). The breadcrumb reads "Practices › By practice", the Hybrid title "Practices · By practice", and the merge notice "By practice, Products and Machine". The board title, the rate links (`#practices?pic=cards&focus=rates`) and the plan match.
7. **Delivery headline and the Hybrid margin.**
   - Delivery's headline is now "CI on main has failed for 2 h, so nothing can deploy; change failure rate needs a look at 11%."
   - The Hybrid margin reads "Tabs" outside Overview.
   - Also changed: Recent deploys has fixed column widths, so What gets the room. The Review, Local pipeline and Waiting grid uses minmax(290px), so Waiting is no longer orphaned in Hybrid.
8. **Reads are estimates.**
   - The popover says "complete since 9 Sep (estimated at 4 characters a token)", priced at the reading model's input price.
   - Read rows and every total carry ≈. The chip shows ≈$7.85+ and ≈$18.44+, where + means "may be higher". ≥ is gone.
   - The tooltip, and the popover's 30d and since-start rows, give the ranges: "≈$7.85 to ≈$9.95" and "≈$18.44 to ≈$25.24 if all $6.80 untagged was acme-api's".
   - The footnote counts unpriced reads (none in these windows).
9. **The benchmark round is dated 19 Dec,** after tagging began. Its $0.63 (98k tokens) is stated as Wit judging both arms. A note says the tasks' own tokens (12 × 168k and 12 × 191k) are in Cost. The popover row is "Benchmarks†: Wit judging the 19 Dec round".
10. **The Keep line, everywhere:** "Already earning ≈$40/month in tokens (measured); plus ≈$112 of your time in 30 days (Practices › TDD →)", with "two bases, never added together".
    - Shown on Overview (Classic, Hybrid), Next and Phone-improvements.
    - Data: KEEP and keepText.
    - Also: Practices' "Gain so far" tile no longer adds time and tokens. It shows ≈$147 of your time, with $64.30 of router tokens beside it.
11. **Practices is warn on every board.** Its row:
    - links to the coverage gate (#4) and Explore → Haiku (#5), on calm #2 and #3;
    - adds "not ranked: the testing pyramid, off since 2 Dec: turning a practice on has no value estimate yet";
    - names the slow gate, the overpowered Explore and the 3 missed tasks.

    tabIndex now shows both its links and a not-ranked reason.
12. **The value tile** reads "$397 of your time at $100/h + $81 of tokens". CI minutes are priced as your time only "if you wait on each run", which shows in the e2e basis, its worked line, Delivery's bottleneck link and Next's footnote.
13. **HEAD is f90c6d1,** the newest of 3 commits after c4e91a2: d3a7f19 at 20:30, e58b2c4 at 21:12, f90c6d1 at 22:05.
    - They are drawn to scale after the ✕, outlined in the run colour, with a "3 commits waiting · HEAD f90c6d1" callout and a legend entry.
    - They are listed in Commits with a "waiting · behind failed CI" marker.
    - B is "HEAD · f90c6d1", and the range has 64 commits.
14. **Counts reconcile.**
    - The Local pipeline's 214 runs = Machine's Test commands 181 + Build commands 33 (failed 35 + 4 = 39, 18%). Time lost is now 1.5 h, the failed runs' own time. check() enforces the totals.
    - The gate "runs the unit suite".
    - Guardrails count 262 changes in 30 days, not History's range.
15. **One shape set.** Hybrid's G/glyph is deleted. statusDot(s, 12) is used for the index, the Critical kicker and Assessment, plus the new flagged list. The aside names the shapes, and the plan (§4, §7) says so.
16. **Warn marks beside amber figures, with a reason:**
    - Runs passing 86% ("below 100%: 20 failed");
    - Lines covered 92% and 74% ("below 100%");
    - coverage-gate p95 41 s ("over its 1 s budget"), in the Tools table, Phone-tools and its chip;
    - the e2e "rising" trend.

    Every warned tool chip (coverage-gate, missed 3 tasks, overpowered Opus) gets statusDot('warn') as well as its border.
17. **Card headings.**
    - Every briefing card's h3 begins with visually hidden "1. Critical: " or "3. ". The visible Critical chip is aria-hidden.
    - The lists are `<ol role="list">`. The same applies on the phone cards, Next's rows and Phone-improvements' cards.
    - Each Hybrid item's lead is now an h3 (rank, Critical or kind, title), with its prose after it.
18. **The ring.** Critical arcs are 17 px wide with an outer tick, against 8 px solid priced arcs and dashed unpriced arcs. The caption reads by shape: "the two thick arcs with a tick are critical, the 3 solid arcs are priced, and the 6 dashed arcs have no dollar value".
19. **History's Commits table** has a `<thead>` (Commit · When · Message · Marker), and each sha is a `<th scope="row">`.
20. **Hybrid controls** (in part).
    - The time-range buttons (shared vhead and Overview), "Why this ranks here", Open, the Try suggestions, ubtn and "Read all of it" are inline-flex with min-height 24px.
    - The meta and Try rows have a 4px 16px gap.
21. **Targets and Health.**
    - Calm's Targets card is now "Not set: defaults". It says the 10 default targets apply, a missed default target ranks in tier 2 by band, and only goals.yml targets can be critical.
    - The "Nothing needs you now" text matches.
    - Health uses the real stages and formula. Busy: 69, "Worst stage: Build & CI, CI failing on main → #2", linking to #card-cimain. Calm: 81, "Needs a look: Code, Deploy, AI efficiency".
    - The plan has the rule 4 and 5 changes and the stage → (view, pic) map.
22. **The real formulas** (data.mjs regenerated):
    - "Make coverage-gate.sh faster": 61 runs/week × (35.5 − 0.5) s = 36 min/week → $260, at 50% (unknown) → ≈$130.
    - "Shorten the e2e stage of CI": 222 ÷ 3 = 74 min/week → $534, at 50% (no past trials, techniqueConfidence(0, 0)) → ≈$267. It now ranks first of tier 2.
    - Both are "2 hours" of effort.
    - The session-start item is dropped. Explore → Haiku keeps its action confidence of 85% (≈$81, tokens).
    - Totals: 3 priced = ≈$478; 6 changes; 11 items (2 critical, 3 priced, 6 unpriced). Every board, the headline, the ring, Next, the phone and Hybrid's prose follow.
23. **Critical #2's copy** is "CI on main fails: the integration job". Its why: "The CI workflow's push runs on main have failed since c4e91a2…; 3 tests fail locally at c4e91a2." The same wording is on the Delivery alert and in Hybrid. Plan §4 rule 2 is per workflow and uses meta git:main.
24. **Pics keyed by view** (plan §1-3): PICS keyed by view, with a PIC_DEFAULT per view, pageKey `${view}:${pic}`, picOf → {view, pic}, the Pic union widened, and the Practices default renamed to `cards`.
25. **A fixed window per source** (plan §4): Improvements 7 days, Discover and CI 30 days, named in each basis.
    - The e2e basis says "CI over 30 days", the coverage gate's "hooks over 7 days".
    - The Hybrid basis says "over the last 30 days of CI … Improvements' own rules read the last 7 days".
    - The Overview footnote and Next's footnote say so too.
26. **Switch kind.** Next's filter is All 6 · Fix 2 · Action 2 · Try 1 · Switch 0 · Drop 1, and KIND has Switch. Plan §2 lists all five Discover kinds: reconsider: is a priced Drop, remove: an unpriced Drop, switch: is Switch.
27. **Real guardrails.**
    - The rules are coverage.lines (100% -> 100%), coverage.branches (97% -> 97%), tests.count (418 -> 419 (declared duplicates: 0)), tests.not-skipped and tests.assertions-kept, checked per change, with details for HEAD f90c6d1.
    - The Held back section explains the small-batch rule. Its item shows "estimated 340 changed lines exceeds 200; split it".
28. **CRAP, not a 0-1 risk score.**
    - Recent deploys has a "Worst file (CRAP)" column: CRAP 8/22/4/26, and "CRAP 48 · risky ≥30 · billing/webhooks.ts".
    - "Lines covered" is labelled "by today's coverage report" in the section note.
    - The hotspot item, its flag text, the index rows and History's top finding all say CRAP 48.
29. **By part rows.** "SOLID judge" (12k, $0.18) and "Scans" (0) are added. The Coach judge is now 29k ($0.44), so the parts still sum to the unchanged totals.
30. **Machine and Review.**
    - Machine has Test commands and Build commands rows (p50, p95, runs, failed, plus an All row), and process memory by scope (Tools, MCP servers, Claude Code, Wit, Hooks).
    - Review uses definitions.ts' names, per landing: Changes landed by merge or PR 72% (33 of 46), Landings approved by a review agent 41% (19 of 46), Landings reviewed by either route 83% (38 of 46).
31. **Anchors.**
    - Every All of it row has id=brief-<id> and tabindex=-1. The table is always in the DOM, closed or open, and its titles link to the source href.
    - Cards are card-<id> and flagged cards flag-<id>. The index links to whichever holds the item.
    - Overview-hybrid has a hidden #all-of-it table with brief-<id> rows, which its "Read all of it" button controls.
    - A script check found no dangling anchor on any board.
32. **Trials.** Trials are in briefingOf's inputs in plan §4, and a ready verdict enters as "Verdict ready: keep or revert". The Improvements index row ends "1 trial, day 4 of 14".
33. **The ⌘K palette.** Plan §6 now covers:
    - palPick: items → practices?pic=tools&item=, sessions → &session=;
    - View entries for every pic of Code, Practices and Improvements;
    - the aliases setup, discover, flow, timeline and resources, plus "Your rates";
    - an e2e that ⌘K "setup" lands on Practices › Tools.

    No board shows the palette.
34. **Commits with a marker (10)** lists every marker: 3 waiting, c4e91a2, the 5 releases (v3.14.1's release commit names 9f2d1e0, the fix) and the 16 Dec CI failure (a6f3d22). The heading has the count, and check() enforces that the rows equal the markers.

## Not applied, or applied in part
- **5 (in part).** The shell.html change (the mask on .views, scroll-padding-inline, scrollIntoView after render) and the e2e at 360 px are production code. They are specified in plan §6, not written. The phone boards show the intended result.
- **20 (in part).** The 44 px under `pointer: coarse` needs a media query. The boards use inline styles only, so this is in plan §6 (as hybrid.js' .btn does), not in the mockups. The 24 px minimum and the 4px 16px gaps are applied.
- **11 (option taken).** "pyramid off since 2 Dec" is shown as "not ranked: … no value estimate yet", as calm does, not as a new unpriced item.
- **4 (kept).** The merge notices ("Discover is Improvements › Next") and the Catalogue's "Was Discover's scan" note still name the old tabs. They are migration aids, not the stale copy the fix lists.
- **27 (example item).** Wit's real rules never hold an item for size: `ciCandidates` sets 60 changed lines and others default to 50. So the held item ("Move the integration tests into their own CI workflow", 340 lines) is illustrative of the problems string the fix asked for.

## Plan-section edits ("# 2.16: Seven tabs", line 1371 to the end only)
The part of the file before line 1371 is byte-identical to a copy taken first. The edits were made by plan_edit2.py with asserted single-match replacements.
- **§1**
  - Views: By practice (pic `cards`), Tools, Products, Machine.
  - The pic mechanism widened: PICS keyed by view, a PIC_DEFAULT per view, pageKey `${view}:${pic}`, picOf → {view, pic}, the Pic union widened, with unit tests.
  - Machine: Test and Build command rows, memory by scope, the same runs as the Local pipeline.
  - Gain so far: time and tokens never added.
  - Warned figures carry the warn mark and a reason.
  - The rate row lives in By practice.
- **§2**
  - Next: an `<ol role="list">` with a hidden rank in each h3; kinds Fix · Action · Try · Switch · Drop as filters; the unpriced copy "Not priced: removals aren't valued yet".
  - Discover's five kinds mapped: reconsider: → priced Drop, remove: → unpriced Drop, switch: → Switch.
  - Fix values from the rules' formulas (slow-hook budget, ciCandidates' third, whole minutes).
  - The Keep line with its two bases.
  - Trials: compare without ids.
  - Guardrails: the real rules, checked per change; Held back with its small-batch problems.
  - Per-View key numbers for Next, Trials, Guardrails and Catalogue; "Catalogue's value" names a priced change or says Not priced.
  - Copy rules: no removed tab names, no metric ids.
- **§3**
  - Delivery joins PICS.code.
  - Headline order.
  - The CI alert copy ("the integration job"; a test count only when local test_cases map to the sha).
  - Recent deploys: the worst file's CRAP (risky ≥30) and lines covered by today's coverage report; warn marks.
  - Review in definitions.ts' names, per landing; the Local pipeline is the sum of Machine's.
  - The commits table: count, thead, sha as the row header, waiting commits after the ✕, and B = HEAD.
  - The page names the lead-time buckets.
- **§4**
  - Trials input.
  - Rule 2: per workflow, push runs on meta git:main, the failed job and its stage, the test count only from local test_cases.
  - Rule 4: only goals-file targets; default targets go to tier 2.
  - Rule 5: no double count.
  - CI minutes "if you wait on each run".
  - A fixed window per source.
  - Confidence per rule (0.5 unknown; techniqueConfidence for CI).
  - The hotspot by CRAP.
  - Keep's two bases, never added.
  - Cards: a hidden rank and Critical in the h3, role="list"; calm fills 5 slots.
  - The "Also flagged, not priced" strip.
  - All of it: row ids, always in the DOM, titles drill to href.
  - The index: links and/or a not-ranked reason; Practices warn rules; the Improvements row names its trial.
  - Right now's count rule.
  - Tiles: no status.waiting; briefing.flagged added; the value subtitle split; Health with the real stage names, a stage → (view, pic) map and health.ts' formula.
  - Reading inputs: ranges vs fixed windows.
  - One shape set in every design; Hybrid h3 leads; the ring by shape.
- **§5**
  - The chip: ≈ on every total and + on 30d and since start, with the ranges in the tooltip.
  - The popover: the window table's ranges; By part from PARTS, including SOLID judge and Scans (0 where none); unpriced reads named.
  - "Exact part" replaced by "Reads, complete since the start" and a "Reads are estimates" bullet (chars ÷ 4, est: true; never "exact").
  - Benchmarks are Wit's judging overhead.
  - New tests: PARTS rows sum to the total; unpriced reads.
- **§6**
  - The ⌘K palette: palPick targets, View entries for every pic, the aliases, "Your rates", and its e2e.
  - The phone tab bar: mask fade, scroll-padding, scrollIntoView, and the 360 px e2e.
  - The Hybrid margin is "In this briefing" on Overview and "Tabs" elsewhere.
  - Hybrid controls: min-height 24px (44 px under pointer: coarse), with gaps.
  - The merge notice names By practice.
- **§7:** one shape set, and warn marks beside amber figures on every board.
- **§8:**
  - Sim seeds add commits waiting after the failed CI, a goals-file target and a default target, a running trial, and the reconciliations: Local pipeline = Machine, the 30-day commit count, the bench round after tagging, and History's markers = the table.
  - Sim truth uses the rules' real formulas.

The repo's CLAUDE.md rules (npm run verify, TDD, reviewers) cover production code in token-optimizer, so they were not run for this scratchpad mockup work.
