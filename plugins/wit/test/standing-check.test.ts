// A project's standing check: its check command in CLAUDE.md is the success check for fixes and
// features (Coach), and the success-check action is then judged by whether Claude ran a passing
// check after each fix or feature that changed code (tasks.verified).
import assert from "node:assert/strict";
import { test } from "node:test";
import { type ActionInputs, buildActions, emptyState, samplesFor, standingCheck } from "../src/improve/actions.ts";
import { detect, scorePrompt, withStanding } from "../src/analyze/prompts.ts";
import { coached, coachReport, savePrompt } from "../src/analyze/coach.ts";
import { openStore } from "../src/core/store.ts";
import { type Ev, taskValues, verifiedSamples } from "../src/analyze/practices.ts";
import { answer, project } from "../src/surfaces/api.ts";
import { definition } from "../src/core/definitions.ts";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// @req ACT-7
test("a standing check is the check command in the project's CLAUDE.md, .claude/CLAUDE.md or CLAUDE.local.md", () => {
  const read = (files: Record<string, string>) => (f: string) => files[f] ?? null;
  for (const f of ["CLAUDE.md", ".claude/CLAUDE.md", "CLAUDE.local.md"])
    assert.equal(standingCheck("/p", read({ [`/p/${f}`]: "Run `npm run verify` before done.\n" }), "npm run verify"), true, f);
  assert.equal(standingCheck("/p", read({}), "npm run verify"), false, "no CLAUDE file");
  assert.equal(standingCheck("/p", read({ "/p/CLAUDE.md": "Run the tests.\n" }), "npm run verify"), false, "the file doesn't name it");
  assert.equal(standingCheck("/p", read({ "/p/CLAUDE.md": "Run npm run verify.\n" }), null), false, "no check command");
  assert.equal(standingCheck("/p", read({ "/p/CLAUDE.md": "Run npm run verify.\n" }), undefined), false);
  assert.equal(standingCheck("/p", read({ "/elsewhere/CLAUDE.md": "npm run verify" }), "npm run verify"), false, "only the project's files");
});

// @req COACH-2 COACH-5
test("with a standing check, fix and feature prompts meet the success check (100, \"standing\"); other intents are unchanged", () => {
  const fix = "Fix the crash in src/api/server.ts when the body is empty";
  const feature = "Add an export button to the toolbar in src/ui/toolbar.ts for the report page";
  assert.equal(scorePrompt(fix).intent, "fix");
  assert.equal(scorePrompt(feature).intent, "feature");
  for (const text of [fix, feature]) {
    const without = scorePrompt(text);
    const s = scorePrompt(text, { standing: true });
    assert.deepEqual(s.skills.success, { score: 100, hits: ["standing"] }, text);
    assert.ok(s.score! > without.score!, `${s.score} > ${without.score}`);
    assert.notEqual(s.coaching.gap, "success", "never the prompt's gap");
    assert.ok(!s.coaching.rewrite?.added.includes("<test command>"), "no success rewrite");
    assert.ok(!/check|verify/i.test(s.coaching.strength ?? ""), "praise is for what the prompt said, not the project's file");
  }
  assert.equal(scorePrompt(fix).coaching.gap, "success", "without it, the success check is still the gap");
  // Other intents: a refactor and an ops prompt keep their own success score; a question has none.
  for (const text of ["Refactor the store module to use one prepared statement cache", "deploy the release to staging now please"]) {
    const s = scorePrompt(text, { standing: true });
    assert.ok(s.intent === "refactor" || s.intent === "ops", s.intent);
    assert.deepEqual(s.skills.success, scorePrompt(text).skills.success, text);
  }
  assert.equal(scorePrompt("why does npm test fail?", { standing: true }).skills.success, undefined);
  // detect reads the text alone; the standing check is laid over it.
  assert.notDeepEqual(detect(fix, "fix").success, { score: 100, hits: ["standing"] });
  assert.deepEqual(withStanding(detect(fix, "fix"), "fix", true).success, { score: 100, hits: ["standing"] });
  assert.deepEqual(withStanding({ success: { score: 15, hits: [] } }, "feature", false), { success: { score: 15, hits: [] } });
});

// @req COACH-3
test("a standing check keeps the anti-gaming rule: a repeated prompt still earns no keyword credit for scope", () => {
  const text = "Implement the export button. Only change the toolbar; don't touch the API. Run npm test and confirm it passes, like the existing pattern.";
  const again = scorePrompt(text, { repeated: true, standing: true });
  assert.deepEqual(again.skills.success, { score: 100, hits: ["standing"] });
  assert.deepEqual(again.skills.scope!.hits, ["repeated"]);
  assert.equal(again.skills.scope!.score, 35);
  assert.notEqual(again.coaching.gap, "success");
});

const NOW = Date.UTC(2026, 11, 6, 12);
const DAY = 86_400_000;

/** Twelve fix prompts with no success check, scored and stored before the project had a standing check. */
function store() {
  const db = openStore(":memory:");
  for (let i = 0; i < 12; i++) savePrompt(db, "s1", NOW - DAY + i * 60_000, `Fix the crash in src/api/server${i}.ts when the body is empty`);
  savePrompt(db, "s1", NOW - 1000, "Refactor the store module to use one prepared statement cache");
  return db;
}

// @req COACH-5 COACH-12
test("stored scores are read with the standing check: the success check is met for fixes, never the focus, a suggestion or a milestone", () => {
  const db = store();
  const raw = coached(db);
  assert.ok(raw.filter((p) => p.intent === "fix").every((p) => p.skills.success!.hits.length === 0), "stored as the prompt said");
  const now = coached(db, { standing: true });
  assert.ok(now.filter((p) => p.intent === "fix").every((p) => p.skills.success!.hits[0] === "standing" && p.skills.success!.score === 100));
  const refactor = now.find((p) => p.intent === "refactor")!;
  assert.deepEqual(refactor.skills.success, raw.find((p) => p.intent === "refactor")!.skills.success, "other intents unchanged");
  assert.ok(now[0]!.score! > raw[0]!.score!, "the score is worked out again from the skills");
  const before = coachReport(db, NOW) as any;
  assert.equal(before.focus.skill, "success");
  assert.equal(before.successCheckRate, 0);
  const after = coachReport(db, NOW, {}, {}, { standing: true }) as any;
  assert.equal(after.successCheckRate, 1);
  assert.notEqual(after.focus?.skill, "success");
  assert.ok(!after.suggestions.some((s: any) => s.skill === "success"), "not a suggestion");
  assert.ok(!after.moments.some((m: any) => m.kind === "first"), "the project's check is not a first success check of yours");
  const gaps = after.prompts.filter((p: any) => p.intent === "fix").map((p: any) => p.gap);
  assert.ok(!gaps.includes("success"), gaps.join());
  const pick = coachReport(db, NOW, { session: "s1", at: NOW - DAY }, {}, { standing: true }) as any;
  assert.notEqual(pick.selected.gap, "success");
  assert.ok(pick.selected.skills.some((s: any) => s.skill === "success" && s.hits[0] === "standing"));
});

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 1, 9);
const ev = (m: number, name: string, trigger: string | null = null, outcome = "ok"): Ev => ({ at: T0 + 10 * MIN + m * MIN, kind: "tool", name, trigger, outcome, dur: 5 });
const work = { at: T0 + 10 * MIN, endAt: T0 + 20 * MIN, durationMs: 10 * MIN };
const verifiedOf = (evs: Ev[]) => taskValues(work, evs, T0).verified;

// @req PRAC-7
test("a task that changed source is verified (100) when a passing test or check run followed its last source edit, else 0", () => {
  assert.equal(verifiedOf([ev(1, "Edit", "/p/src/a.ts"), ev(2, "Bash", "npm run verify")]), 100, "passing after");
  assert.equal(verifiedOf([ev(1, "Edit", "/p/src/a.ts"), ev(2, "Bash", "npm test", "error")]), 0, "failing after");
  assert.equal(verifiedOf([ev(1, "Edit", "/p/src/a.ts")]), 0, "nothing after");
  assert.equal(verifiedOf([ev(1, "Bash", "npm test"), ev(2, "Edit", "/p/src/a.ts")]), 0, "a run before the last edit");
  assert.equal(verifiedOf([ev(1, "Edit", "/p/src/a.ts"), ev(2, "Bash", "npm test | tail")]), 0, "a run whose result can't be known");
  assert.equal(verifiedOf([ev(1, "Edit", "/p/docs/a.md"), ev(2, "Bash", "npm test")]), undefined, "no source edits: no value");
  assert.equal(verifiedOf([]), undefined);
});

// @req PRAC-7 ACT-7
test("verified samples are the fix and feature tasks that changed source, with their time and intent", () => {
  const t = (id: string, at: number, prompt: string) => ({ id, at, prompt }) as any;
  const tasks = [t("a", 1, "Fix the crash in src/api/server.ts when the body is empty"), t("b", 2, "Add an export button to the toolbar in src/ui/toolbar.ts"), t("c", 3, "Refactor the store module to use one cache"), t("d", 4, "Fix the date bug in src/a.ts please")];
  const per = new Map<string, { verified?: number }>([["a", { verified: 100 }], ["b", { verified: 0 }], ["c", { verified: 100 }], ["d", {}]]);
  assert.deepEqual(verifiedSamples(tasks, per as any), [{ at: 1, intent: "fix", v: 100 }, { at: 2, intent: "feature", v: 0 }]);
});

const STANDING = { "/p/CLAUDE.md": "# Project\n\n## Checking work\n\nVerify every change with `npm run verify` before calling it done.\n" };
const VERIFIED = { metric: "tasks.verified", label: "fix and feature tasks verified by a passing run", better: "higher" };
/** Five fix prompts with no success check, as actions.test.ts's inputs. */
function inputs(over: Partial<ActionInputs> = {}, files: Record<string, string> = {}): ActionInputs {
  const prompts = Array.from({ length: 5 }, (_, i) => ({ session: "s", at: NOW - DAY + i, intent: "fix", score: 40, band: "Developing", text: `fix bug ${i}`, skills: { context: { score: 80, hits: ["path"] }, success: { score: 10, hits: [] } }, corrected: false, repeated: false, judged: null })) as any;
  const x: ActionInputs = {
    now: NOW, root: "/p", home: "/h", fit: { agents: [], patterns: [] } as any, judged: [], prompts, defs: [],
    fill: { testCommand: "npm run verify", recentFiles: ["src/a.ts"] }, read: (f) => files[f] ?? null, state: emptyState(), standing: false, ...over,
  };
  return { ...x, standing: over.standing ?? standingCheck(x.root, x.read, x.fill.testCommand) };
}
const samples = (vs: number[], from = NOW - DAY, intent: "fix" | "feature" = "fix") => vs.map((v, i) => ({ at: from + i * MIN, intent, v }));
const success = (x: ActionInputs) => buildActions(x).find((a) => a.id === "success-check");

// @req ACT-7
test("with a standing check, the success action is suggested only when under 70% of the fix and feature tasks that changed code were verified", () => {
  const low = success(inputs({ verified: [...samples([100, 0, 0]), ...samples([100, 0], NOW - DAY / 2, "feature")] }, STANDING))!;
  assert.equal(low.why, "Claude ran a passing check after 40% of your fixes and features, though CLAUDE.md asks for `npm run verify`.");
  assert.deepEqual(low.evidence, [{ text: "5 fix and feature tasks changed code in the last 14 days; 2 ended with a passing run." }]);
  assert.equal(low.impact.text, "verified tasks 40% → 70%+");
  assert.deepEqual([low.impact.low, low.impact.high], [3, 7]);
  assert.deepEqual(low.measure, VERIFIED);
  assert.deepEqual([low.do, low.change, low.glossary, low.metrics], ["copy", null, "tasks.verified", ["tasks.verified"]]);
  assert.ok(!/said how to check/.test(low.why), "not the prompts' rate");
  // 70% or more verified, fewer than 3 tasks, or tasks outside the 14 days: nothing to suggest.
  assert.equal(success(inputs({ verified: samples([100, 100, 100, 0]) }, STANDING)), undefined);
  assert.equal(success(inputs({ verified: samples([0, 0]) }, STANDING)), undefined);
  assert.equal(success(inputs({ verified: samples([0, 0, 0], NOW - 20 * DAY) }, STANDING)), undefined);
  assert.equal(success(inputs({}, STANDING)), undefined, "no verified samples at all");
  // Without a standing check: the prompt rate and the CLAUDE.md diff, as before.
  const before = success(inputs({ verified: samples([100, 100, 100]) }, { "/p/CLAUDE.md": "# Project\n" }))!;
  assert.equal(before.why, "Only 0% of your fixes and features said how to check them.");
  assert.equal(before.do, "apply");
  assert.equal(before.measure.metric, "coach.skill.success");
});

// @req ACT-8
test("tasks.verified samples are each verified fix or feature task, and an applied success action is re-judged on them once the check stands", () => {
  const v = samples([100, 0]);
  assert.deepEqual(samplesFor("tasks.verified", { judged: [], prompts: [], verified: v }), [{ at: v[0]!.at, v: 100 }, { at: v[1]!.at, v: 0 }]);
  assert.deepEqual(samplesFor("tasks.verified", { judged: [], prompts: [] }), []);
  // Applied before the check stood (the snapshot is measured on prompts), judged now on verified tasks.
  const snap = success(inputs())!;
  assert.equal(snap.measure.metric, "coach.skill.success");
  const at = NOW - 10 * DAY;
  const state = { items: { "success-check": { status: "applied" as const, at, snapshot: snap } }, weights: {} };
  const before = samples([0, 0, 100, 0, 0], at - 5 * DAY);
  const worked = success(inputs({ state, verified: [...before, ...samples(Array(10).fill(100), at + DAY)] }, STANDING))!;
  assert.deepEqual(worked.measure, VERIFIED, "decided from the project as it is now");
  assert.equal(worked.status, "worked");
  assert.equal(worked.result!.text, "Since you applied it: fix and feature tasks verified by a passing run 20 → 100.");
  const didnt = success(inputs({ state, verified: [...before, ...samples([...Array(9).fill(0), 100], at + DAY)] }, STANDING))!;
  assert.deepEqual([didnt.status, didnt.result!.verdict], ["didnt", "didnt"]);
  // Still without a standing check (say it was removed): the snapshot's own measure.
  assert.equal(success(inputs({ state }))!.measure.metric, "coach.skill.success");
  // Another applied kind keeps its measure even with the check standing.
  const ctx = buildActions(inputs({ prompts: inputs().prompts.map((p: any) => ({ ...p, skills: { ...p.skills, context: { score: 10, hits: [] } } })) })).find((a) => a.id === "context-template")!;
  const kept = buildActions(inputs({ state: { items: { "context-template": { status: "applied", at, snapshot: ctx } }, weights: {} } }, STANDING)).find((a) => a.id === "context-template")!;
  assert.equal(kept.measure.metric, "coach.skill.context");
});

/** A project whose CLAUDE.md names `npm run verify`: 12 fix prompts, each editing source, 3 followed by a passing run. */
function standingProject(claude = "Verify every change with `npm run verify` before calling it done.\n") {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "wit-standing-")));
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { verify: "x" } }));
  writeFileSync(join(root, "CLAUDE.md"), claude);
  const p = project(root, { db: ":memory:" });
  p.readAt = Date.now() + 1e12;
  p.sdlcAt = Date.now() + 1e12;
  const now = Date.now();
  const r = p.db.prepare("insert into runs (id, kind, name, session, started_at, duration_ms, outcome, trigger) values (?, 'tool', ?, 's', ?, 5, ?, ?)");
  for (let i = 0; i < 12; i++) {
    const at = now - 2 * DAY + i * 10 * MIN;
    savePrompt(p.db, "s", at, `fix the date bug number ${i} in src/a.ts`);
    r.run(`e${i}`, "Edit", at + 4000, "ok", join(root, "src", "a.ts"));
    if (i < 3) r.run(`b${i}`, "Bash", at + 5000, "ok", "npm run verify");
  }
  return p;
}

// @req ACT-7 COACH-5
test("the dashboard reads the standing check from the project: prompts meet the success check and the action counts verified tasks", () => {
  const p = standingProject();
  const prompts = answer("wit_prompts", { project: p.root }) as any;
  assert.equal(prompts.successCheckRate, 1);
  const v = answer("wit_actions", { project: p.root }) as any;
  const a = v.actions.find((x: any) => x.id === "success-check");
  assert.equal(a.why, "Claude ran a passing check after 25% of your fixes and features, though CLAUDE.md asks for `npm run verify`.");
  assert.equal(a.measure.metric, "tasks.verified");
  // Without the command in CLAUDE.md: the prompts' rate and the Apply, as before.
  const q = standingProject("# Proj\n");
  assert.equal((answer("wit_prompts", { project: q.root }) as any).successCheckRate, 0);
  const b = (answer("wit_actions", { project: q.root }) as any).actions.find((x: any) => x.id === "success-check");
  assert.deepEqual([b.do, b.measure.metric], ["apply", "coach.skill.success"]);
});

// @req ACT-7
test("tasks.verified is defined in the glossary, a percent where higher is better", () => {
  const d = definition("tasks.verified")!;
  assert.ok(d, "defined");
  assert.deepEqual([d.unit, d.direction, d.view], ["percent", "higher", "practices"]);
  assert.match(d.definition, /passing test or check run/);
  assert.ok(d.related.includes("coach.successCheckRate"));
});
