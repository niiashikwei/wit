// The one data set: acme-api on 22 Dec 2026 at 22:14, range Last 30 days (23 Nov – 22 Dec). Every board
// reads its figures from here, so the same item has the same value everywhere and totals are sums.
//
// Derivations (checked by check() below), from Wit's own formulas:
// - Hooks ran 3,219 times: router 1,284 + practice-rules 1,284 + coverage-gate.sh 262 + session-start.sh 88 + notify.sh 301.
// - Agents ran 235 times: practice-tests 38 + practice-design 31 + practice-requirements 29 + scout 64 + implementer 22 + Explore 51.
// - Improvements' value: minutes/week × 4.33 ÷ 60 × $100/h (the default rate); an improvement's value is a point.
//   ci-e2e (ciCandidates, which reads ciView(db, "7d")): e2e is 222 min/week of CI's critical path in the last 7 days; a typical
//     fix takes back a third = 74 min/week → $534, priced as your time only if you wait on each run; confidence: ciCandidates
//     hard-codes techniqueConfidence(0, 0) (backlog.ts:74; no trial links to a technique), so odds unknown, counted as 50% → $267. Delivery's 30-day bars show e2e at 198 min/week, rising.
//   slow-hook coverage-gate.sh: 61 runs/week × (p50 35.5 s − the 1 s PreToolUse budget ÷ 2) = 35.6 → 36 min/week (rounded)
//     → $260; no rule sets a confidence, so 0.5 (unknown) → $130.
// - Actions in usd are per week over their own 14-day window: "Run Explore on Haiku" $16–$28/week × 4.33 = $69–$121 a month.
//   A built-in agent's confidence is min(0.9, over/runs) × 0.8 (actions.ts), at most 0.72. A range's expected value is
//   (low + high) ÷ 2 × confidence: (69 + 121) ÷ 2 × 0.72 = $68 (tokens).
// - briefing.valueUsdMonth = 267 + 130 + 68 = $465 (3 priced changes): $397 of your time + $68 of tokens.
// - The unused-skills improvement (a fixed 5 min/week, not measured) and Discover's remove:unused-skills are one item, shown
//   once as the Drop, unpriced; so minutes a week stay 74 + 36 = 110.
// - Deploys: 4 + 5 + 3 + 5 + 1 = 18 in 30 days (4.2/week); 2 needed a fix (11%); cost $412.80 ÷ 18 = $22.93 each.
// - Machine's commands (foreground Bash calls, commandKind test or build): test 181 + build 33 = 214 runs; failed 35 + 4 = 39 (18%).
//   Code › Delivery's Local pipeline is a different set (localPipeline: background commands grouped by step name, at most 12 steps,
//   stopped runs counted apart): 52 + 41 + 18 + 14 + 12 + 9 = 146 runs; failed 17 (12%); stopped 4. The two are never summed or equated.
// - Effort labels: effortLabel(effortHours) rounds up onto Discover's EFFORTS buckets (a minute 0.02 h, an hour 1, a day 8,
//   days 24), "up to" unless exact; undo text from UNDO_BY_AREA (Improvement.area), a Discover switching's undo, or the action's own.
// - Health 69 = 100 × (Plan 1 + Code ½ + Review 1 + Test 1 + Build & CI 0 + Deploy ½ + Operate 1 + AI efficiency ½) ÷ 8; calm (CI passes) 81.
export const RATE = 100;
export const D = {
  project: "acme-api", now: "22 Dec 2026, 22:14", range: "Last 30 days", rangeSpan: "23 Nov – 22 Dec 2026",
  hookRuns: "3,219", hookP95: "31 s", agentRuns: "235", health: 69, healthCalm: 81, valueMonth: "≈$465", priced: 3, changes: 6,
  timeMonth: 397, tokensMonth: 68, minutesWeek: 110,
};
export const HOOKS = [["router", 1284], ["practice-rules", 1284], ["coverage-gate.sh", 262], ["session-start.sh", 88], ["notify.sh", 301]];
export const AGENTS = [["practice-tests", 38], ["practice-design", 31], ["practice-requirements", 29], ["scout", 64], ["implementer", 22], ["Explore", 51]];
/** Health's eight stages (wit_health) and their bands; a stage → the page that explains it. */
export const STAGES = [["Plan", "good"], ["Code", "warn"], ["Review", "good"], ["Test", "good"], ["Build & CI", "bad"], ["Deploy", "warn"], ["Operate", "good"], ["AI efficiency", "warn"]];
export const healthOf = (st) => Math.round((100 * st.reduce((s, [, b]) => s + (b === "good" ? 1 : b === "warn" ? 0.5 : 0), 0)) / st.length);
/** Practices › Machine's commands: foreground Bash calls that Wit's commandKind sorts into test or build (resources.ts:217). */
export const CMDS = [["Test commands", "2.4 min", "3.1 min", 181, 35], ["Build commands", "48 s", "1.1 min", 33, 4]];
/** Code › Delivery's Local pipeline as localPipeline returns it (flow.ts): background commands grouped by step name, runs, failed and
 * stopped (a stopped run is neither passed nor failed). Not Machine's runs. */
export const PIPELINE = { steps: [["npm test", 52, 7, 1], ["npm run lint", 41, 4, 0], ["npm run build", 18, 2, 0], ["npm run sim", 14, 1, 1], ["npm run test:e2e", 12, 2, 2], ["ship.sh merge", 9, 1, 0]], lostH: 0.9 };
/** Discover's EFFORTS buckets (judge.ts:82) and briefing.ts' effortLabel: round up onto a bucket, "up to" unless exact. */
export const EFFORTS = [["a minute", 0.02], ["an hour", 1], ["a day", 8], ["days", 24]];
export const effortLabel = (h) => { const [l, eh] = EFFORTS.find(([, x]) => x >= h - 1e-9) ?? EFFORTS[3]; return eh === h ? l : `up to ${l}`; };
/** briefing.ts' UNDO_BY_AREA, keyed by Improvement.area. */
export const UNDO_BY_AREA = { hook: "revert the hook", flow: "revert the CI config", skill: "restore the skill from git", agent: "restore the agent file", tokens: "set it back", setup: "revert the settings file", tool: "remove the tool entry" };
/** HEAD is the newest of 3 commits waiting behind the failed CI run at c4e91a2. */
export const WAITING = [["f90c6d1", "22 Dec 22:05", "docs: webhook retry notes"], ["e58b2c4", "22 Dec 21:12", "test: retry backoff cases"], ["d3a7f19", "22 Dec 20:30", "fix: jitter between retries"]];
/** Every commit with a marker on History's strip, v3.14.0..HEAD (5 deploys, 2 failed CI runs on main, 3 waiting). */
export const MARKED = [
  ...WAITING.map(([sha, when, msg]) => [sha, when, msg, ["run", "waiting · behind failed CI"], "waiting"]),
  ["c4e91a2", "22 Dec 20:08", "feat: retry billing webhooks", ["bad", "CI failed · first after b71f09d"], "ci"],
  ["7e1c0aa", "22 Dec 11:20", "release v3.14.4", ["good", "deploy"], "deploy"],
  ["5b0e9c3", "19 Dec 16:30", "release v3.14.3", ["good", "deploy"], "deploy"],
  ["2d61f7a", "18 Dec 15:00", "release v3.14.2", ["good", "deploy"], "deploy"],
  ["1c7b4e8", "17 Dec 02:10", "release v3.14.1 (ships 9f2d1e0, the fix for v3.14.0)", ["good", "deploy · the fix"], "deploy"],
  ["a6f3d22", "16 Dec 23:30", "chore: bump node to 22", ["bad", "CI failed"], "ci"],
  ["4a88b13", "16 Dec 22:40", "release v3.14.0", ["bad", "deploy · needed a fix"], "deploy"],
];
export const RANGE_COMMITS = 64; // v3.14.0..HEAD (6 days)
export const COMMITS_30D = 262; // the 30-day window: coverage-gate.sh ran once per commit

/** wit_briefing's ranked items. Tier 1 in rule order; tier 2 priced by expected $/month; then unpriced: banded (bad, warn), then by confidence. */
export const BRIEF = [
  { id: "waiting", short: "a session waits on you", tier: 1, kind: "Waiting on you", title: "“billing retries” asks to run npm run db:migrate", why: "The session asked at 22:00 and has done nothing since; its work is stopped until you answer.", home: "Overview › Right now", tab: "Overview", etab: "Overview", href: "#overview?focus=status", open: "Open the session", impact: ["14 min", "session stopped", "since 22:00 · fix/billing-retries"], rule: "Rule 1 of 5: something waits on you (wit_status)",
    drill: { bullets: ["“billing retries” (fix/billing-retries) asked at 22:00 to run npm run db:migrate and has done nothing since.", "3 other sessions are working; none of them waits on this one."], how: "Open the session and answer: allow the migration, or say no and tell it what to do instead.", undoHow: "A no can be changed by answering again; the migration has its own down step.", acts: ["open"] } },
  { id: "cimain", short: "CI on main fails", tier: 1, kind: "Failing on main", title: "CI on main fails: the integration job", why: "The CI workflow's push runs on main have failed since c4e91a2 “feat: retry billing webhooks”, the first failure after the last green run (b71f09d). 3 tests fail locally at c4e91a2.", home: "Code › Delivery", tab: "Code", etab: "Code", href: "#code?pic=delivery&focus=ci.main", open: "Open in Code › Delivery", impact: ["2 h", "a release now would ship a failing build", "3 commits waiting since c4e91a2"], inferred: true, rule: "Rule 2 of 5: the newest push run on the main branch failed, per workflow",
    drill: { bullets: ["The CI workflow's push runs on main: last green at b71f09d, failing since c4e91a2 “feat: retry billing webhooks” (22 Dec 20:08).", "Its integration job fails, and 3 tests fail locally at c4e91a2.", "3 commits wait behind it, up to HEAD f90c6d1."], how: "Run the 3 failing tests at c4e91a2 and fix them, or revert c4e91a2; CI on main runs again on the next push.", undoHow: "A revert is a commit of its own: revert the revert to bring the change back.", acts: ["open"] } },
  { id: "e2e", short: "Shorten CI's e2e stage", tier: 2, kind: "Fix", title: "Shorten the e2e stage of CI", why: "In the last 7 days e2e took 222 min a week of CI's critical path, on all branches, and it is rising; a typical fix takes back about a third, 74 min a week.", home: "Improvements › Next", tab: "Improvements", etab: "Code", href: "#improvements?pic=next&item=ci-e2e", open: "Open in Improvements › Next", worth: "$534", conf: 0.5, confUnknown: true, ev: 267, time: true, wait: "if you wait on each run", basis: "74 min/week × 4.33 ÷ 60 × $100/h (default), if you wait on each run · odds unknown, counted as 50% · CI over the last 7 days (Improvements' rules)", worked: "222 min a week on the critical path in the last 7 days ÷ 3 (a typical fix takes back about a third) = 74 min a week; 74 × 4.33 weeks ÷ 60 × $100 = <b>$534 a month</b>, counted as your time if you wait on each run (a point: an improvement has no range)", confWhy: "odds unknown, counted as 50%", inputs: "Improvements' CI-stage rule, from CI's critical path over the last 7 days · 74 min a week · confidence 0.5", effortHours: 2, area: "flow", evidence: ["Code › Delivery", "#code?pic=delivery&focus=ci.criticalPath"],
    drill: { bullets: ["e2e took 222 min a week of CI's critical path in the last 7 days, on all branches, and it is rising (198 a week averaged over 30 days).", "It is the slowest of CI's 4 stages; build, unit and lint take 110, 92 and 62 min a week over 30 days.", "It counts as your time only if you wait on each run, and the odds are unknown, counted as 50%."], how: "Split the e2e suite across parallel jobs, or run it only on the paths it covers. Wit then compares CI's critical path before and since (Trials) and says keep, revert or inconclusive.", undoHow: "Revert the CI config.", acts: ["trial"] } },
  { id: "covgate", short: "Make coverage-gate.sh faster", tier: 2, kind: "Fix", title: "Make coverage-gate.sh faster", why: "It runs the unit suite on each commit: p50 35.5 s against the 1 s budget for a PreToolUse hook, × 61 runs a week = 36 min a week waiting.", home: "Improvements › Next", tab: "Improvements", etab: "Practices", href: "#improvements?pic=next&item=slow-hook-coverage-gate.sh", open: "Open in Improvements › Next", worth: "$260", conf: 0.5, confUnknown: true, ev: 130, time: true, target: "if its p50 falls to 0.5 s, half its 1 s budget (the rule's target)", basis: "36 min/week × 4.33 ÷ 60 × $100/h (default), if its p50 falls to 0.5 s, half its 1 s budget (the rule's target) · odds unknown, counted as 50% · hooks over the last 7 days", worked: "61 runs a week × (p50 35.5 s − half its 1 s budget) = 36 min a week, if its p50 falls to 0.5 s, half its 1 s budget (the rule's target); 36 × 4.33 weeks ÷ 60 × $100 = <b>$260 a month</b> (a point: an improvement has no range)", confWhy: "the slow-hook rule sets no confidence, so the odds are unknown and counted as 50%", inputs: "Improvements' slow-hook rule, over the last 7 days · 36 min a week · no confidence (0.5)", effortHours: 2, area: "hook", evidence: ["Practices › Tools", "#practices?pic=tools&item=coverage-gate.sh"],
    drill: { bullets: ["coverage-gate.sh runs the unit suite on every git commit: p50 35.5 s, p95 41 s, against the 1 s budget for a PreToolUse hook.", "It runs 61 times a week; in 30 days it blocked 9 commits, and 2 were worked around.", "The $260 assumes its p50 falls to 0.5 s, half its 1 s budget (the rule's target), which takes back almost all of its 2.6 h of waiting in 30 days."], how: "Run only the tests the commit touches, or move the gate to pre-push. A trial compares hook waiting before and since.", undoHow: "Revert the hook.", acts: ["trial"] } },
  { id: "explore", short: "Run Explore on Haiku", tier: 2, kind: "Action", title: "Run Explore on Haiku", why: "In the last 14 days Explore ran 24 times, 22 of them on Opus for searching and reading; Haiku fits that work.", home: "Improvements › Next", tab: "Improvements", etab: "Practices", href: "#improvements?pic=next&item=action:route-explore", open: "Open in Improvements › Next", worth: "$69–$121", conf: 0.72, ev: 68, basis: "$16–$28/week of tokens (the action's own estimate, last 14 days) × 4.33 = $69–$121; midpoint $95 × 72% sure", effortHours: 0.1, undo: "undo any time (Apply's own undo)", apply: true, evidence: ["Practices › Tools", "#practices?pic=tools&item=Explore"],
    drill: { bullets: ["In the last 14 days Explore ran 24 times, 22 of them on Opus, for searching and reading.", "scout does the same work on Haiku, and Wit's model fit says it fits."], how: "Apply sets Explore's model to Haiku in .claude/settings.json.", undoHow: "Apply's own undo restores the setting, any time.", acts: ["apply"] } },
  { id: "hotspot", short: "billing/webhooks.ts, CRAP 48", tier: 2, kind: "Hotspot", title: "billing/webhooks.ts is the riskiest file to change", why: "CRAP 48 (risky at 30 or more): it changed in 9 of the 18 deploys in 30 days, both deploys that needed a fix touched it, and its tests cover 61% of its branches.", home: "Code › Map", tab: "Code", etab: "Code", href: "#code?pic=map&focus=billing/webhooks.ts", open: "Open in Code › Map", band: "bad", unpriced: ["Not priced", "no dollar estimate yet", "ranked by band"], flag: "CRAP 48, risky at 30 or more; in both deploys that needed a fix",
    drill: { bullets: ["CRAP 48 (risky at 30 or more): its tests cover 61% of its branches.", "It changed in 9 of the 18 deploys in 30 days, both deploys that needed a fix among them."], how: "Cover its untested branches first, then split its largest function; either lowers the CRAP score.", undoHow: "Nothing to undo: tests and a split are ordinary commits.", acts: ["open"] } },
  { id: "cfr", short: "Change failure rate 11%", tier: 2, kind: "Delivery", title: "Change failure rate 11%: 2 of 18 deploys needed a fix", why: "v3.11.2 (3 Dec) and v3.14.0 (16 Dec) each needed a hotfix; restoring took 6.5 h and 3.5 h.", home: "Code › Delivery", tab: "Code", etab: "Code", href: "#code?pic=delivery&metric=dora.changeFailureRate", open: "Open in Code › Delivery", band: "warn", unpriced: ["Not priced", "no dollar estimate yet", "ranked by band"], flag: "2 of 18 deploys needed a fix; restoring took 6.5 h and 3.5 h",
    drill: { bullets: ["v3.11.2 (3 Dec) and v3.14.0 (16 Dec) each needed a hotfix.", "Restoring took 6.5 h and 3.5 h, to the deploy that shipped each fix."], how: "Open Delivery for the two deploys and what fixed them.", undoHow: "", acts: ["open"] } },
  { id: "costup", short: "Spend is rising", tier: 2, kind: "Cost", title: "Spend is rising: ≈$412.80 in 30 days", why: "Up ≈$63 (18%) on the 30 days before. Separately, model fit finds ≈$55 avoidable in the last 14 days, most of it Explore on Opus (already ranked as its own item).", home: "Cost", tab: "Cost", etab: "Cost", href: "#cost?metric=cost.estimated", open: "Open in Cost", band: "warn", unpriced: ["Not priced", "a rise is not a saving", "ranked by band"], flag: (list) => `up ≈$63 (18%) on the 30 days before; model fit finds ≈$55 avoidable in 14 days, of which Explore is #${rankOf("explore", list)}` },
  { id: "drop", short: "Remove changelog-writer", tier: 2, kind: "Drop", title: "Remove the unused changelog-writer skill", why: "Not loaded once in 30 days, yet its description rides in every session's context.", home: "Improvements › Next", tab: "Improvements", etab: "Practices", href: "#improvements?pic=next&item=remove:unused-skills", open: "Open in Improvements › Next", grade: "A", gradeWord: "measured here", conf: 0.9, effort: "a minute", undo: "restore from git", unpriced: ["Not priced", "removals aren't valued yet", "ranked by grade"], evidence: ["Practices › Tools", "#practices?pic=tools&item=changelog-writer"] },
  { id: "coach", short: "Add success checks", tier: 2, kind: "Action", title: "Add a success check to bug-fix prompts", why: "Your bug-fix prompts name a check 38% of the time; the ones that do are corrected half as often.", home: "Improvements › Next", tab: "Improvements", etab: "Coach", href: "#improvements?pic=next&item=action:success-check", open: "Open in Improvements › Next", points: "+6 prompt score", conf: 0.7, effortHours: 0.02, undo: "nothing to undo", unpriced: ["+6 prompt score", "points, not dollars", "ranked by confidence"], evidence: ["Coach", "#coach?metric=coach.successChecks"] },
  { id: "lsp", short: "Try a TS language server", tier: 2, kind: "Try", title: "Try the TypeScript language server", why: "Claude read 1,140 files this month to find where things are defined; a language server answers that directly.", home: "Improvements › Next", tab: "Improvements", etab: "Improvements", href: "#improvements?pic=next&item=try:typescript-language-server", open: "Open in Improvements › Next", grade: "C", gradeWord: "widely used", conf: 0.4, effort: "a minute", undo: "remove one MCP entry", unpriced: ["Value unknown", "until trialled", "ranked by grade"], evidence: ["Improvements › Catalogue", "#improvements?pic=catalogue&need=language-server"] },
];
// Effort and undo, as briefing.ts gives them: effortLabel(effortHours) for improvements and actions, UNDO_BY_AREA for a Fix.
for (const b of BRIEF) {
  if (b.effortHours) b.effort = effortLabel(b.effortHours);
  if (b.area && !b.undo) b.undo = UNDO_BY_AREA[b.area];
}
/** Keep rows change nothing, so they are not changes: shown apart as already earning, never summed. Only Discover's keep: (a tool
 * that arrived in the range, whatChanged) makes one, always graded B by before-and-since. A practice is not a Discover tool, so
 * TDD's saving is its own Practices line, in your time: two bases, never added. */
export const KEEP = { id: "keep-context7", kind: "Keep", title: "Keep the context7 MCP", why: "Since it arrived on 26 Nov, docs lookups take 1 call instead of 4; last used 20 Dec.", tool: "context7", windowDays: 30, worth: "$57", conf: 0.7, grade: "B", gradeWord: "weaker evidence (before vs since)", ev: 40, href: "#improvements?pic=next&item=keep:context7", basis: "$57/month of tokens (fewer lookup turns), before vs since × B (0.7)" };
/** The Keep line, in the same words everywhere; and TDD's saving as its own Practices line. */
/** MCP tools' last use (Practices › Tools' MCP table, Wit's usage check). A Keep tool's last use must fall inside its window. */
export const MCP_LAST = { context7: ["20 Dec", 2], playwright: ["22 Dec", 0], wit: ["22 Dec", 0] };
export const keepText = "Already earning ≈$40/month in tokens: keep the context7 MCP (B · weaker evidence, before vs since)";
export const practiceSaveText = "TDD saved ≈$112 of your time in 30 days";
export const rankOf = (id, list = BRIEF) => list.findIndex((b) => b.id === id) + 1;
export const pct = (c) => `${Math.round(c * 100)}%`;
/** “odds unknown, counted as 50%” or “72% sure”. */
export const oddsText = (it) => (it.confUnknown ? `odds unknown, counted as ${pct(it.conf)}` : `${pct(it.conf)} sure`);
/** “worth $534 if it works · odds unknown, counted as 50%” — the unweighted value, always labelled, beside the expected one. */
export const worthLine = (it) => `worth ${it.worth} if it works · ${oddsText(it)}`;
export const sureText = (it) => (it.grade ? `${pct(it.conf)} sure · ${it.grade}, ${it.gradeWord}` : oddsText(it));
/** A flagged item's one-line impact (it may name another item's rank in this list). */
export const flagText = (b, list = BRIEF) => (typeof b.flag === "function" ? b.flag(list) : b.flag);
/** Effort and undo, as Next shows them. */
export const effortText = (it) => (it.effort ? `${it.effort[0].toUpperCase()}${it.effort.slice(1)} · ${it.undo}` : "");
export const priced = BRIEF.filter((b) => b.ev);
export const valueSum = priced.reduce((s, b) => s + b.ev, 0);
/** “Also flagged, not priced”: the worst banded unpriced items, one per source page, that aren't already cards (at most 3). */
export const flaggedOf = (list, shown) => {
  const seen = new Set();
  return list.filter((b) => b.band && b.unpriced && !shown.includes(b)).filter((b) => (seen.has(b.home) ? false : seen.add(b.home))).slice(0, 3);
};
export const FLAGGED_ALL = BRIEF.filter((b) => b.band && b.unpriced);
/** “Code 2 · Cost 1” */
export const flagSplit = (items = FLAGGED_ALL) => [...new Set(items.map((b) => b.tab))].map((t) => `${t} ${items.filter((b) => b.tab === t).length}`).join(" · ");

/** One line per tab, its worst band, the briefing items whose evidence is on that tab (ascending), and what it flags but doesn't rank. */
export const INDEX = [
  ["Code", "bad", "CI on main fails at c4e91a2 (the integration job); e2e is the slowest CI stage, and rising; billing/webhooks.ts is the riskiest file to change (CRAP 48); change failure rate 11%.", ["cimain", "e2e", "hotspot", "cfr"]],
  ["Cost", "warn", "Spend is rising: ≈$412.80 in 30 days, up ≈$63; model fit finds ≈$55 avoidable in 14 days.", ["costup"]],
  ["Practices", "warn", "6 practices on; 3 tools need a look: coverage-gate.sh holds each commit up to 41 s, Explore runs on Opus, practice-requirements missed 3 tasks; changelog-writer is unused.", ["covgate", "explore", "drop"],
    [["the testing pyramid, off since 2 Dec: turning a practice on has no value estimate yet", "#practices?pic=cards&item=pyramid"], ["practice-requirements missed 3 tasks; a missed run has no value estimate yet", "#practices?pic=tools&item=practice-requirements&focus=missed"]],
    // Every warned thing the line names is ranked (an id) or has a not-ranked reason (its index in the reasons).
    [["coverage-gate.sh", "covgate"], ["Explore", "explore"], ["practice-requirements", 1], ["changelog-writer", "drop"]]],
  ["Coach", "warn", "Prompt score 68, developing; your weakest skill is success checks (52).", ["coach"]],
  ["Improvements", "warn", "6 changes; the 3 priced are worth ≈$465/month expected. 1 trial, day 4 of 14; the language server is worth a trial.", ["lsp"]],
  ["Glossary", "none", "156 figures, each with its formula and where it comes from.", []],
];
/** All of it's source filter counts items by the tab their evidence is on (where Evidence opens), so it agrees with the index. */
export const SOURCES = (list = BRIEF) => ["Code", "Practices", "Cost", "Coach", "Overview", "Improvements"].map((t) => [t, list.filter((b) => b.etab === t).length]).filter(([, n]) => n);
/** The deploys: the newest five in detail, with every file each touched that has a CRAP score (one score per file). */
export const CRAP = { "invoice.ts": 26, "export/csv.ts": 22, "stripe.ts": 4, "billing/webhooks.ts": 48, "billing/plans.ts": 12, "export/format.ts": 9 };
export const DEPLOYS = [
  { when: "22 Dec 11:20", v: "v3.14.4", prev: "v3.14.3", what: "fix: round invoice totals per line", ai: 0, files: 3, touched: ["invoice.ts"], cov: "100%", lead: "6.1 h", result: ["good", "ok"] },
  { when: "19 Dec 16:30", v: "v3.14.3", prev: "v3.14.2", what: "feat: export invoices as CSV", ai: 1, files: 14, touched: ["export/csv.ts", "export/format.ts"], cov: "92%", lead: "2.4 d", result: ["good", "ok"] },
  { when: "18 Dec 15:00", v: "v3.14.2", prev: "v3.14.1", what: "chore: bump stripe sdk", ai: 0, files: 2, touched: ["stripe.ts"], cov: "100%", lead: "9.0 h", result: ["good", "ok"] },
  { when: "17 Dec 02:10", v: "v3.14.1", prev: "v3.14.0", what: "fix: null customer on invoice", ai: 0, files: 1, touched: ["invoice.ts"], cov: "100%", lead: "2.9 h", result: ["good", "ok · the fix for v3.14.0"] },
  { when: "16 Dec 22:40", v: "v3.14.0", prev: "v3.13.4", what: "feat: billing endpoint", ai: 1, files: 23, touched: ["billing/webhooks.ts", "billing/plans.ts", "invoice.ts"], cov: "74%", lead: "1.9 d", result: ["bad", "needed a fix"], fix: "9f2d1e0" },
];
export const worstOf = (d) => d.touched.map((f) => [CRAP[f], f]).sort((a, b) => b[0] - a[0])[0];
/** The hotspot: in the range's deploys (History's top finding) and in 30 days (the briefing). The 13 older deploys touched it 8 times. */
export const HOT = { file: "billing/webhooks.ts", inRange: DEPLOYS.filter((d) => d.touched.includes("billing/webhooks.ts")).length, olderTouches: 8, deploys30: 18 };
/** Line coverage today (the latest report, HEAD): below 100%, since changed lines in v3.14.3 and v3.14.0 are not all covered. */
export const COVERAGE = { lines: "96.8%", branches: "93.1%", tests: "418 → 419" };
export const HEAD = "f90c6d1";
/** The latest test report's commit (report_commits.mapped_sha). Guardrails say "at <sha>", and HEAD only when the two match. */
export const REPORT_SHA = "f90c6d1";
export const atReport = () => (REPORT_SHA === HEAD ? `${REPORT_SHA}, the latest report (HEAD)` : `${REPORT_SHA}, the latest report`);
/** The 4 guardrail results guardrails() returns when wit_briefing passes HEAD's diff: coverage (2), count, not weakened (one result). */
export const GUARDS = [["Lines covered never drop", "coverage.lines", "96.8% → 96.8%"], ["Branches covered never drop", "coverage.branches", "93.1% → 93.1%"], ["No test lost", "tests.count", "418 → 419 (declared duplicates: 0)"], ["Tests not weakened", "tests.not-weakened", "no skip, only or removed assertion in HEAD's diff"]];
/** What changed since you last looked (localStorage wit-brief-seen:acme-api:30d = {at, items: {id: [tier, expectedUsdMonth, title ≤ 80 chars]}},
 * yesterday 18:40): new items by id; a resolved item is no longer in the briefing, so it is named by its stored title, with no reason. */
export const SEEN = { at: "yesterday 18:40", added: ["waiting", "cimain"], resolved: ["“Make session-start.sh faster”"] };
/** CI's critical path by stage, minutes a week, all branches, over 30 days (Delivery's bars). rankBottlenecks sums every run's critical
 * path, so the stages add up to the mean × runs (15 min average × 33 runs a week = 495), not the median; queue (waiting for a runner) is its own stage. */
export const STAGES_30D = [["e2e", 198, "rising"], ["build", 110, "flat"], ["unit", 92, "falling"], ["lint", 62, "flat"], ["queue", 33, "flat"]];
export const CI_WEEK = STAGES_30D.reduce((t, [, m]) => t + m, 0);
/** Practices: what each practice's own tools cost in waiting, from process.hookWait.byHook (quality.ts: each call's wait goes to its
 * longest hook; SessionStart and PostToolUse hooks aren't counted as waits), in hours over 30 days, at $100/h. Research first's only hook,
 * session-start.sh, is a SessionStart hook, so it has no waiting. */
export const TOOL_WAIT = { coverage: 2.6, research: 0 };
/** Practices' gain over the page's range (practicesReport from/to): task time saved (gain.minutes, a range of task-duration difference,
 * Claude's wall time) × 16 tasks, midpoint × your rate; its tokens (gain.usd) shown apart. TDD 54–80 min → 67 → $112; coverage 14–28 → 21 → $35. */
export const GAIN = { tdd: { lo: 54, hi: 80, usd: 112, tokens: "$9.80" }, coverage: { lo: 14, hi: 28, usd: 35, tokens: "$3.10" } };
export const GAINED = GAIN.tdd.usd + GAIN.coverage.usd, SPENT = Math.round(TOOL_WAIT.coverage * RATE) + Math.round(TOOL_WAIT.research * RATE);

// ---------- Practices › By practice: the toggle panel (2.16 §8 slice 4, on 2.11.2's holdout) ----------
export const PRACTICE_NAMES = {
  router: "Model router", tdd: "TDD", coverage: "100% coverage, every requirement and path", pyramid: "Healthy testing pyramid", solid: "SOLID design",
  requirements: "Requirements fully met", research: "Research first", plan: "Plan first, then clarify", mockup: "Playable mockup before UI work", parallel: "Parallelise non-conflicting work",
};
/** The 6 practices on (Practices › By practice: "6 of 10 are on"). */
export const PRACTICES_ON = ["router", "tdd", "coverage", "solid", "requirements", "research"];
/** 2.11.2's holdout: one session in HOLDOUT_EVERY, and one subagent run in HOLDOUT_EVERY per (agent_id, practice), runs without the
 * practice; a unit's verdict needs NEED without. A subagent run whose delegation prompt carried the rule is `prompted` and left out of
 * "without" (counted on the card). The pill shows the first verdict reached and names its unit. Plan, mockup and parallel are measured on
 * sessions only; SOLID keeps its judged sample (its sessions are the judged ones). [with, without, prompted]. */
export const HOLDOUT_EVERY = 5, NEED = 8;
export const UNITS = {
  tdd: { sessions: [35, 9], runs: [41, 7, 2], first: "sessions", verdict: "Helping", claudeMd: true },
  coverage: { sessions: [36, 8], runs: [41, 6, 3], first: "sessions", verdict: "Helping, but its tools cost more than it saves" },
  requirements: { sessions: [14, 3], runs: [37, 9, 4], first: "runs", verdict: "Helping" },
  solid: { sessions: [5, 1], runs: null, first: null, judged: true },
};
/** Claude Code's sessions on acme-api in 30 days (Practices › Products). A practice that has been off needs NEED × HOLDOUT_EVERY sessions. */
export const SESSIONS_30D = 212;
export const daysToVerdict = () => Math.round((NEED * HOLDOUT_EVERY) / (SESSIONS_30D / 30));
/** Switching 100% coverage off, if the next 30 days run as the last 30 (its sessions): coverage-gate.sh's waiting (if it is switched off
 * too) comes back, its task time saved goes, and rework rises from 9% to 17% of tasks corrected (with it vs without it). */
export const COV_OFF = {
  waitUsd: Math.round(TOOL_WAIT.coverage * RATE), lostUsd: GAIN.coverage.usd, tokens: GAIN.coverage.tokens, rework: [9, 17],
  get net() { return this.waitUsd - this.lostUsd; },
  // Practices' gain in 30 days, net (the By practice tile), now and with coverage off: TDD's gain stays, coverage-gate.sh's waiting goes.
  pageNow: GAINED - SPENT, get pageAfter() { return GAINED - this.lostUsd - (SPENT - this.waitUsd); },
};
/** The one table the toggle panel reads: where practices overlap. Shown when you switch any practice in `with` (and, for an entry with a
 * `lead`, only when switching the lead, or switching another of them on). `off`/`on` say what that switch does to the others, by the
 * practice switched (a function gets the practices on). */
const namesOf = (ids) => ids.map((i) => PRACTICE_NAMES[i]).join(" and ");
export const OVERLAPS = [
  { id: "reviewer", with: ["tdd", "coverage", "pyramid"], tool: "practice-tests", kind: "Share a reviewer",
    how: "TDD, 100% coverage and the testing pyramid share one reviewer, practice-tests.",
    off: (p, on) => { const rest = ["tdd", "coverage", "pyramid"].filter((x) => x !== p && on.includes(x)); return rest.length ? `practice-tests keeps running for ${namesOf(rest)}; it stops only when all three are off.` : "practice-tests stops: all three would be off."; },
    on: (p, on) => { const rest = ["tdd", "coverage", "pyramid"].filter((x) => x !== p && on.includes(x)); return rest.length ? `practice-tests already runs for ${namesOf(rest)}; it checks this too, in the same run.` : "practice-tests starts running: none of the three is on now."; } },
  { id: "gate", with: ["coverage"], tool: "coverage-gate.sh", kind: "Where the waiting comes from",
    how: "100% coverage is where coverage-gate.sh's waiting comes from: this project's hook (matched by name) holds each commit up to 41 s, ≈2.6 h in 30 days.",
    off: () => "Its waiting stops only if coverage-gate.sh is switched off too (it lives in .claude/settings.json); otherwise it keeps holding each commit.",
    on: () => "coverage-gate.sh holds each commit again: ≈2.6 h of waiting in 30 days at its p95 of 41 s." },
  { id: "per-req", with: ["requirements", "coverage"], tool: "practice-requirements", kind: "Ask for the same thing",
    how: "Both ask for a test for every requirement; Requirements adds its own reviewer, practice-requirements.",
    off: (p) => (p === "coverage" ? "Requirements fully met still asks for a test for every requirement, and practice-requirements checks it. What goes is the gate on every line and branch." : "100% coverage still asks for a test for every requirement; what goes is practice-requirements' check that each one is captured and implemented."),
    on: (p) => (p === "coverage" ? "Requirements fully met already asks for a test per requirement; this adds every line and branch." : "100% coverage already asks for a test per requirement; this adds practice-requirements' check that each is captured and implemented.") },
  { id: "approval", with: ["plan", "mockup"], kind: "Both stop for approval",
    how: "Plan first and Mockup both stop for your approval, so UI work asks once, with the mockup.",
    off: (p) => `Work stops for approval only where ${p === "plan" ? "Mockup" : "Plan first"} asks.`,
    on: (p, on) => (p === "plan" ? `${on.includes("mockup") ? "Mockup is on, so UI work asks once, with the mockup; other work asks for the plan." : "Mockup is off, so each task stops once, for the plan. With Mockup on too, UI work still asks once, with the mockup."}` : "Plan first's stop and the mockup's become one for UI work: it asks once, with the mockup.") },
  { id: "autonomy", with: ["plan"], against: "Long autonomous goals and delegated builders", kind: "Pulls against",
    how: "Plan first stops to ask; a long autonomous goal or a delegated builder can't. Since 2.11.2 subagents are told “the main thread approved the plan”.",
    off: () => "Long goals and delegated builders run without a stop for the plan.",
    on: () => "A long goal you leave running waits on you at its first plan. Delegated builders (implementer, 22 runs in 30 days) don't stop: since 2.11.2 they're told “the main thread approved the plan” and record each decision in their report." },
  { id: "order", with: ["research", "plan"], kind: "Run in order",
    how: "Research first, then Plan first: the plan is written from what research read. Research costs tokens up front.",
    off: (p) => (p === "research" ? "Plans are written from what the main thread already knows; research's tokens up front go." : "Research still runs first; nothing waits for a plan after it."),
    on: (p, on) => (p === "plan" ? (on.includes("research") ? "Research first is on, so each task researches, then plans, then asks you: research's tokens are spent before you see the plan (6.1 research calls before the first edit, against 3.4 without)." : "Research first is off, so the plan is written from what the main thread already knows.") : "Research runs before the plan, and its tokens are spent before you see it.") },
  { id: "judgement", with: ["router", "tdd", "coverage", "pyramid", "solid", "requirements"], lead: "router", kind: "May weaken",
    how: "The model router may send work to a cheaper model, which may weaken the reviewers' judgement (practice-tests, practice-design, practice-requirements).",
    off: () => "The reviewers keep the model you chose; the router's $64.30 of tokens saved in 30 days goes.",
    on: (p) => (p === "router" ? "The router may move the reviewers' work to a cheaper model and weaken their judgement." : "The model router is on: it may weaken this reviewer's judgement.") },
];
/** The entries the panel shows when practice p is switched (dir "off" or "on"). */
export const overlapsFor = (p, dir) => OVERLAPS.filter((o) => o.with.includes(p) && (!o.lead || o.lead === p || dir === "on"));

// Fail the build if a total stops being the sum of its parts.
(function check() {
  const sum = (a) => a.reduce((s, [, n]) => s + n, 0);
  const want = [[sum(HOOKS), 3219], [sum(AGENTS), 235], [valueSum, 465], [priced.length, D.priced], [BRIEF.filter((b) => b.tier === 2 && b.tab === "Improvements").length, D.changes], [4 + 5 + 3 + 5 + 1, 18], [CI_WEEK, 15 * 33],
    [priced.filter((b) => b.time).reduce((s, b) => s + b.ev, 0), D.timeMonth], [priced.filter((b) => !b.time).reduce((s, b) => s + b.ev, 0), D.tokensMonth], [74 + 36, D.minutesWeek],
    // Machine's commands (foreground test and build) and Delivery's Local pipeline (background commands): two sets, each its own total.
    [CMDS.reduce((s, c) => s + c[3], 0), 214], [CMDS.reduce((s, c) => s + c[4], 0), 39], [Math.round((39 / 214) * 100), 18],
    [PIPELINE.steps.reduce((s, c) => s + c[1], 0), 146], [PIPELINE.steps.reduce((s, c) => s + c[2], 0), 17], [PIPELINE.steps.reduce((s, c) => s + c[3], 0), 4], [Math.round((17 / 146) * 100), 12],
    // Exact counting (decided): reads counted from usage deltas + the judges and bench (counted) = 15.87; the rest estimated = 5.36.
    [1462 + 44 + 18 + 63, 1587], [507 + 29, 536], [1587 + 536, 2123],
    // Every window counts the same way: reads + injected + coach + SOLID + bench + scans (cents). 1h 5, 1d 70, 30d 889, since start 2123.
    [4 + 1, 5], [61 + 8 + 1, 70], [735 + 29 + 44 + 18 + 63 + 0, 889], [1969 + 29 + 44 + 18 + 63 + 0, 2123], [1462 + 507, 1969], [889 + 210, 1099], [2123 + 680, 2803],
    // History: the commits table lists every marker on the strip (5 deploys, 2 failed CI runs, 3 waiting).
    [MARKED.filter((m) => m[4] === "deploy").length, 5], [MARKED.filter((m) => m[4] === "ci").length, 2], [MARKED.filter((m) => m[4] === "waiting").length, WAITING.length], [MARKED.length, 10],
    [healthOf(STAGES), D.health], [healthOf(STAGES.map(([n, b]) => [n, n === "Build & CI" ? "good" : b])), D.healthCalm], [FLAGGED_ALL.length, 3],
    // Practices' gain in 30 days, net: gained (TDD + coverage, your time) − spent waiting on their tools (coverage-gate.sh only).
    [GAINED, 147], [SPENT, 260], [Math.round(((GAIN.tdd.lo + GAIN.tdd.hi) / 2) / 60 * RATE), GAIN.tdd.usd], [Math.round(((GAIN.coverage.lo + GAIN.coverage.hi) / 2) / 60 * RATE), GAIN.coverage.usd]];
  for (const [a, b] of want) if (a !== b) throw new Error(`data check: ${a} ≠ ${b}`);
  const r = (m) => Math.round((m * 4.33) / 60 * RATE);
  if (r(74) !== 534 || r(36) !== 260 || Math.round(222 / 3) !== 74 || Math.round((61 * (35.5 - 0.5)) / 60) !== 36) throw new Error("data check: minutes → dollars");
  if (Math.round(534 * 0.5) !== 267 || Math.round(260 * 0.5) !== 130 || Math.round(16 * 4.33) !== 69 || Math.round(28 * 4.33) !== 121 || Math.round(((69 + 121) / 2) * 0.72) !== 68) throw new Error("data check: expected values");
  // A built-in agent's action confidence is min(0.9, over/runs) × 0.8: at most 0.72.
  if (BRIEF.find((b) => b.id === "explore").conf > Math.min(0.9, 22 / 24) * 0.8 + 1e-9) throw new Error("data check: Explore's confidence");
  // All of it's evidence filter: Code 4 · Practices 3 · Cost 1 · Coach 1 · Overview 1 · Improvements 1 = 11, and the index agrees.
  const src = Object.fromEntries(SOURCES());
  if (JSON.stringify(src) !== JSON.stringify({ Code: 4, Practices: 3, Cost: 1, Coach: 1, Overview: 1, Improvements: 1 })) throw new Error(`data check: sources ${JSON.stringify(src)}`);
  for (const [t, , , refs] of INDEX) for (const id of refs) if (BRIEF.find((b) => b.id === id).etab !== t) throw new Error(`data check: index ${t} links ${id}`);
  if (INDEX.reduce((n, r) => n + r[3].length, 0) + src.Overview !== BRIEF.length) throw new Error("data check: the index doesn't cover every item");
  // One item per source: an improvement whose id is in a Discover remove:<id> is shown once, as the Drop.
  const ids = BRIEF.map((b) => b.href.split("item=")[1]).filter(Boolean).map((x) => x.replace(/^remove:/, ""));
  if (new Set(ids).size !== ids.length) throw new Error("data check: an item enters from two sources");
  // History: the hotspot's deploy count is the rows whose files include it; one CRAP score per file.
  if (HOT.inRange !== 1 || HOT.inRange + HOT.olderTouches !== 9) throw new Error("data check: hotspot deploys");
  if (worstOf(DEPLOYS[4])[0] !== 48 || worstOf(DEPLOYS[0])[0] !== worstOf(DEPLOYS[3])[0]) throw new Error("data check: CRAP per file");
  // Changed lines below 100% covered imply a project total below 100%.
  if (DEPLOYS.some((d) => d.cov !== "100%") && parseFloat(COVERAGE.lines) >= 100) throw new Error("data check: coverage");
  // Practices: coverage's tools cost 2.6 h waiting = the coverage-gate improvement's 36 min a week × 4.33.
  if (Math.round((36 * 4.33) / 60 * 10) / 10 !== TOOL_WAIT.coverage) throw new Error("data check: coverage-gate waiting");
  // A Keep tool's last use falls inside its window, and within the last few days (Practices › Tools' MCP table).
  const [, ago] = MCP_LAST[KEEP.tool];
  if (ago > KEEP.windowDays || ago > 7) throw new Error("data check: the Keep tool's last use");
  // Every warned thing an index row names is ranked or has a not-ranked reason.
  for (const [, , , refs, reasons, named] of INDEX) for (const [what, by] of named || []) if (typeof by === "number" ? !reasons[by]?.[0].includes(what) : !refs.includes(by)) throw new Error(`data check: ${what} is neither ranked nor given a reason`);
  // Effort labels round up onto Discover's buckets.
  if (effortLabel(0.1) !== "up to an hour" || effortLabel(2) !== "up to a day" || effortLabel(0.02) !== "a minute") throw new Error("data check: effortLabel");
  for (let i = 1; i < priced.length; i++) if (priced[i].ev > priced[i - 1].ev) throw new Error("data check: tier 2 not ranked by expected value");
  // The toggle panel: switching coverage off undoes its card's net (≈−$225), and the By practice tile goes from −$113 to +$112 (TDD's gain).
  if (COV_OFF.net !== 225 || COV_OFF.net !== -(GAIN.coverage.usd - SPENT) || COV_OFF.pageNow !== -113 || COV_OFF.pageAfter !== GAIN.tdd.usd) throw new Error("data check: switching coverage off");
  if (PRACTICES_ON.length !== 6 || Object.keys(PRACTICE_NAMES).length !== 10) throw new Error("data check: 6 of 10 practices on");
  // The holdout: a unit's verdict needs NEED without; the pill's unit is one that has reached it, and a unit short of it is too early.
  for (const [k, u] of Object.entries(UNITS)) {
    const reached = ["sessions", "runs"].filter((unit) => u[unit] && u[unit][1] >= NEED);
    if (u.first ? !reached.includes(u.first) : reached.length) throw new Error(`data check: ${k}'s pill names a unit without a verdict, or none when one is reached`);
    // About 1 in HOLDOUT_EVERY is held out: without (prompted included) is within a quarter to a sixth of the total.
    for (const unit of ["sessions", "runs"]) if (u[unit] && !u.judged) { const [w, wo, pr = 0] = u[unit]; const share = (wo + pr) / (w + wo + pr); if (share < 0.15 || share > 0.26) throw new Error(`data check: ${k}'s ${unit} holdout share ${share.toFixed(2)}`); }
  }
  if (!Object.values(UNITS).some((u) => u.first === "runs") || !Object.values(UNITS).some((u) => !u.first)) throw new Error("data check: a verdict from subagent runs, and one too early");
  if (daysToVerdict() !== 6) throw new Error("data check: days to a verdict for a practice that was off");
  if (overlapsFor("coverage", "off").map((o) => o.id).join() !== "reviewer,gate,per-req" || overlapsFor("plan", "on").map((o) => o.id).join() !== "approval,autonomy,order") throw new Error("data check: the panels' overlaps");
})();
