/**
 * The briefing seeds (OVER-1, DEF-6): the 2.16 mockups' acme-api (docs/mockups/2.16/data.mjs) on
 * 22 Dec 2026 at 22:14, which is the sim's NOW, over the last 30 days.
 *
 * - busy: a session waits on you; CI on main fails at c4e91a2 (its integration job), 3 tests fail
 *   there and at HEAD, and 3 commits wait behind it up to HEAD f90c6d1; e2e is CI's whole critical path
 *   in the last 7 days; coverage-gate.sh is slow for a PreToolUse hook; Explore runs on Opus; a skill is
 *   never loaded; a language server is worth a trial; context7 is earning (a Keep); ast-grep is on trial,
 *   day 4 of 14; and the cross-tab flags: billing/webhooks.ts (CRAP 48), change failure rate 11%,
 *   spend rising. No goals file, and no default target is missed.
 * - goals: busy with a goals file whose cache_hit target (0.95) is missed: critical, third.
 * - defaults: busy with the default tool_errors target missed: tier 2, unpriced, by its band.
 *
 * Git: 6 commits before the window, 262 in it, 18 release tags in it (4 + 5 + 3 + 5 + 1 by calendar
 * week), 64 commits in v3.14.0..HEAD. Release commits change nothing; each deploy's touched files are
 * what its commits changed since the release before. The coverage report at HEAD covers 96.8% of lines.
 */
import type { BriefingInputs, CiRun, HookDecl, Job } from "../briefing-truth.ts";
import { type Files, type Report, scenario, type Step } from "../scenario-types.ts";
import { DAY, HOUR, MIN, NOW } from "../time.ts";

/** A time on a December day (0 or less for November: 23 Nov is -7) as the mockups give it; NOW is 22 Dec 22:14. */
export const at = (day: number, hh: number, mm: number) => NOW + ((day - 22) * 24 * 60 + hh * 60 + mm - (22 * 60 + 14)) * MIN;
const SEC = 1000;

/** The release tags: name, time, the code files its commits touch, and how many other files. */
const RELEASES: { tag: string; at: number; step?: string; touch: string[]; others: number }[] = [
  { tag: "v3.10.1", at: at(-6, 14, 0), touch: ["billing/webhooks.ts"], others: 2 },
  { tag: "v3.10.2", at: at(-5, 16, 0), touch: ["invoice.ts"], others: 1 },
  { tag: "v3.11.0", at: at(-3, 11, 0), touch: ["billing/webhooks.ts", "billing/plans.ts"], others: 3 },
  { tag: "v3.11.1", at: at(-2, 15, 0), touch: ["export/format.ts"], others: 1 },
  { tag: "v3.11.2", at: at(3, 10, 0), touch: ["billing/webhooks.ts"], others: 2 },
  { tag: "v3.11.3", at: at(3, 16, 30), touch: ["billing/webhooks.ts"], others: 0 },
  { tag: "v3.12.0", at: at(4, 14, 0), touch: ["billing/webhooks.ts", "invoice.ts"], others: 4 },
  { tag: "v3.12.1", at: at(5, 11, 0), touch: ["billing/webhooks.ts"], others: 1 },
  { tag: "v3.13.0", at: at(6, 15, 0), touch: ["stripe.ts"], others: 2 },
  { tag: "v3.13.1", at: at(8, 14, 0), touch: ["billing/webhooks.ts", "export/csv.ts"], others: 3 },
  { tag: "v3.13.2", at: at(10, 15, 0), touch: ["billing/plans.ts"], others: 1 },
  { tag: "v3.13.3", at: at(12, 13, 0), touch: ["invoice.ts"], others: 2 },
  { tag: "v3.13.4", at: at(14, 16, 0), touch: ["billing/webhooks.ts"], others: 2 },
  { tag: "v3.14.0", at: at(16, 22, 40), step: "4a88b13", touch: ["billing/webhooks.ts", "billing/plans.ts", "invoice.ts"], others: 20 },
  { tag: "v3.14.1", at: at(17, 2, 10), step: "1c7b4e8", touch: ["invoice.ts"], others: 0 },
  { tag: "v3.14.2", at: at(18, 15, 0), step: "2d61f7a", touch: ["stripe.ts"], others: 1 },
  { tag: "v3.14.3", at: at(19, 16, 30), step: "5b0e9c3", touch: ["export/csv.ts", "export/format.ts"], others: 12 },
  { tag: "v3.14.4", at: at(22, 11, 20), step: "7e1c0aa", touch: ["invoice.ts"], others: 2 },
];
/** Commits from the release before (or the window's start) to each release, its own included. */
const SEGMENT = [15, 15, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 14, 5, 10, 25, 14];
/** The deploys that needed a fix, and the release that shipped it. */
export const NEEDED_FIX = { "v3.11.2": "v3.11.3", "v3.14.0": "v3.14.1" } as const;

const steps: Step[] = [];
let n = 0;
const content = (id: string, path: string) => `// ${path} at ${id}\nexport const at = ${JSON.stringify(id)};\n`;
const commit = (id: string, t: number, msg: string, paths: string[], more: Partial<Step> = {}) => {
  steps.push({ id, at: t, msg, files: Object.fromEntries(paths.map((p) => [p, content(id, p)])), ...more });
};
const filler = (t: number, paths: string[]) => commit(`c${String(n++).padStart(3, "0")}`, t, `chore: change ${n}`, paths);

// Before the window: the project's start and v3.10.0.
for (let k = 0; k < 5; k++) filler(at(-12 + k, 10, 0), ["README.md"]);
commit("r3100", at(-10 + 2, 15, 0), "release v3.10.0", [], { tag: { name: "v3.10.0", message: "Release v3.10.0" } });

// The window's releases, each its segment's last commit; the other commits share out its files.
let since = at(-8, 22, 14);
RELEASES.forEach((r, k) => {
  const count = SEGMENT[k]!;
  const files = [...r.touch, ...Array.from({ length: r.others }, (_, j) => `docs/${r.tag}/note-${j}.md`)];
  const step = (r.at - since) / count;
  if (r.tag === "v3.14.1") {
    // The node bump fails CI on main and is reverted; 9f2d1e0 fixes v3.14.0.
    commit("a6f3d22", at(16, 23, 30), "chore: bump node to 22", [".nvmrc"]);
    steps.push({ id: "a6f3d22r", at: at(17, 0, 10), msg: "Revert \"chore: bump node to 22\"", files: { ".nvmrc": null } });
    commit("9f2d1e0", at(17, 1, 20), "fix: null customer on invoice", ["invoice.ts"]);
    commit("f3e1b07", at(17, 1, 50), "test: null customer", ["invoice.ts"]);
  } else {
    for (let j = 0; j < count - 1; j++) filler(Math.round((since + (j + 1) * (step - MIN)) / 1000) * 1000, [files[j % files.length]!]);
    // Every file the release lists is touched, whatever the segment's length.
    for (let j = count - 1; j < files.length; j++) steps.at(-1)!.files[files[j]!] = content(steps.at(-1)!.id, files[j]!);
    // A release that ships a fix lands it as a hotfix just before, as Wit's change failure rule reads one.
    if ((Object.values(NEEDED_FIX) as string[]).includes(r.tag)) steps.at(-1)!.msg = `hotfix: ${r.touch[0]}`;
  }
  commit(r.step ?? `r${r.tag.replace(/\D/g, "")}`, r.at, `release ${r.tag}`, [], { tag: { name: r.tag, message: `Release ${r.tag}` } });
  since = r.at;
});

// After v3.14.4: the last green commit, the first failing one and the 3 waiting behind it.
for (let k = 0; k < 5; k++) filler(at(22, 12 + k, 0), [`docs/after/note-${k}.md`]);
commit("b71f09d", at(22, 18, 40), "refactor: webhook retry state", ["docs/after/state.md"]);
commit("c4e91a2", at(22, 20, 8), "feat: retry billing webhooks", ["billing/webhooks.ts"]);
commit("d3a7f19", at(22, 20, 30), "fix: jitter between retries", ["billing/webhooks.ts"]);
commit("e58b2c4", at(22, 21, 12), "test: retry backoff cases", ["test/billing/webhooks.test.ts"]);
commit("f90c6d1", at(22, 22, 5), "docs: webhook retry notes", ["docs/webhooks.md"]);
export const HEAD = "f90c6d1";

// Test and coverage reports: c4e91a2's (418 tests, 3 failing) and HEAD's (419, the same 3 failing), 96.8% of lines at both.
const FAILING = ["retries a failed webhook", "gives up after 5 tries", "keeps the event order"];
const junit = (id: string, t: number, tests: number): Report => ({
  id, path: "junit.xml", at: t, kind: "junit",
  cases: Array.from({ length: tests }, (_, k) => (k < FAILING.length ? { name: FAILING[k]!, status: "failed" as const, file: "test/billing/webhooks.test.ts" } : { name: `case ${k}`, status: "passed" as const })),
});
/** HEAD's line coverage by file: 2,604 of 2,690 lines, 96.8%. */
export const LCOV = [
  { file: "invoice.ts", lines: 60, hit: 60 }, { file: "stripe.ts", lines: 30, hit: 30 },
  { file: "export/csv.ts", lines: 100, hit: 90 }, { file: "export/format.ts", lines: 40, hit: 40 },
  { file: "billing/webhooks.ts", lines: 200, hit: 140 }, { file: "billing/plans.ts", lines: 80, hit: 64 },
  { file: "src/core.ts", lines: 1000, hit: 1000 }, { file: "src/api.ts", lines: 1180, hit: 1180 },
];
const lcov = (id: string, t: number): Report => ({ id, path: "coverage/lcov.info", at: t, kind: "lcov", files: LCOV });
const byId = (id: string) => steps.find((s) => s.id === id)!;
byId("c4e91a2").reports = [junit("junit-c4e91a2", at(22, 20, 13), 418), lcov("lcov-c4e91a2", at(22, 20, 13))];
byId("f90c6d1").reports = [junit("junit-f90c6d1", at(22, 22, 8), 419), lcov("lcov-f90c6d1", at(22, 22, 8))];

const GOALS = "cache_hit: 0.95\n";
const withGoals = steps.map((s, k): Step => (k ? s : { ...s, files: { ...s.files, ".claude/wit/goals.yml": GOALS } as Files }));

export const briefingScenario = scenario({ name: "briefing", steps, expect: { failing: { c4e91a2: 3, f90c6d1: 3 } } });
export const briefingGoalsScenario = scenario({ name: "briefing-goals", steps: withGoals, expect: { failing: { c4e91a2: 3, f90c6d1: 3 } } });

// CI: one workflow, "CI", on every branch. Until 7 days ago its jobs ran one after another after a wait
// for a runner (queue 82 s, build 272 s, unit 227 s, lint 153 s, e2e 362 s): 52 runs in the 15 days
// before the 30-day window's midpoint and 52 in the 8 days after. Then they run side by side from the
// start, so e2e (6 min) is the whole critical path: 37 runs in the last 7 days, 222 min.
const s = (x: number) => x / 60;
const sequential = (): Job[] => {
  const parts: [string, string, number][] = [["build", "build", 272], ["unit", "unit", 227], ["lint", "lint", 153], ["integration", "e2e", 362]];
  let t = s(82);
  return parts.map(([name, stage, secs]) => ({ name, stage, start: t, end: (t += s(secs)) }));
};
const parallel = (): Job[] => [
  { name: "build", stage: "build", start: 0, end: 3 }, { name: "unit", stage: "unit", start: 0, end: 4 },
  { name: "lint", stage: "lint", start: 0, end: 2 }, { name: "integration", stage: "e2e", start: 0, end: 6 },
];
const MAIN_RUNS: Record<string, "success" | "failure"> = { a6f3d22: "failure", a6f3d22r: "success", "9f2d1e0": "success", "1c7b4e8": "success", "2d61f7a": "success", "5b0e9c3": "success", "7e1c0aa": "success", b71f09d: "success", c4e91a2: "failure", d3a7f19: "failure", e58b2c4: "failure" };
const ci: CiRun[] = [];
const spread = (count: number, from: number, to: number, jobs: () => Job[]) => {
  for (let k = 0; k < count; k++) ci.push({ workflow: "CI", event: "pull_request", branch: `feature/f${ci.length}`, sha: null, at: Math.round(from + ((k + 0.5) * (to - from)) / count), conclusion: "success", jobs: jobs() });
};
spread(52, NOW - 30 * DAY, NOW - 15 * DAY, sequential);
spread(52, NOW - 15 * DAY, NOW - 7 * DAY, sequential);
const mainIds = Object.keys(MAIN_RUNS);
spread(37 - mainIds.length, NOW - 7 * DAY, at(22, 12, 0), parallel);
for (const id of mainIds) ci.push({ workflow: "CI", event: "push", branch: "main", sha: id, at: byId(id).at + 2 * MIN, conclusion: MAIN_RUNS[id]!, jobs: parallel() });
ci.sort((a, b) => a.at - b.at);

// Hooks: coverage-gate.sh (PreToolUse) ran 262 times in 30 days, 61 in the last 7 (p50 35.5 s, p95 41 s);
// the others stay inside their budgets.
const runsOf = (count: number, from: number, to: number, ms: (k: number) => number) => Array.from({ length: count }, (_, k) => ({ at: Math.round(from + ((k + 0.5) * (to - from)) / count), ms: ms(k) }));
const GATE_WEEK = [...Array(30).fill(34 * SEC), 35.5 * SEC, ...Array(26).fill(38 * SEC), 41 * SEC, 43 * SEC, 43 * SEC, 43 * SEC] as number[];
const hooks: HookDecl[] = [
  { name: "coverage-gate.sh", event: "PreToolUse", runs: [...runsOf(201, NOW - 30 * DAY, NOW - 7 * DAY - MIN, () => 30 * SEC), ...runsOf(61, NOW - 7 * DAY + MIN, NOW - 10 * MIN, (k) => GATE_WEEK[k]!)] },
  { name: "router", event: "UserPromptSubmit", runs: runsOf(1284, NOW - 30 * DAY, NOW - 15 * MIN, () => 40) },
  { name: "practice-rules", event: "PreToolUse", runs: runsOf(1284, NOW - 30 * DAY, NOW - 15 * MIN, () => 50) },
  { name: "session-start.sh", event: "SessionStart", runs: runsOf(88, NOW - 30 * DAY, NOW - HOUR, () => 2 * SEC) },
  { name: "notify.sh", event: "Stop", runs: runsOf(301, NOW - 30 * DAY, NOW - 15 * MIN, () => 300) },
];

/** The busy seed's inputs beyond git. */
export const busyInputs: BriefingInputs = {
  rate: {},
  waiting: [{ id: "waiting:s-billing-retries", session: "s-billing-retries", title: "billing retries", branch: "fix/billing-retries", askAt: at(22, 22, 0), command: "npm run db:migrate" }],
  timeline: [
    { session: "s-billing-retries", at: at(22, 21, 40), what: "prompt" },
    { session: "s-billing-retries", at: at(22, 21, 58), what: "tool Bash" },
    { session: "s-billing-retries", at: at(22, 22, 0), what: "asks to run npm run db:migrate" },
    { session: "s-export", at: at(22, 21, 50), what: "agent Explore" },
  ],
  ci,
  hooks,
  // Improvements' never-loaded-skill rule: a fixed 5 min a week, wrapped by Discover's remove:unused-skills.
  improvements: [{ id: "unused-skills", title: "Project skill changelog-writer was never loaded", minutesPerWeek: 5, area: "skill", effortHours: 1.5 }],
  actions: [
    // A built-in agent: min(0.9, 22 over / 24 runs) × 0.8 = 0.72.
    { id: "agent-model-Explore", title: "Run Explore on Haiku", windowDays: 14, usdPerWeek: { low: 16, high: 28 }, confidence: Math.min(0.9, 22 / 24) * 0.8, effortHours: 0.1, undo: "undo any time (Apply's own undo)", tab: "Practices" },
    { id: "success-check", title: "Add a success check to bug-fix prompts", windowDays: 14, points: 6, confidence: 0.7, effortHours: 0.1, undo: "nothing to undo", tab: "Coach" },
  ],
  discover: [
    { id: "remove:unused-skills", kind: "remove", title: "Remove the unused changelog-writer skill", grade: "A", tab: "Practices", valueMonthly: null, effort: "a minute", undo: "restore from git", wraps: "unused-skills" },
    { id: "try:typescript-language-server", kind: "try", title: "Try the TypeScript language server", grade: "C", tab: "Improvements", valueMonthly: null, effort: "a minute", undo: "remove one MCP entry" },
    { id: "keep:context7", kind: "keep", title: "Keep the context7 MCP", grade: "B", tab: "Improvements", valueMonthly: 57, effort: "", undo: "", arrivedAt: at(-4, 10, 0), lastUsedAt: at(20, 15, 0), windowDays: 30 },
  ],
  guardrails: [{ id: "coverage.lines", ok: true }, { id: "coverage.branches", ok: true }, { id: "tests.count", ok: true }, { id: "tests.not-weakened", ok: true }],
  targets: { from: "defaults", missed: [] },
  health: [
    { stage: "Plan", band: "good" }, { stage: "Code", band: "warn" }, { stage: "Review", band: "good" }, { stage: "Test", band: "good" },
    { stage: "Build & CI", band: "bad", because: "ci-main:CI" }, { stage: "Deploy", band: "warn" }, { stage: "Operate", band: "good" }, { stage: "AI efficiency", band: "warn" },
  ],
  trials: [
    { id: "ast-grep", tool: "ast-grep MCP", startedAt: at(19, 9, 0), days: 14, sessionsSince: 3, needed: 5, ready: false },
    { id: "context7", tool: "context7 MCP", startedAt: at(-4, 10, 0), days: 14, sessionsSince: 9, needed: 5, ready: false, verdict: "kept" },
  ],
  flags: [
    { id: "hotspot:billing/webhooks.ts", source: "code", title: "billing/webhooks.ts is the riskiest file to change", band: "bad", tab: "Code", page: "code:map" },
    { id: "dora.changeFailureRate", source: "dora", title: "Change failure rate 11%: 2 of 18 deploys needed a fix", band: "warn", tab: "Code", page: "code:delivery" },
    { id: "cost.estimated", source: "cost", title: "Spend is rising: ≈$412.80 in 30 days", band: "warn", tab: "Cost", page: "cost" },
  ],
  pipeline: [
    { step: "npm test", runs: 52, failed: 7, stopped: 1 }, { step: "npm run lint", runs: 41, failed: 4, stopped: 0 }, { step: "npm run build", runs: 18, failed: 2, stopped: 0 },
    { step: "npm run sim", runs: 14, failed: 1, stopped: 1 }, { step: "npm run test:e2e", runs: 12, failed: 2, stopped: 2 }, { step: "ship.sh merge", runs: 9, failed: 1, stopped: 0 },
  ],
  machine: [{ kind: "test", runs: 181, failed: 35 }, { kind: "build", runs: 33, failed: 4 }],
  bench: { taggingFrom: at(1, 9, 0), rounds: [{ at: at(15, 14, 0) }] },
  changed: {
    "v3.14.4": { "invoice.ts": 12 }, "v3.14.3": { "export/csv.ts": 60, "export/format.ts": 15 }, "v3.14.2": { "stripe.ts": 8 },
    "v3.14.1": { "invoice.ts": 4 }, "v3.14.0": { "billing/webhooks.ts": 110, "billing/plans.ts": 40, "invoice.ts": 10 },
  },
  crap: { "invoice.ts": 26, "export/csv.ts": 22, "stripe.ts": 4, "billing/webhooks.ts": 48, "billing/plans.ts": 12, "export/format.ts": 9 },
  strip: {
    from: "v3.14.0", to: HEAD,
    markers: [
      { step: "f90c6d1", kind: "waiting" }, { step: "e58b2c4", kind: "waiting" }, { step: "d3a7f19", kind: "waiting" }, { step: "c4e91a2", kind: "ci" },
      { step: "7e1c0aa", kind: "deploy" }, { step: "5b0e9c3", kind: "deploy" }, { step: "2d61f7a", kind: "deploy" }, { step: "1c7b4e8", kind: "deploy" },
      { step: "a6f3d22", kind: "ci" }, { step: "4a88b13", kind: "deploy" },
    ],
  },
  secrets: { prompt: "please run the billing migration, my card ends 4242", author: "Ada Lovelace-Sim" },
  // Input tokens on Sonnet 4.5 at $3 a million: 137.6M is $412.80 in the last 30 days, 116.6M is $349.80
  // in the 30 before, so spend is up ≈$63 (18%), warn (the mockups' Cost rising).
  spend: [
    { at: at(2, 10, 0), model: "claude-sonnet-4-5", tokensIn: 60_000_000 }, { at: at(20, 10, 0), model: "claude-sonnet-4-5", tokensIn: 77_600_000 },
    { at: at(-25, 10, 0), model: "claude-sonnet-4-5", tokensIn: 116_600_000 },
  ],
};

export const goalsInputs: BriefingInputs = {
  ...busyInputs,
  targets: { from: "goals", missed: [{ id: "cache_hit", title: "Input served from cache", band: "bad", stage: "AI efficiency" }] },
  health: busyInputs.health.map((h) => (h.stage === "AI efficiency" ? { ...h, band: "bad", because: "target:cache_hit" } : h)),
};
export const defaultsInputs: BriefingInputs = { ...busyInputs, targets: { from: "defaults", missed: [{ id: "tool_errors", title: "Tool calls that fail", band: "warn", stage: "AI efficiency" }] } };
/** The busy seed on a project where two other products beat the busiest one: each is priced on moving the same prompts. */
export const switchesInputs: BriefingInputs = {
  ...busyInputs,
  discover: [
    ...busyInputs.discover,
    { id: "switch:codex", kind: "switch", title: "Move more work to Codex CLI", grade: "A", tab: "Improvements", valueMonthly: 71, effort: "an hour", undo: "Go back to Claude Code" },
    { id: "switch:gemini", kind: "switch", title: "Move more work to Gemini CLI", grade: "A", tab: "Improvements", valueMonthly: 85, effort: "an hour", undo: "Go back to Claude Code" },
  ],
};
