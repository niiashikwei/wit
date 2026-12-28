# Round 3: Wit 2.16 mockups

All 37 fixes are applied. 9 of them are plan-only, because what they change is production behaviour, not a board: 11 (in part), 21 (in part), 25, 30, 32, 33, 34, 35 and 36. Fix 37 says "mock it next round", so this round only specifies it in the plan.

The build passes with 30 boards. One board is new: **Cost-chip-phone**, the 360 px popover sheet in the states row. project/canvas.json lists all 30. Each board's canvas `h` and its `$preview` height equal heights.json.

All 30 PNGs changed. I looked at most of them in full, and at the rest where the changes landed. I fixed these regressions and rebuilt:
- **Cost-chip:** the popover now sits right after the chip in the DOM. Its right edge was then 30 px past the header, so the offset is now -181 px. The figure gap is cut from 900 to 690 px, so the space below the popover isn't empty.
- **Cost-chip-hybrid:** the margin popover ended 8 px above "What changed". The spacer is now 960 px.
- **Cost-chip-phone:**
  - In the window list, the dollar range squeezed "Last 30 days" onto 3 lines. The range now has its own row.
  - The sheet was absolutely positioned past the 1100 px scrim. It is now in normal flow.
- **Practices:** the "Gain so far, net" subtitle ran to 5 lines. It is now 2.
- **Phone-tools:** the Needs-a-look links wrapped, which left their arrows stranded. They are shorter on the phone ("Next: make it faster, ≈$130/mo expected").
- **Code-delivery:**
  - The Deploy frequency subtitle ran to 3 lines. It is now 2.
  - The bolt icon in the bottleneck note sat on a line of its own. The text is now one flex item.
- **Phone-overview:** the new tab index linked #brief-drop, #brief-coach and #brief-lsp, but the phone has no All of it table. Those links now go to `#overview?all=1&item=<id>`.

A script check after the rebuild found:
- no dangling card, flag, brief or keep anchors;
- none of the removed copy left: "no input gives", "Coverage's", "(unknown)", "unknown: 0.5", "not per commit", "wit_briefing", "nothing can deploy", "held on 262", "Route Explore", "Wit used";
- the support.js line and `$preview` on every board.

data.mjs check() is extended and passes. It now checks:
- 267 + 130 + 68 = 465;
- the action range: round(16 × 4.33) = 69, round(28 × 4.33) = 121, and (69 + 121) ÷ 2 × 0.72 = 68;
- Explore's confidence is at most min(0.9, 22/24) × 0.8;
- the evidence filter totals Code 4 · Practices 3 · Cost 1 · Coach 1 · Overview 1 · Improvements 1, the index links each item from its evidence tab, and the index covers all 11 items;
- no item enters from two sources;
- the hotspot's in-range deploy count (1) equals the rows whose files include it, and 1 + 8 older = 9 of the 18;
- one CRAP score per file;
- changed-line coverage below 100% implies the project total is below 100%;
- coverage-gate's 2.6 h = 36 min a week × 4.33;
- CI's 30-day stages sum to 14 × 33 = 462.

## Fixes applied
1. **Evidence links and the source filter** (Main, Overview-light, Overview-hybrid, calm, Phone-overview).
   - Each item has an evidence tab (`etab`).
   - Cards keep **Open** (to Next) and add **"Evidence: Code › Delivery →"** or **"Evidence: Practices › Tools →"**, with the item focused: `#code?pic=delivery&focus=ci.criticalPath`, `#practices?pic=tools&item=coverage-gate.sh`, `item=Explore`. The phone shows a shorter "Evidence →" with an aria-label.
   - The card chip reads "from <evidence tab>".
   - All of it's filter is "Evidence in": Code 4 · Practices 3 · Cost 1 · Coach 1 · Overview 1 · Improvements 1 (11). Its column is "Evidence in".
   - The index rows link items by evidence tab:
     - Code: #2, #3, #6, #7;
     - Cost: #8;
     - Practices: #4, #5, #9;
     - Coach: #10;
     - Improvements: #11.
   - Index links are sorted ascending in Classic, Hybrid and on the phone.
2. **The chip.**
   - The desktop chip reads "Wit cost 1h ≈$0.04 · 1d ≈$0.61 · 30d ≈$7.85+ · since 9 Sep ≈$18.44+". The visible shorthand is aria-hidden.
   - A screen reader hears the overheadChip-style `.sr` sentence, CHIP_SR.
   - The popover is titled "What Wit has cost acme-api". Tokens appear only in its tables.
   - The Hybrid margin puts each window on its own line, in a 2-column grid.
   - The phone chip shows 1d and since 9 Sep.
3. **Practices headline and warned chips.**
   - The headline is the fix's text.
   - Explore has a link line: "Improvements › Next: run it on Haiku, ≈$68/month expected →".
   - practice-requirements has "See the 3 missed tasks →", which goes to `#practices?pic=tools&item=practice-requirements&focus=missed`.
4. **Delivery.**
   - The CI alert is directly under the headline.
   - The not-per-commit callout is now a one-line footnote under the tiles.
   - Deploy frequency's tile has the warn mark: "High · ≈$22.93 of tokens each · none since 22 Dec 11:20: CI failing".
5. **Copy.**
   - "odds unknown, counted as 50%" everywhere, via a new oddsText: cards, Next's Sure column, the phones, Hybrid's prose, the Why panel and the basis lines.
   - "no dollar estimate yet".
   - "Status is Wit's usage check", on Tools and in the MCP table note.
   - Guardrail ids moved into an ⓘ button whose role=tooltip text names the id.
   - "For the whole range v3.14.0..HEAD" on History, and "For the whole range, Last 30 days…" on Delivery.
   - "From the briefing" in the footnote, Hybrid's answer and its aside.
   - The tier wording is kept.
6. **Calm.**
   - The green banner is deleted. The Critical tile reads "0 · none of the 5 critical rules applies". Its ⓘ is shown open (aria-expanded, aria-controls) with the 5-check list, which includes "guardrails hold at HEAD f90c6d1".
   - The rate notice is one inline line with its link.
   - The Flagged tile reads "1 below, 2 already in the cards".
   - The headline still says "Nothing needs you now", once.
7. **Tools.**
   - A **"Needs a look (3)"** group sits above the scope tables: coverage-gate.sh, Explore and practice-requirements, each with its reason and link.
   - The Usage chart:
     - Each dot is the tool's own band: coverage-gate.sh is now warn. Dots are drawn with statusDot's shapes (new `dotShape`).
     - The legend uses the same shapes.
     - The svg label lists every point's runs, p95 and state.
   - The Tools headline leads with the 3 tools.
8. **History's hotspot.**
   - DEPLOYS moved to data.mjs with each deploy's touched files and one CRAP per file. invoice.ts is 26 in v3.14.4 and v3.14.1, and webhooks.ts is only in v3.14.0.
   - The finding reads "changed in 1 of these 5 deploys, the one that needed a fix", from HOT.inRange.
   - Overview's "9 of the 18 deploys in 30 days" is rechecked as 1 in range + 8 older, and check() enforces it.
9. **Coverage at HEAD.**
   - Seeded 96.8% -> 96.8% (lines) and 93.1% -> 93.1% (branches). This fits 92% and 74% changed-line coverage.
   - "held on 262 of 262" is replaced by "holds at HEAD".
   - check() enforces the rule.
10. **Phone overview.**
    - It uses `BRIEF.slice(0, TOP)`, so card #5 (Run Explore on Haiku) and its Apply… are shown.
    - It adds the compact Keep line, the all-items link and a 6-row "Every tab, in a line" index (mark, tab, #links) under the flagged strip.
11. **Since start is a floor** (board part).
    - The popover has a "Reads are estimated, so these are floors" note. It explains characters ÷ 4, that each answer is priced once as input, and that the cache write and reads are not counted.
    - Since start is labelled "at least ≈$18.44" in both tables and on the phone sheet. The chip keeps ≈$18.44+.
    - The popover no longer says reads are "complete".
12. **Practice nets.**
    - Cards say what their tools cost:
      - 100% coverage: "≈2.6 h waiting (≈$260) in 30 days · net ≈−$225", which marks it warn: "Helping, but its tools cost more than it saves".
      - TDD: "no waiting · net ≈+$112".
      - Research first: "≈0.1 h (≈$10) · no saving in dollars to net it against".
    - The tile is "Gain so far, net: ≈−$123, gained ≈$147, spent ≈$270 waiting on their tools (at $100/h)", with the router's tokens kept apart.
13. **Cards show effort.**
    - Priced cards on Main, light, calm, Hybrid (meta line) and the phone show "2 hours · revert the CI config", with a hidden "Effort and undo:" prefix.
    - Action cards have **Apply…**.
    - The tier-then-$ order is unchanged.
14. **Minutes tile:** "if both fixes work (2 fixes: 74 + 36) · ≈55 min expected".
15. **Inferred impact.**
    - The impact line reads "a release now would ship a failing build · 3 commits waiting since c4e91a2", with "inferred, not measured" in Classic and "inferred" on the phone.
    - Hybrid's certainty pips are ●●○ Inferred, and its aside's legend reads "an estimate or inferred".
    - The Delivery headline and alert match.
16. **Machine.**
    - The headline has no aria-live: `headline(t, live)` is a new parameter.
    - The ticker has no role=status.
    - A "Pause live updates" button has aria-pressed="false".
17. **Phone-tools.**
    - There is a Status select (Any, Active, Missed 1, Idle 1) and the candidates checkbox under Kind, all 44 px.
    - Needs a look comes first.
    - Each group has a "Show all 7" or "Show all 2" button with aria-expanded and aria-controls.
18. **View switchers are nav.**
    - `viewLinks()` renders `<nav aria-label="<Tab> views">` with `<a href="#practices?pic=…" aria-current="page">`, styled as .cv-lens.
    - It is used by viewRow on every Practices, Improvements and Code board in both designs, and on both phone boards.
19. **Headings.**
    - Next and Phone-improvements have a visually hidden h2, "Every next step, ranked", which labels the ol.
    - "Also flagged, not priced" is an h2 with h3 items in Classic and on the phone.
20. **Popover a11y** (board part).
    - The popover's heading has tabindex -1 and is drawn focused. The text says Escape and Close return to the chip.
    - The dialog follows the chip in the DOM, in Classic and Hybrid.
    - By part is a focusable region scroller.
    - The new **Cost-chip-phone** board shows the full-width sheet (calc(100vw − 16px)), with By part stacked one window at a time, 44 px window buttons and Close.
21. **Chip name.** CHIP_SR ends "since 9 Sep, about 5.8M (estimated $18.44 or more)", with "or more" after each +. The popover explains + in text.
22. **History markers.** Three separate pill chips with a gap: a check icon when on, an outline when off. They keep aria-pressed, in a group named "Show markers".
23. **Hybrid figure buttons.** They have aria-controls pointing at the item's basis block (a hidden placeholder when closed), aria-describedby pointing at the item's h3, and inline-flex with min-height 24px.
24. **Guardrails at HEAD.**
    - Next's tile reads "Holding · 5 of 5 at HEAD f90c6d1".
    - The Guardrails tiles are Holding (5 of 5 at HEAD) · Held back · Lines covered 96.8%. "Changes checked" is gone.
    - The rows say "Checked once, at HEAD…". The note says a guardrail broken at HEAD is critical (rule 3), and that no result is kept per commit.
    - The Why panel's Tier row says "no guardrail broken at HEAD f90c6d1".
25. **Plan only:** see §5 below.
26. **One item, shown as the Drop.**
    - I decided **not** to price unused-skills' 5 min a week: it is a fixed placeholder (improvements.ts:458), not a measurement. So 110 min, ≈$465 and the counts are unchanged.
    - The Drop's href is `remove:unused-skills`. Next's row says "also the unused-skills rule, shown once".
    - check() fails if an item enters from two sources.
27. **CI windows.**
    - e2e's basis, worked line and inputs say "CI over the last 7 days (Improvements' rules)".
    - Delivery's 30-day bars are reseeded: e2e 198 (rising), build 110, unit 92, lint 62 = 462.
    - The bottleneck note gives both figures: "198 of the 462 min over 30 days, and rising: 222 min a week in the last 7 days, the window Improvements reads". It no longer calls 74 a third of the 30-day figure.
    - The footnotes list the windows: Improvements 7 days (CI's stages included), actions 14 days, the Catalogue 30 days.
28. **Explore action.**
    - The title is "Run Explore on Haiku".
    - The why says "In the last 14 days Explore ran 24 times, 22 of them on Opus".
    - It is 72% sure, so ≈$68. Totals are now ≈$465 = $397 of time + $68 of tokens, on every board, the ring, Hybrid's prose and the index.
    - The footnotes state the midpoint × confidence rule.
29. **Keep, from Discover only.**
    - KEEP is now "Keep the context7 MCP": ≈$40 a month in tokens = $57 × B (0.7), labelled "B · weaker evidence (before vs since)". It arrived 26 Nov, inside the range.
    - TDD's ≈$112 is its own "Practice" line beside it on Overview (Classic, Hybrid and the phone), Next and Phone-improvements.
    - To keep the data consistent, context7's trial now reads "Kept, 10 Dec … trialled from 26 Nov" on Trials. The "grade B → A" claim is removed. The Catalogue's Docs lookup row reads "kept 10 Dec · Keep: in Next".
30. **Plan only:** see §4 below.
31. **The Cost flag** reads "up ≈$63 (18%) on the 30 days before; model fit finds ≈$55 avoidable in 14 days, of which Explore is #5". `flag` is now a function of the list, so calm says #3. The Cost index row and the item's why match. Explore's 14-day $44.30 on Tools is inside that $55.
32. to 36. **Plan only:** see §4 and §6 below.
37. **Specified in plan §4** ("What changed since you looked"), not mocked: the fix asks for the mock next round.

## Not applied, or applied in part
- **Production code only.** Fixes 25, 30, 32, 33, 34, 35 and 36 change wit_briefing, the store, WARM_INPUTS, mcp.ts, `wit ask` and the tests. No mockup can show them, so they are specified in the plan only.
- **11 (in part).** Exact read counting is listed in plan §5 as an **open choice for the user**, not decided. The boards keep the estimate and label it a floor.
- **20 (in part).** The `< 640 px` media query and the focus moves are behaviour. Inline-style boards can't express them, so they are in plan §5; the 360 px board shows the result.
- **6.** The Critical tile's ⓘ is drawn open, as a panel under the tiles, so the moved checklist is visible on the board.
- **37.** Deferred to round 4 by its own text.
- **Observation, not changed:** guardrails.ts' `testsNotWeakened` returns a single `tests.not-weakened` result when nothing is weakened. "5 of 5" therefore counts the two diff checks as two named rows, while the tool returns one result for both. Worth settling in the next round: either show 4, or split the result.

## Plan-section edits ("# 2.16: Seven tabs", line 1371 to the end only)
The part of the file before the heading is byte-identical to a copy taken first. plan_edit3.py made the edits with asserted single-match replacements.
- **§1**
  - View switchers are a `<nav>` of links with aria-current="page", styled as .cv-lens (#18).
  - Practice cards show "Its tools cost … net", warn when the net is negative. The Gain tile shows both sides (#12).
  - Warned chips have link lines (#3).
  - Tools has the Needs-a-look group, "Wit's usage check", and Usage chart dots by the tool's own band in statusDot shapes, with an svg label (#5, #7).
  - Phone filters and the "Show all n" buttons (#17).
  - Machine's headline has no aria-live; the ticker has no role=status; a Pause toggle is added (#16).
  - The headline wording (#3).
- **§2**
  - "odds unknown, counted as 50%"; the hidden h2 before Next's ol (#5, #19).
  - One item, one row, for remove:<id>. The 5 min a week is not priced, with the reason, plus a unit test (#26).
  - Keep only from Discover keep:, graded B, with TDD as its own Practices line (#29).
  - Guardrails once at HEAD, no per-commit counts, ids in ⓘ; the KEPT per-commit table is out of scope (#24, #9).
  - The minutes tile subtitle (#14).
  - The copy rules (#5).
- **§3**
  - The headline wording, marked inferred (#15).
  - The alert under the headline, the footnote, and Deploy frequency's warn subtitle (#4).
  - The bottleneck panel's 7-day vs 30-day figures (#27).
  - One CRAP per file.
  - The marker chips (#22).
  - "For the whole range A..B" (#5).
  - The hotspot deploy count matches the rows, with a test (#8).
- **§4**
  - Windows: Improvements 7 d (CI's stages included), wit_actions 14 d, Discover 30 d (#27, #28).
  - A range's expected value is the midpoint × confidence; the built-in agent confidence cap (#28).
  - Cross-tab flags never double count (#31).
  - The Keep source (#29).
  - **The answer shape**, with stable ids, rule, rankWhy and act (#33).
  - **open {tool, args}** and **page {view, pic, metric, item}**, with toHash widened, plus a contract test (#32).
  - evidence.
  - **Size**: the top 5 in full, the rest compact, `more`, and a test of ≤ 8192 bytes on the large sim (#35).
  - **Privacy**: no evidence, snippet or authors; asks as a tidied command or a ≤ 160-character masked excerpt; Coach by prompt id; plus a test (#34).
  - **One ranking for agents**: wit_overview, `wit ask`, mcp.ts instructions, UI-5 and UI-22 (#36).
  - **What changed since you looked** (#37).
  - Cards: effort · undo, Evidence, Apply…, inferred impact (#1, #13, #15).
  - Also flagged is an h2 with h3 items (#19).
  - All of it filters by evidence tab; index links are ascending (#1).
  - Rule 3 is "at HEAD" (#24).
  - **Reading inputs**: fixed keys, the WARM_INPUTS additions, a bench:sim gate (#30).
  - Honest states for calm (#6), and the phone's top 5, Keep line and index (#10).
- **§5**
  - The dollars-only chip, the popover title, one Hybrid line per window (#2).
  - + explained in text; the `.sr` sentence with "or more" (#21).
  - The phone sheet and focus handling (#20).
  - first_seen and the daily closed totals in a KEPT table, a VERSION-raise test, and "from <date>" labels (#25).
  - Reads are a floor; "at least ≈$18.44"; **exact read counting as an open choice for the user** (#11).
  - Tests extended.
- **§6**
  - Hybrid's inline figure buttons added to the controls list, with aria-controls and aria-describedby (#23).
  - SNAP-3 drops the ask text unless --with-prompts is given (#34).
  - View switchers as nav, with a grep test (#18).
- **§7:** the popover's 360 px sheet board.
- **§8:** sim seeds for the new reconciliations: the hotspot count, coverage below 100%, 7-day vs 30-day CI, and a keep: tool in range. Slice 1's tests add the midpoint, a single source per item, and the open, size and privacy contracts.

The repo's CLAUDE.md rules (npm run verify, TDD, reviewers) cover production code in token-optimizer. Only scratchpad mockups and the plan changed, so they were not run.
