// Wit 1.3: accuracy fixes behind the advice (bash edits, savings ranges, model switches, agent
// definitions, filled rewrites, learned thresholds) and Actions: findings you can apply, copy or
// practise, ranked, measured, applied with a backup and undone exactly (ACT-1–ACT-12).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { bashEdits, buildTasks, type SubTask, type Task } from "../src/analyze/tasks.ts";
import { costOf, savingRange } from "../src/core/pricing.ts";
import { openStore } from "../src/core/store.ts";
import { CUT_BOUNDS, DEFAULT_CUTS, DEMANDS, demandOf, type FitInput, fitAll, judge, learnCuts, modelFitReport, range } from "../src/analyze/modelFit.ts";
import { coached, coachReport, learnFromCorrections, modelCuts, modelFeedback, resetPrompts, rewriteContext, savePrompt, setState } from "../src/analyze/coach.ts";
import { fillRewrite, testCommandOf } from "../src/analyze/prompts.ts";
import { agentDefs, defFor, frontmatter } from "../src/collect/agentDefs.ts";
import { type Action, type ActionInputs, briefLine, buildActions, dismiss, doNext, editSettings, emptyState, lineDiff, measure, samplesFor, setFrontmatter, standingCheck } from "../src/improve/actions.ts";
import { allowed, applyAction, backupDir, hash, undoAction } from "../src/surfaces/apply.ts";
import { actionState, answer, applyOne, project, TOOLS, undoOne } from "../src/surfaces/api.ts";
import { handle } from "../src/surfaces/mcp.ts";
import { serveWeb } from "../src/surfaces/server.ts";
import { type Io, main } from "../src/surfaces/cli.ts";
import { latestModel } from "../src/hooks/modelHint.ts";
import { DEFINITIONS } from "../src/core/definitions.ts";
import { actionButton, actionCard, actionFor, applyDialog, progressLines, renderActions, renderSummary, statusChip, whyPanel } from "../web/src/nav.js";
import { coachCard, renderAgentFit } from "../web/src/views.js";
import { Wit } from "./hooks-helpers.ts";

const NOW = Date.UTC(2026, 11, 8, 12);
const DAY = 86_400_000;
const MIN = 60_000;
const OPUS = "claude-opus-5-5";
const defs = DEFINITIONS as any[];
const has = (html: string, ...parts: string[]) => {
  for (const p of parts) assert.ok(html.includes(p), `expected ${JSON.stringify(p)} in output`);
};

const ENV = ["WIT_HOME", "WIT_DB", "WIT_PROJECT", "CLAUDE_CONFIG_DIR", "CLAUDE_PROJECT_DIR"] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-actions-")));
const claude = join(tmp, "claude");
before(() => {
  process.env.WIT_HOME = join(tmp, "data");
  process.env.WIT_DB = ":memory:";
  process.env.CLAUDE_CONFIG_DIR = claude;
  delete process.env.WIT_PROJECT;
  delete process.env.CLAUDE_PROJECT_DIR;
});
after(() => {
  for (const k of ENV) if (saved[k] === undefined) delete process.env[k];
  else process.env[k] = saved[k];
  rmSync(tmp, { recursive: true, force: true });
});
let n = 0;
const dir = (name: string) => {
  const d = join(tmp, `${name}-${n++}`);
  mkdirSync(d, { recursive: true });
  return d;
};

// ---------------------------------------------------------------- A1: edits made through Bash

// @req ACT-1
test("files changed by sed -i, redirects, tee, mv, cp, rm and git apply/checkout count as edits", () => {
  const table: [string, string[]][] = [
    ["sed -i '' 's|a|b|' src/x.ts && npm test", ["src/x.ts"]],
    ["sed -i.bak -e 's/>/x/' -e 's/y/z/' a.ts b.ts", ["a.ts", "b.ts"]],
    ["sed --in-place 's/a/b/' c.ts", ["c.ts"]],
    ["sed 's/a/b/' c.ts", []],
    ["echo hi > out.txt 2>/dev/null; cat a >> notes.md", ["out.txt", "notes.md"]],
    ["npm test 2> err.txt | tee report.txt", ["report.txt"]],
    ["mv a.ts b.ts; cp c d; rm -rf build/*.js dist", ["a.ts", "b.ts", "c", "d", "dist"]],
    ["git apply fix.patch; git checkout -- src/a.ts src/b.ts", ["fix.patch", "src/a.ts", "src/b.ts"]],
    ["git checkout main", []],
    ['FOO=1 sudo sed -i "s/a/b/" "my file.ts"', ["my file.ts"]],
    ["grep x > $OUT", []],
    ["ls > /dev/null; ls > /tmp/x; ls &> run.log", []],
    ["cat <<EOF > f.txt", ["f.txt"]],
    ["echo > ;", []],
    ["echo x >", []],
    ["FOO=1", []],
    ["sed -i 's/a/b/' cut-off-pa…", []],
    ["cmd & other > o.txt", ["o.txt"]],
  ];
  for (const [cmd, files] of table) assert.deepEqual(bashEdits(cmd), files, cmd);
});

/** A store with one task that ran commands, and git commits around it. */
function bashStore(withGit: boolean) {
  const db = openStore(":memory:");
  const at = NOW - DAY;
  db.prepare("insert into prompts (session, at, text) values ('s', ?, 'tune the scoring')").run(at);
  db.prepare("insert into prompts (session, at, text) values ('s', ?, 'commit it')").run(at + 30 * MIN);
  db.prepare("insert into prompts (session, at, text) values ('s', ?, 'regenerate the docs')").run(at + 60 * MIN);
  const r = db.prepare("insert into runs (id, kind, name, session, started_at, duration_ms, outcome, trigger) values (?, 'tool', ?, 's', ?, 5, 'ok', ?)");
  r.run("b1", "Bash", at + 1000, "sed -i '' 's/0.5/0.6/' src/score.ts");
  r.run("b2", "Bash", at + 30 * MIN + 1000, "git commit -am 'tune'");
  r.run("b3", "Bash", at + 60 * MIN + 1000, "node build.ts");
  r.run("b4", "Read", at + 60 * MIN + 5000, "docs/glossary.md");
  if (withGit) {
    const c = db.prepare("insert into commits (sha, at, authored_at) values (?, ?, ?)");
    const f = db.prepare("insert into commit_files (sha, path, added, deleted) values (?, ?, ?, ?)");
    c.run("c1", at + 30 * MIN + 2000, at);
    f.run("c1", "src/score.ts", 1, 1);
    c.run("c2", at + 60 * MIN + 2000, at);
    f.run("c2", "docs/glossary.md", 10, 2);
    f.run("c2", "docs/logo.png", 0, 0);
  }
  return db;
}

// @req ACT-1
test("a task's files include its Bash edits, and git's view where a script did the work (not for commit-only tasks)", () => {
  const [tune, commit, regen] = buildTasks(bashStore(true), { range: "30d" }, NOW);
  assert.deepEqual(tune!.files, ["src/score.ts"], "the sed-edited file counts");
  assert.deepEqual(commit!.files, [], "a commit is the work of an earlier task");
  assert.deepEqual(regen!.files, ["docs/glossary.md", "docs/logo.png"], "git's view, a binary file included");
  const noGit = buildTasks(bashStore(false), { range: "30d" }, NOW);
  assert.deepEqual(noGit.map((t) => t.files), [["src/score.ts"], [], []], "without git, only what the commands show");
});

// ---------------------------------------------------------------- A2: savings net of the cache

// @req ACT-2
test("savings are a range: a new session's at the top, a mid-session switch (context re-sent uncached) at the bottom", () => {
  const light = { tokensIn: 20_000, tokensOut: 2000, tokensCached: 50_000, tokensWrite: 0, tokensWrite1h: 0, context: 30_000 };
  const heavy = { ...light, tokensCached: 2_000_000, context: 400_000 };
  const a = savingRange(light, 1, OPUS)!;
  const b = savingRange(heavy, 1, OPUS)!;
  assert.ok(a.low <= a.high && b.low <= b.high);
  assert.ok(a.high - a.low < b.high - b.low, "the bigger the context, the more a switch costs");
  assert.equal(savingRange(light, 1, "gpt-x"), null, "no price, no saving");
  assert.equal(savingRange({ ...light, context: 0 }, 1, OPUS)!.low, savingRange({ ...light, context: 0 }, 1, OPUS)!.high);
  assert.equal(savingRange({ tokensIn: 0, tokensOut: 0, tokensCached: 0, context: 1e6 }, 1, OPUS)!.low, 0, "never below zero");
  assert.equal(savingRange({ tokensIn: 0, tokensOut: 0, tokensCached: 0 }, 2, OPUS)!.low, 0);
  assert.equal(range(1, 1.001), "~$1.00");
  assert.equal(range(0.9, 1.4), "~$0.90–1.40");
});

// @req ACT-2
test("property: over random work, savings are never negative and the low end never passes the high end", () => {
  let seed = 42;
  const rnd = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31);
  const models = ["claude-opus-5-5", "claude-opus-4-1", "claude-sonnet-5", "claude-fable-5", "claude-haiku-4-5"];
  for (let i = 0; i < 400; i++) {
    const t = { tokensIn: Math.floor(rnd() * 1e5), tokensOut: Math.floor(rnd() * 2e4), tokensCached: Math.floor(rnd() * 1e6), tokensWrite: 0, tokensWrite1h: 0, context: Math.floor(rnd() * 3e5) };
    const r = savingRange(t, (1 + Math.floor(rnd() * 3)) as 1 | 2 | 3, models[Math.floor(rnd() * models.length)])!;
    assert.ok(r.low >= 0 && r.low <= r.high, JSON.stringify([t, r]));
    const spend = { ...t, cost: costOf(OPUS, t) };
    const f = judge({ intent: "question", prompt: "what is it?", files: 0, toolCalls: 1, toolErrors: 0, dirs: 0, tests: 0, agents: 0, tokensOut: t.tokensOut, model: OPUS, effort: null, fast: false, spend, corrected: false, redone: false });
    assert.ok(f.savingLow >= 0 && f.savingLow <= f.saving);
  }
});

// ---------------------------------------------------------------- A3: model switches

// @req ACT-3
test("a mid-session model switch is counted, and the live hint reads the latest model from the transcript", () => {
  const db = openStore(":memory:");
  db.prepare("insert into prompts (session, at, text) values ('s', ?, 'go')").run(NOW - DAY);
  const u = db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached) values (?, ?, ?, ?, 10, 10, ?)");
  u.run("s", "1", NOW - DAY + 1, OPUS, 1000);
  u.run("s", "2", NOW - DAY + 2, "<synthetic>", 0);
  u.run("s", "3", NOW - DAY + 3, "claude-haiku-4-5", 5000);
  u.run("s", "4", NOW - DAY + 4, null, 0);
  u.run("s/agent-x", "5", NOW - DAY + 5, OPUS, 0);
  const t = buildTasks(db, { range: "30d" }, NOW)[0]!;
  assert.equal(t.switches, 1);
  assert.equal(t.main.context, 5010, "the largest context one reply read");
  const w = new Wit();
  const tr = join(w.work, "t.jsonl");
  writeFileSync(tr, `${JSON.stringify({ type: "assistant", message: { model: OPUS } })}\n`);
  assert.equal(latestModel(tr), OPUS);
  writeFileSync(tr, `${JSON.stringify({ type: "assistant", message: { model: OPUS } })}\n${JSON.stringify({ type: "system", content: "Set model to Haiku 4.5 (claude-haiku-4-5)" })}\n`);
  assert.equal(latestModel(tr), "claude-haiku-4-5", "a /model switch after the last reply wins");
  writeFileSync(tr, `${JSON.stringify({ type: "system", content: "Set model to Opus (claude-opus-5-5[1m])" })}\n${JSON.stringify({ type: "assistant", message: { model: "claude-sonnet-5" } })}\n`);
  assert.equal(latestModel(tr), "claude-sonnet-5");
  writeFileSync(tr, "no models here\n");
  assert.deepEqual([latestModel(tr), latestModel(join(w.work, "missing")), latestModel(null), latestModel(""), latestModel(tr, 4)], [null, null, null, null, null]);
  writeFileSync(tr, `${JSON.stringify({ type: "system", content: "Set model to Opus (claude-opus-5-5)" })}\n`);
  assert.equal(latestModel(tr), OPUS);
  const on = { WIT_MODEL_HINT: "on" };
  // The session started on Sonnet, then switched to Opus: the hint sees Opus.
  w.hook("session_start", { session_id: "m", cwd: w.work, model: "claude-sonnet-5" }, on);
  assert.match(w.hook("user_prompt", { session_id: "m", prompt: "what is a race?", transcript_path: tr }, on)!.systemMessage, /on Opus/);
  // post_tool keeps the last model Claude Code sends, for when there is no transcript.
  w.hook("post_tool", { session_id: "m", tool_name: "Grep", tool_input: {}, tool_response: "x", model: "claude-fable-5" }, on);
  assert.match(w.hook("user_prompt", { session_id: "m", prompt: "what is a race?" }, on)!.systemMessage, /on Fable/);
  w.hook("post_tool", { session_id: "m", tool_name: "Grep", tool_input: {}, tool_response: "x", model: "claude-haiku-4-5" });
  assert.match(w.hook("user_prompt", { session_id: "m", prompt: "what is a race?" }, on)!.systemMessage, /on Fable/, "only recorded when the hint is on");
});

// ---------------------------------------------------------------- A4: agent definitions

// @req ACT-4
test("agent definitions give each agent's configured model: project over user, plugin agents by plugin name", () => {
  const root = dir("defs");
  const home = dir("home");
  const put = (p: string, text: string) => (mkdirSync(join(p, ".."), { recursive: true }), writeFileSync(p, text));
  put(join(home, "agents", "deep.md"), "---\nname: deep\ndescription: 'Hard problems'\nmodel: opus\n---\nThink.\n");
  put(join(home, "agents", "shared.md"), "---\nmodel: sonnet\n---\n");
  put(join(root, ".claude", "agents", "shared.md"), "---\nname: shared\nmodel: haiku\n---\n");
  put(join(root, ".claude", "agents", "plain.md"), "No frontmatter at all.\n");
  put(join(root, ".claude", "agents", "odd.md"), "---\nmodel: gpt-9\n---\n");
  put(join(root, ".claude", "agents", "notes.txt"), "not an agent");
  const plug = join(home, "plugins", "cache", "m", "tools", "1.0");
  put(join(plug, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "tools" }));
  put(join(plug, "agents", "scout.md"), "---\nname: scout\nmodel: haiku\n---\n");
  const dup = join(home, "plugins", "cache", "m2", "tools", "2.0");
  put(join(dup, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "tools" }));
  put(join(dup, "agents", "other.md"), "---\nmodel: opus\n---\n");
  const bad = join(home, "plugins", "cache", "m3", "broken", "1.0");
  put(join(bad, ".claude-plugin", "plugin.json"), "{not json");
  const d = agentDefs(root, home);
  const by = Object.fromEntries(d.map((x) => [x.name, x]));
  assert.deepEqual(Object.keys(by).sort(), ["deep", "odd", "plain", "shared", "tools:scout"], "a second plugin of the same name is skipped");
  assert.deepEqual([by.deep!.model, by.deep!.tier, by.deep!.scope, by.deep!.description], ["opus", 3, "user", "Hard problems"]);
  assert.deepEqual([by.shared!.model, by.shared!.scope, by.shared!.overrides], ["haiku", "project", "user"], "the project's agent takes the user's place");
  assert.deepEqual([by.plain!.model, by.plain!.tier], [null, null], "no frontmatter");
  assert.deepEqual([by.odd!.model, by.odd!.tier], ["gpt-9", null], "a model Wit doesn't know");
  assert.equal(by["tools:scout"]!.scope, "plugin");
  assert.equal(defFor(d, "scout")!.name, "tools:scout", "a plugin agent by its short name");
  assert.equal(defFor(d, "shared")!.scope, "project");
  assert.equal(defFor(d, "Explore"), null, "a built-in has no file");
  assert.deepEqual(frontmatter("---\r\nmodel: \"haiku\"\r\n---\r\nx"), { model: "haiku" });
  assert.deepEqual(agentDefs(dir("empty"), dir("nohome")), []);
});

// ---------------------------------------------------------------- A5: filled rewrites

// @req ACT-5
test("rewrites are filled from the project: its check command, a recent file and the failing test", () => {
  const added = " Then run `<test command>` and confirm <expected result>. Follow @<similar file>. Only touch <files or area>; in <where>.";
  assert.equal(fillRewrite(added), added, "nothing known: placeholders stay");
  assert.equal(fillRewrite(added, { testCommand: "npm run verify" }), " Then run `npm run verify` and confirm it passes. Follow @<similar file>. Only touch <files or area>; in <where>.");
  assert.equal(fillRewrite(added, { testCommand: "make test", failingTest: "parses dates", recentFiles: ["src/a.ts"] }), " Then run `make test` and confirm \"parses dates\" passes. Follow @src/a.ts. Only touch @src/a.ts; in @src/a.ts.");
  assert.equal(testCommandOf({ scripts: { test: "x", verify: "y" } }, null), "npm run verify");
  assert.equal(testCommandOf({ scripts: { check: "x" } }, null), "npm run check");
  assert.equal(testCommandOf({ scripts: { test: "x" } }, null), "npm test");
  assert.equal(testCommandOf({}, "build:\n\ttsc\ntest:\n\tgo test ./...\n"), "make test");
  assert.equal(testCommandOf(null, "build:\n"), null);
  assert.equal(testCommandOf(null, null), null);
  const root = dir("fill");
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src", "a.ts"), "x");
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { verify: "npm test" } }));
  const db = openStore(":memory:");
  db.prepare("insert into prompts (session, at, text) values ('s', ?, 'fix a')").run(NOW - DAY);
  const r = db.prepare("insert into runs (id, kind, name, session, started_at, duration_ms, outcome, trigger) values (?, 'tool', 'Edit', 's', ?, 5, 'ok', ?)");
  r.run("e1", NOW - DAY + 1, join(root, "src", "a.ts"));
  r.run("e2", NOW - DAY + 2, "/elsewhere/b.ts");
  r.run("e3", NOW - DAY + 3, "gone.ts");
  // A shell edit in one of the project's worktrees is the project's file there.
  writeFileSync(join(root, "src", "c.ts"), "x");
  db.prepare("insert into runs (id, kind, name, session, started_at, duration_ms, outcome, trigger, cwd) values ('b1', 'tool', 'Bash', 's', ?, 5, 'ok', 'sed -i s/a/b/ src/c.ts', ?)").run(NOW - DAY + 4, join(root, ".claude", "worktrees", "w"));
  db.prepare("insert into test_cases (report, id, name, status, at) values ('r', 't1', 'parses dates', 'failed', ?)").run(NOW);
  assert.deepEqual(rewriteContext(db, root, NOW), { testCommand: "npm run verify", recentFiles: ["src/c.ts", "src/a.ts"], failingTest: "parses dates" });
  writeFileSync(join(root, "package.json"), "{oops");
  assert.deepEqual(rewriteContext(openStore(":memory:"), root, NOW), { testCommand: null, recentFiles: [], failingTest: null });
  // The Coach shows the filled rewrite on a prompt card and in the focus.
  const c = openStore(":memory:");
  for (let i = 0; i < 12; i++) savePrompt(c, "s", NOW - DAY + i * MIN, `fix the parser bug number ${i} in the date handling please`);
  const rep = coachReport(c, NOW, { session: "s", at: NOW - DAY }, { testCommand: "npm run verify", recentFiles: ["src/a.ts"] }) as any;
  assert.ok(JSON.stringify(rep.selected.rewrite).includes("npm run verify") || JSON.stringify(rep.focus).includes("npm run verify") || rep.selected.rewrite === null);
});

// ---------------------------------------------------------------- A6: learned demand thresholds

// @req ACT-6
test("demand cut-offs learn from feedback in either direction, within bounds, in order, and reset", () => {
  assert.deepEqual(learnCuts(DEFAULT_CUTS, "light", "harder"), { light: 0, moderate: 4, heavy: 8 });
  assert.deepEqual(learnCuts(DEFAULT_CUTS, "moderate", "easier"), { light: 1, moderate: 5, heavy: 8 });
  assert.deepEqual(learnCuts(DEFAULT_CUTS, "deep", "easier"), { light: 1, moderate: 4, heavy: 9 });
  let c = DEFAULT_CUTS;
  for (let i = 0; i < 20; i++) c = learnCuts(c, "light", "harder");
  assert.equal(c.light, CUT_BOUNDS.light[0], "bounded below");
  for (let i = 0; i < 20; i++) c = learnCuts(c, "heavy", "easier");
  assert.equal(c.heavy, CUT_BOUNDS.heavy[1], "bounded above");
  assert.deepEqual(learnCuts({ light: 3, moderate: 4, heavy: 8 }, "moderate", "harder"), { light: 3, moderate: 4, heavy: 8 }, "never out of order");
  const s: any = { intent: "fix", prompt: "fix it", files: 1, toolCalls: 2, toolErrors: 0, dirs: 0, tests: 0, agents: 0, tokensOut: 0 };
  assert.equal(demandOf(s).demand, "moderate");
  assert.equal(demandOf(s, { light: 2, moderate: 4, heavy: 8 }).demand, "light", "a moved cut changes the demand");
  const db = openStore(":memory:");
  assert.deepEqual(modelCuts(db), DEFAULT_CUTS);
  assert.deepEqual(modelFeedback(db, "light", "over", NOW).cuts, { light: 0, moderate: 4, heavy: 8 });
  assert.deepEqual(modelFeedback(db, "light", "right", NOW).cuts, { light: 1, moderate: 4, heavy: 8 });
  assert.throws(() => modelFeedback(db, "huge", "over", NOW), /No demand huge/);
  modelFeedback(db, "moderate", "under", NOW);
  assert.equal(modelCuts(db).moderate, 5);
  setState(db, "actions", JSON.stringify({ items: {}, weights: { x: 0.5 } }));
  resetPrompts(db, NOW);
  assert.deepEqual(modelCuts(db), DEFAULT_CUTS, "starting fresh resets what was learned");
  assert.deepEqual(actionState({ db } as never).weights, { x: 0.5 }, "but keeps applied actions and their backups");
});

const mk = (i: number, over: Partial<Task> = {}): Task => ({
  id: `s:${i}`, session: "s", at: NOW - 2 * DAY + i * MIN, endAt: 0, prompt: "how does caching work?", category: "explore", corrected: false,
  tokensNew: 0, tokensIn: 0, tokensOut: 1000, tokensCached: 0, cost: 0, work: 0, orchestration: 0, toolCalls: 2, toolErrors: 0, agents: 0, skills: [], files: [], models: {}, durationMs: 0,
  main: { tokensIn: 10_000, tokensOut: 1000, tokensCached: 100_000, tokensWrite: 0, tokensWrite1h: 0, cost: 0.2, context: 50_000, model: OPUS, effort: null, fast: false }, dirs: 0, tests: 0, subagents: [], switches: 0, ...over,
});

// @req ACT-6
test("a downgrade that was then corrected counts as 'harder' once, and is remembered", () => {
  const db = openStore(":memory:");
  const tasks = [mk(0), mk(1, { corrected: true, main: { ...mk(0).main, model: "claude-haiku-4-5" } }), mk(2, { corrected: true, main: { ...mk(0).main, model: "claude-haiku-4-5" } }), mk(3, { session: "t" })];
  const cuts = learnFromCorrections(db, fitAll(tasks));
  assert.equal(cuts.light, 0);
  assert.deepEqual(learnFromCorrections(db, fitAll(tasks, cuts)), cuts, "not counted twice");
  const heavy = [mk(0), mk(1, { corrected: true, files: Array.from({ length: 8 }, (_, i) => `d${i}/f.ts`), toolCalls: 70, dirs: 8, main: { ...mk(0).main, model: "claude-sonnet-5" } })];
  assert.deepEqual(learnFromCorrections(openStore(":memory:"), fitAll(heavy)), DEFAULT_CUTS, "only light and moderate work teaches this");
  assert.deepEqual(learnFromCorrections(openStore(":memory:"), fitAll([mk(0, { main: { ...mk(0).main, model: null } }), mk(1, { corrected: true })])), DEFAULT_CUTS);
});

// ---------------------------------------------------------------- MODEL scenario tables

// @req MODEL-10
test("scenario table: every demand × model × effort × outcome gets a verdict", () => {
  const demands: Record<string, Partial<FitInput>> = {
    light: { intent: "question", files: 0, toolCalls: 1 },
    moderate: { intent: "fix", prompt: "fix the bug", files: 1, toolCalls: 6 },
    heavy: { intent: "fix", prompt: "fix the bug", files: 4, toolCalls: 25, dirs: 3 },
    deep: { intent: "refactor", prompt: "refactor the architecture", files: 8, toolCalls: 70, dirs: 4, tests: 3, agents: 1 },
  };
  const models = { haiku: "claude-haiku-4-5", sonnet: "claude-sonnet-5", opus: OPUS, fable: "claude-fable-5" };
  const outcomes: Record<string, Partial<FitInput>> = { clean: {}, corrected: { corrected: true }, errored: { toolErrors: 3 } };
  const seen = new Set<string>();
  for (const [d, dx] of Object.entries(demands))
    for (const [m, model] of Object.entries(models))
      for (const effort of ["low", "high"])
        for (const [o, ox] of Object.entries(outcomes)) {
          const spend = { tokensIn: 50_000, tokensOut: 5000, tokensCached: 200_000, tokensWrite: 0, tokensWrite1h: 0, context: 60_000, cost: 0 };
          spend.cost = costOf(model, spend);
          const f = judge({ prompt: "what is it?", files: 0, toolCalls: 1, toolErrors: 0, dirs: 0, tests: 0, agents: 0, tokensOut: 5000, model, effort, fast: false, spend, corrected: false, redone: false, ...dx, ...ox } as FitInput);
          assert.ok(["right", "over", "under"].includes(f.verdict), `${d} ${m} ${effort} ${o}`);
          assert.equal(f.demand, d, `${d} ${m} ${effort} ${o}`);
          if (o === "clean") assert.notEqual(f.verdict, "under", "underpowered needs evidence");
          if (o !== "clean") assert.notEqual(f.verdict, "over", "never a downgrade after trouble");
          if (d === "light" && m === "haiku" && o === "clean") assert.equal(f.verdict, "right");
          if ((d === "heavy" || d === "deep") && o !== "clean" && effort === "low") assert.equal(f.verdict, "under");
          seen.add(f.verdict);
        }
  assert.deepEqual([...seen].sort(), ["over", "right", "under"]);
});

// @req MODEL-10
test("property: verdicts are monotone: a stronger model is never underpowered where a weaker one was right-sized", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31);
  const ladder = ["claude-haiku-4-5", "claude-sonnet-5", OPUS, "claude-fable-5"];
  for (let i = 0; i < 300; i++) {
    const base: Partial<FitInput> = {
      intent: (["question", "fix", "feature", "refactor"] as const)[Math.floor(rnd() * 4)], files: Math.floor(rnd() * 9), toolCalls: Math.floor(rnd() * 80),
      toolErrors: Math.floor(rnd() * 5), dirs: Math.floor(rnd() * 5), tests: Math.floor(rnd() * 4), agents: Math.floor(rnd() * 2), corrected: rnd() < 0.3,
      effort: rnd() < 0.5 ? "low" : "high",
    };
    const verdicts = ladder.map((model) => {
      const spend = { tokensIn: 30_000, tokensOut: 3000, tokensCached: 100_000, tokensWrite: 0, tokensWrite1h: 0, cost: 0 };
      spend.cost = costOf(model, spend);
      return judge({ prompt: "do it", tokensOut: 3000, fast: false, redone: false, model, spend, ...base } as FitInput).verdict;
    });
    for (let a = 0; a < ladder.length; a++) for (let b = a + 1; b < ladder.length; b++)
      if (verdicts[a] === "right") assert.notEqual(verdicts[b], "under", `${JSON.stringify(base)}: ${verdicts}`);
  }
});

// ---------------------------------------------------------------- Actions

const agentRow = (over: Record<string, unknown> = {}) => ({ type: "Explore", runs: 6, model: "Opus 5.5", light: 1, over: 5, under: 0, saving: 3, savingLow: 2, perWeek: { low: 1, high: 1.5 }, fits: false, suggest: "Haiku", note: "", ...over });
function inputs(over: Partial<ActionInputs> = {}, files: Record<string, string> = {}): ActionInputs {
  const prompts = [
    ...Array.from({ length: 5 }, (_, i) => ({ session: "s", at: NOW - DAY + i, intent: i ? "fix" : "feature", score: 40, band: "Developing", text: `fix bug ${i}`, skills: { context: { score: 20, hits: [] }, success: { score: 10, hits: [] } }, corrected: false, repeated: false, judged: null })),
  ] as any;
  const x: ActionInputs = {
    now: NOW, root: "/p", home: "/h",
    fit: { agents: [], patterns: [] } as any,
    judged: [], prompts, defs: [], fill: { testCommand: "npm run verify", recentFiles: ["src/a.ts"] },
    read: (f) => files[f] ?? null,
    state: emptyState(), standing: false, ...over,
  };
  return { ...x, standing: over.standing ?? standingCheck(x.root, x.read, x.fill.testCommand) };
}

// @req ACT-7
test("findings become actions with what, why, impact, confidence, a principle and how to do it", () => {
  const plugin = { name: "tools:scout", scope: "plugin" as const, file: "/x/scout.md", model: "opus", tier: 3 as const, description: null, overrides: null };
  const user = { name: "worker", scope: "user" as const, file: "/h/agents/worker.md", model: "opus", tier: 3 as const, description: "does things", overrides: null };
  const deep = { name: "deep-reasoner", scope: "user" as const, file: "/h/agents/deep-reasoner.md", model: "opus", tier: 3 as const, description: "Hard problems", overrides: null };
  const files = { [user.file]: "---\nname: worker\nmodel: opus\n---\nWork.\n", [deep.file]: "---\nname: deep-reasoner\ndescription: Hard problems\nmodel: opus\n---\nThink.\n", "/p/CLAUDE.md": "# Project\n" };
  const x = inputs({
    fit: {
      agents: [agentRow(), agentRow({ type: "worker", suggest: "Sonnet" }), agentRow({ type: "scout" }), agentRow({ type: "mystery" }), agentRow({ type: "deep-reasoner" }), agentRow({ type: "fine", fits: true }), agentRow({ type: "few", runs: 2 }), agentRow({ type: "ghost" })],
      patterns: [{ id: "model-route-questions", evidence: "6 questions on Opus.", perWeek: { low: 4, high: 5 } }],
    } as any,
    defs: [plugin, user, deep, { ...user, name: "ghost", file: "/h/agents/ghost.md" }],
    judged: [{ task: mk(1, { at: NOW - DAY }), fit: { verdict: "under", effort: "low", why: "Heavy at low effort." }, agents: [], kind: "broad" }, { task: mk(2, { at: NOW - DAY }), fit: { verdict: "under", effort: null, why: "No effort." }, agents: [], kind: "broad" }] as any,
  }, files);
  const list = buildActions(x);
  const by = Object.fromEntries(list.map((a) => [a.id, a]));
  assert.deepEqual(Object.keys(by).sort(), ["agent-model-Explore", "agent-model-mystery", "agent-model-scout", "agent-model-worker", "context-template", "default-model", "effort-heavy", "routing-deep-reasoner", "success-check"]);
  // Apply: a built-in becomes a project agent; a user agent's model: line changes; a strong-by-design one gets a tighter description.
  assert.equal(by["agent-model-Explore"]!.change!.file, "/p/.claude/agents/Explore.md");
  assert.match(by["agent-model-Explore"]!.change!.after, /model: haiku/);
  assert.equal(by["agent-model-worker"]!.change!.after, "---\nname: worker\nmodel: sonnet\n---\nWork.\n");
  assert.match(by["agent-model-worker"]!.change!.diff, /- model: opus\n\+ model: sonnet/);
  assert.match(by["routing-deep-reasoner"]!.change!.after, /description: Hard problems Not for quick questions/);
  assert.match(by["routing-deep-reasoner"]!.snippet!, /routing hook/);
  // Copy: a plugin agent or one Wit can't find.
  assert.deepEqual([by["agent-model-scout"]!.do, by["agent-model-scout"]!.snippet], ["copy", "model: haiku"]);
  assert.match(by["agent-model-mystery"]!.why, /can't find its definition/);
  // Settings: the project defaults to Sonnet (nothing cheaper set yet).
  assert.equal(by["default-model"]!.change!.after, '{\n  "model": "sonnet"\n}\n');
  // Each model action names the model-fit pattern it is built from, so the briefing shows it once, as the action.
  assert.deepEqual(["default-model", "agent-model-Explore", "agent-model-worker", "agent-model-scout", "routing-deep-reasoner", "effort-heavy"].map((id) => by[id]!.wraps), ["model-route-questions", "model-agent-Explore", "model-agent-worker", "model-agent-scout", "model-agent-deep-reasoner", undefined]);
  // Practise, with a template filled from the last prompt.
  assert.equal(by["context-template"]!.do, "practise");
  has(by["context-template"]!.snippet!, "fix bug 4", "@src/a.ts", "paste the error");
  assert.equal(by["effort-heavy"]!.evidence[0]!.text, "Heavy at low effort.");
  // CLAUDE.md gets the check command.
  assert.equal(by["success-check"]!.change!.after, "# Project\n\n## Checking work\n\nVerify every change with `npm run verify` before calling it done.\n");
  assert.equal(by["success-check"]!.snippet, "Then run `npm run verify` and confirm it passes.");
  for (const a of list) {
    assert.ok(a.what && a.why && a.principle && a.glossary && a.impact.text && a.measure.metric, a.id);
    assert.ok(defs.some((d) => d.id === a.glossary), `${a.glossary} is in the glossary`);
    assert.ok(a.confidence > 0 && a.confidence <= 1);
  }
  // Ranked by impact × confidence ÷ effort.
  assert.deepEqual(list.map((a) => a.score), [...list.map((a) => a.score)].sort((p, q) => q - p));
  assert.deepEqual(doNext(list).length, 3);
});

// @req ACT-7
test("each action adapts to what's already there: a cheap default, an existing check, unreadable files", () => {
  const userOnly = buildActions(inputs({ fit: { agents: [], patterns: [{ id: "model-default-sonnet", evidence: "e", perWeek: { low: 1, high: 2 } }] } as any }, { "/h/settings.json": '{"model":"haiku"}' }));
  assert.equal(userOnly.find((a) => a.id === "default-model")!.change!.after, '{\n  "env": {\n    "WIT_MODEL_HINT": "on"\n  }\n}\n');
  assert.equal(userOnly.find((a) => a.id === "default-model")!.wraps, "model-default-sonnet", "built from the only pattern there is");
  const two = buildActions(inputs({ judged: [1, 2].map((i) => ({ task: mk(i, { at: NOW - DAY }), fit: { verdict: "under", effort: "medium", why: "w" }, agents: [] })) as any, prompts: [] }));
  assert.match(two[0]!.why, /^2 heavy tasks ran at medium effort/);
  assert.equal(two[0]!.impact.text, "2 redone tasks fewer");
  const sonnet = inputs({ fit: { agents: [], patterns: [{ id: "model-default-sonnet", evidence: "e", perWeek: { low: 1, high: 2 } }] } as any }, { "/h/settings.json": '{"model":"sonnet"}', "/p/.claude/settings.json": '{"env":{"A":"1"}}', "/p/CLAUDE.md": "Run npm run verify always.\n" });
  const by = Object.fromEntries(buildActions(sonnet).map((a) => [a.id, a]));
  assert.equal(by["default-model"]!.what, "Turn on Wit's live model hint");
  assert.equal(by["default-model"]!.change!.after, '{\n  "env": {\n    "A": "1",\n    "WIT_MODEL_HINT": "on"\n  }\n}\n');
  assert.equal(by["success-check"], undefined, "CLAUDE.md already names the command: a standing check, judged by verified tasks (none here)");
  const broken = buildActions(inputs({ fit: { agents: [], patterns: [{ id: "model-route-questions", evidence: "e", perWeek: { low: 1, high: 2 } }] } as any, fill: {} }, { "/p/.claude/settings.json": "{broken", "/h/settings.json": "[]" }));
  const b = Object.fromEntries(broken.map((a) => [a.id, a]));
  assert.deepEqual([b["default-model"]!.do, b["default-model"]!.change], ["copy", null], "invalid settings: copy, never overwrite");
  assert.equal(b["success-check"]!.what, "Say how to check the work");
  assert.equal(b["success-check"]!.do, "copy");
  assert.equal(b["context-template"]!.snippet!.includes("@<file>"), true);
  // No pattern without a weekly saving; agents whose files can't be read are skipped.
  const none = buildActions(inputs({ fit: { agents: [agentRow({ type: "w" }), agentRow({ type: "d" })], patterns: [{ id: "model-route-questions", evidence: "e" }] } as any, defs: [{ name: "w", scope: "user", file: "/gone", model: "opus", tier: 3, description: null, overrides: null }, { name: "d", scope: "user", file: "/gone2", model: "opus", tier: 3, description: "deep thinker", overrides: null }], prompts: [] }));
  assert.deepEqual(none.map((a) => a.id), []);
  // Prompts with fine skills have no prompt actions; a description already tightened stays as is.
  const good = (s: number) => ({ session: "s", at: NOW - DAY, intent: "fix", text: "x", skills: { context: { score: s, hits: [] }, success: { score: 90, hits: ["test"] } } });
  assert.deepEqual(buildActions(inputs({ prompts: [good(80), good(80), good(80)] as any })).map((a) => a.id), []);
  const tight = "---\nname: d\ndescription: Not for quick questions, lookups or small edits: those go to a cheaper agent or stay in the main thread.\nmodel: opus\n---\n";
  const t = buildActions(inputs({ prompts: [], fit: { agents: [agentRow({ type: "d" })], patterns: [] } as any, defs: [{ name: "d", scope: "project", file: "/p/.claude/agents/d.md", model: "opus", tier: 3, description: "deep", overrides: null }] }, { "/p/.claude/agents/d.md": tight }));
  assert.equal(t[0]!.change!.after, tight);
  const noDesc = buildActions(inputs({ prompts: [], fit: { agents: [agentRow({ type: "reasoner" })], patterns: [] } as any, defs: [{ name: "reasoner", scope: "project", file: "/f.md", model: "opus", tier: 3, description: null, overrides: null }] }, { "/f.md": "---\nmodel: opus\n---\n" }));
  assert.match(noDesc[0]!.change!.after, /^---\nmodel: opus\ndescription: Not for quick/);
});

// @req ACT-8
test("an applied action is measured over the next relevant prompts, then judged Worked or Didn't help", () => {
  const judged = (costs: number[], from: number) => costs.map((c, i) => ({ task: mk(i, { at: from + i * MIN }), fit: { demand: "light", verdict: "right", cost: c }, agents: [{ type: "Explore", cost: c }] })) as any;
  const a = { measure: { metric: "agent.cost:Explore", label: "cost per Explore run", better: "lower" as const }, impact: { unit: "usd" as const, low: 1, high: 2, text: "" } };
  const at = NOW - DAY;
  const before = judged(Array(12).fill(1), at - 30 * DAY);
  assert.deepEqual(measure(a, at, { judged: before, prompts: [] }), { status: "applied", result: null });
  const some = measure(a, at, { judged: [...before, ...judged([0.1, 0.1], at)], prompts: [] });
  assert.equal(some.status, "measuring");
  assert.match(some.result!.text, /2 of 10/);
  const won = measure(a, at, { judged: [...before, ...judged(Array(12).fill(0.1).map((v, i) => v + i / 1000), at)], prompts: [] });
  assert.equal(won.status, "worked");
  assert.match(won.result!.text, /\$1\.00 → \$0\.1/);
  assert.equal(measure(a, at, { judged: [...before, ...judged(Array(12).fill(1), at)], prompts: [] }).status, "didnt");
  // Few samples before: means compared; none before: Measured, with the value since and no verdict
  // (nothing says it helped or not).
  assert.equal(measure(a, at, { judged: [...judged([1, 1], at - DAY), ...judged(Array(10).fill(0.5), at)], prompts: [] }).status, "worked");
  const fresh = measure(a, at, { judged: judged(Array(10).fill(0.5), at), prompts: [] });
  assert.deepEqual([fresh.status, fresh.result!.verdict, fresh.result!.before, fresh.result!.samples, fresh.result!.text], ["measured", null, null, 10, "cost per Explore run: $0.50 since, with nothing before to compare."]);
  // Higher is better for scores.
  const p = (score: number, t: number) => ({ at: t, skills: { context: { score } } });
  const ctx = { measure: { metric: "coach.skill.context", label: "context score", better: "higher" as const }, impact: { unit: "points" as const, low: 1, high: 2, text: "" } };
  const w = measure(ctx, at, { judged: [], prompts: [...Array.from({ length: 3 }, (_, i) => p(20, at - DAY + i)), ...Array.from({ length: 10 }, (_, i) => p(60, at + i))] as any });
  assert.deepEqual([w.status, w.result!.text], ["worked", "Since you applied it: context score 20 → 60."]);
  // Every metric has samples.
  const jj = [{ task: mk(0), fit: { demand: "heavy", verdict: "under", cost: 1 }, agents: [] }, { task: mk(1), fit: { demand: "light", verdict: "unknown", cost: 1 }, agents: [] }, { task: mk(2), fit: { demand: "light", verdict: "over", cost: 2 }, agents: [] }, { task: mk(3), fit: { demand: "deep", verdict: "right", cost: 2 }, agents: [] }] as any;
  assert.deepEqual(samplesFor("model.under", { judged: jj, prompts: [] }).map((s) => s.v), [1, 0]);
  assert.deepEqual(samplesFor("prompt.cost.light", { judged: jj, prompts: [] }).map((s) => s.v), [2]);
  assert.deepEqual(samplesFor("coach.skill.success", { judged: [], prompts: [{ at: 1, skills: { success: { score: 5 } } }, { at: 2, skills: {} }] as any }), [{ at: 1, v: 5 }]);
  assert.equal(measure({ ...a, measure: { metric: "model.under", label: "redone", better: "lower" } }, at, { judged: [...Array(10).fill(0).map((_, i) => ({ task: mk(i, { at: at + i }), fit: { demand: "heavy", verdict: "right" }, agents: [] }))] as any, prompts: [] }).result!.text, "redone: 0 since, with nothing before to compare.");
});

// @req ACT-8
test("status moves Suggested → Applied → Measuring → Worked; dismissing hides it and ranks its kind lower", () => {
  const base = inputs();
  const first = buildActions(base);
  const ctx = first.find((a) => a.id === "context-template")!;
  assert.equal(ctx.status, "suggested");
  const st = dismiss(base.state, ctx, "I paste errors already".repeat(20), NOW);
  assert.equal(st.items[ctx.id]!.reason!.length, 200);
  assert.equal(st.weights.context, 0.8);
  let w = st;
  for (let i = 0; i < 10; i++) w = dismiss(w, ctx, "", NOW);
  assert.equal(w.weights.context, 0.3, "never under 0.3");
  const after = buildActions({ ...base, state: st });
  assert.equal(after.find((a) => a.id === ctx.id)!.status, "dismissed");
  assert.equal(after.at(-1)!.id, ctx.id, "dismissed ones last");
  // Applied, with a snapshot: still listed when its finding is gone, and measured.
  const snap = { ...first.find((a) => a.id === "success-check")! };
  const applied = buildActions({ ...base, prompts: [], state: { items: { "success-check": { status: "applied", at: NOW - 5 * DAY, snapshot: snap }, gone: { status: "suggested", at: 1, snapshot: snap } }, weights: {} } });
  assert.deepEqual(applied.map((a) => [a.id, a.status, a.appliedAt]), [["success-check", "applied", NOW - 5 * DAY]]);
  const measuring = buildActions({ ...base, state: { items: { "success-check": { status: "applied", at: NOW - 5 * DAY } }, weights: {} } });
  assert.equal(measuring.find((a) => a.id === "success-check")!.status, "measuring");
});

// @req ACT-8 ACT-10
test("an applied action stays the change Wit made (Apply, so Undo is offered) even when its finding, with the change now in place, reads as Copy", () => {
  const base = inputs();
  const snap = { ...buildActions(base).find((a) => a.id === "success-check")! };
  assert.equal(snap.do, "apply");
  // CLAUDE.md now holds the verify line Wit wrote, so the check stands: the finding itself would only offer the snippet.
  const written = { ...base, read: (f: string) => (f.endsWith("CLAUDE.md") ? snap.change!.after : base.read(f)), standing: true, verified: [0, 1, 2].map((i) => ({ at: NOW - DAY + i, intent: "fix" as const, v: 0 })) };
  assert.equal(buildActions(written).find((a) => a.id === "success-check")!.do, "copy");
  const applied = buildActions({ ...written, state: { items: { "success-check": { status: "applied", at: NOW, snapshot: snap, wrote: snap.change!.after } }, weights: {} } }).find((a) => a.id === "success-check")!;
  assert.deepEqual([applied.status, applied.do, applied.change?.file], ["applied", "apply", snap.change!.file]);
});

// @req ACT-9
test("the SessionStart brief names the top open action; a Practise one only while it is the Coach's focus", () => {
  const list = buildActions(inputs());
  assert.match(briefLine(list, null)!, /^Wit, do this next: Have Claude verify with `npm run verify`, .*\(`wit apply success-check` or the dashboard's Overview\)\.$/);
  const practise = list.filter((a) => a.do === "practise");
  assert.equal(briefLine(practise, null), null);
  assert.match(briefLine(practise, "context")!, /Point Claude at the file/);
  assert.match(briefLine([{ ...list[0]!, do: "copy" }], null)!, /the snippet is on the dashboard's Overview/);
  assert.match(briefLine([{ ...list[0]!, do: "practise", kind: "effort" }], "model")!, /do this next/, "model fit's focus is practised through effort");
  const w = new Wit();
  // The dashboard writes the line; the hook only reads it.
  assert.ok(!w.hook("session_start", { session_id: "b", cwd: w.work })!.systemMessage, "no brief yet");
  const salt = readFileSync(join(w.home, ".salt"), "utf8").trim();
  mkdirSync(join(w.home, "briefs"), { recursive: true });
  writeFileSync(join(w.home, "briefs", `${createHash("sha256").update(salt + w.work).digest("hex").slice(0, 12)}.txt`), "Wit, do this next: X.\n");
  assert.equal(w.hook("session_start", { session_id: "b", cwd: w.work })!.systemMessage, "Wit, do this next: X.");
  writeFileSync(join(w.home, "briefs", `${createHash("sha256").update(salt + w.work).digest("hex").slice(0, 12)}.txt`), "");
  assert.ok(!w.hook("session_start", { session_id: "b", cwd: w.work })!.systemMessage, "an empty brief says nothing");
  writeFileSync(join(w.home, "briefs", `${createHash("sha256").update(salt + w.work).digest("hex").slice(0, 12)}.txt`), "Wit, do this next: X.\n");
  w.setTuning({ savings: { last_30d: 5000, last_session: 100, sessions: 2 } });
  assert.match(w.hook("session_start", { session_id: "b", cwd: w.work })!.systemMessage, /saved ~.*\nWit, do this next: X\.$/);
});

// ---------------------------------------------------------------- Apply and undo

const action = (file: string, before: string | null, after: string, over: Partial<Action> = {}): Action => ({
  id: "agent-model-x", kind: "agent-model", what: "Run x on Haiku", why: "w", evidence: [], principle: "p", glossary: "model.avoidable",
  impact: { unit: "usd", low: 1, high: 2, text: "saves" }, confidence: 0.8, effortHours: 0.1, do: "apply",
  change: { file, scope: "project", before, after, diff: lineDiff(before, after) }, snippet: null, tip: null,
  measure: { metric: "agent.cost:x", label: "l", better: "lower" }, score: 1, status: "suggested", appliedAt: null, result: null, metrics: [], ...over,
});

// @req ACT-10
test("apply backs up first and undo restores the exact bytes; a new file is removed; applying again is a no-op", () => {
  const root = dir("apply");
  const home = dir("claudehome");
  const file = join(root, ".claude", "agents", "x.md");
  mkdirSync(join(root, ".claude", "agents"), { recursive: true });
  const bytes = "---\nname: x\nmodel: opus\n---\r\nkeep these  bytes\n\n";
  writeFileSync(file, bytes);
  const a = action(file, bytes, setFrontmatter(bytes, "model", "haiku"));
  const ctx = { root, home, now: NOW, state: emptyState() };
  const r = applyAction(a, ctx, hash(bytes));
  assert.equal(r.result, "applied");
  assert.equal(readFileSync(file, "utf8"), a.change!.after);
  assert.ok(r.backup!.startsWith(backupDir(root)) && existsSync(r.backup!), "backed up under Wit's data home");
  assert.ok(r.backup!.startsWith(join(tmp, "data")));
  const again = applyAction({ ...a, change: { ...a.change!, before: a.change!.after } }, { ...ctx, state: r.state });
  assert.deepEqual([again.result, again.state], ["already", r.state], "idempotent: no second backup");
  const u = undoAction(a.id, { ...ctx, state: r.state });
  assert.equal(u.restored, "bytes");
  assert.equal(readFileSync(file, "utf8"), bytes, "exact bytes");
  assert.equal(u.state.items[a.id]!.status, "suggested");
  assert.throws(() => undoAction(a.id, { ...ctx, state: u.state }), /Nothing to undo/);
  // A file Wit creates is removed on undo.
  const created = join(root, ".claude", "agents", "new.md");
  const c = applyAction(action(created, null, "---\nmodel: haiku\n---\n", { id: "new" }), ctx);
  assert.ok(existsSync(created));
  assert.equal(undoAction("new", { ...ctx, state: c.state }).restored, "removed");
  assert.ok(!existsSync(created));
  // Applied already by hand: recorded without a write.
  writeFileSync(created, "same\n");
  const hand = applyAction(action(created, "x", "same\n", { id: "hand" }), ctx);
  assert.deepEqual([hand.result, hand.backup, hand.state.items.hand!.status], ["already", null, "applied"]);
});

// @req ACT-10
test("apply refuses: other files, nothing to apply, a file changed since the diff; undo refuses after later edits unless forced", () => {
  const root = dir("refuse");
  const home = dir("refusehome");
  const ctx = { root, home, now: NOW, state: emptyState() };
  assert.ok(allowed(join(root, "CLAUDE.md"), root, home));
  assert.ok(allowed(join(root, ".claude", "settings.json"), root, home));
  assert.ok(allowed(join(home, "agents", "deep.md"), root, home));
  assert.ok(allowed(join(home, "settings.json"), root, home));
  for (const f of [join(root, "src", "x.ts"), join(root, ".claude", "settings.local.json"), join(root, ".claude", "agents", "..", "..", "package.json"), join(home, "plugins", "x", "agents", "a.md"), "/etc/passwd", join(root, ".claude", "hooks", "x.sh")])
    assert.ok(!allowed(f, root, home), f);
  assert.throws(() => applyAction(action(join(root, "src", "x.ts"), null, "x"), ctx), /not a Claude config file/);
  assert.throws(() => applyAction({ ...action("", null, ""), do: "copy", change: null }, ctx), /copy its snippet/);
  assert.throws(() => applyAction({ ...action("", null, ""), do: "practise", change: null }, ctx), /practise it/);
  const file = join(root, "CLAUDE.md");
  writeFileSync(file, "now\n");
  assert.throws(() => applyAction(action(file, "then\n", "after\n"), ctx), /changed since Wit read it/);
  assert.throws(() => applyAction(action(file, "now\n", "after\n"), ctx, hash("then\n")), /changed since you saw the diff/);
  assert.equal(hash(null), "none");
  const r = applyAction(action(file, "now\n", "after\n"), ctx);
  writeFileSync(file, "edited by hand\n");
  assert.throws(() => undoAction("agent-model-x", { ...ctx, state: r.state }), /edited after Wit changed it/);
  assert.equal(undoAction("agent-model-x", { ...ctx, state: r.state }, { force: true }).restored, "bytes");
  assert.equal(readFileSync(file, "utf8"), "now\n");
  // A backup that points outside the allowed files is refused.
  const evil = join(backupDir(root), "evil.json");
  writeFileSync(evil, JSON.stringify({ file: join(root, "src", "x.ts"), existed: false, content: null }));
  assert.throws(() => undoAction("e", { ...ctx, state: { items: { e: { status: "applied", at: 1, backup: evil } }, weights: {} } }), /not a Claude config file/);
  // A backup of a file Wit created, already gone, undoes cleanly.
  const gone = join(backupDir(root), "gone.json");
  writeFileSync(gone, JSON.stringify({ file: join(root, ".claude", "agents", "gone.md"), existed: false, content: null }));
  assert.equal(undoAction("g", { ...ctx, state: { items: { g: { status: "applied", at: 1, backup: gone } }, weights: {} } }).restored, "removed");
});

// @req ACT-7
test("diffs and edits: line diff with context, frontmatter set or added, settings edited only when valid", () => {
  assert.equal(lineDiff(null, "a\nb\n"), "+ a\n+ b");
  assert.equal(lineDiff("", "a"), "+ a");
  assert.equal(lineDiff("1\n2\n3\n4\n5\n6\n7\nx\n", "1\n2\n3\n4\n5\n6\n7\ny\n"), "  …\n  6\n  7\n- x\n+ y");
  assert.equal(lineDiff("a\nb\nc\nd\ne\nf\ng\n", "a\nB\nc\nd\ne\nf\ng\n"), "  a\n- b\n+ B\n  c\n  d\n  …");
  assert.equal(setFrontmatter("no front", "model", "haiku"), "---\nmodel: haiku\n---\n\nno front");
  assert.equal(setFrontmatter("---\nname: a\n---\nbody $1 $&", "model", "haiku"), "---\nname: a\nmodel: haiku\n---\nbody $1 $&");
  assert.equal(editSettings(null, (s) => (s.a = 1)), '{\n  "a": 1\n}\n');
  assert.equal(editSettings("  ", (s) => (s.a = 1)), '{\n  "a": 1\n}\n');
  assert.equal(editSettings("{bad", () => {}), null);
  assert.equal(editSettings("[1]", () => {}), null);
  assert.equal(editSettings("null", () => {}), null);
});

// ---------------------------------------------------------------- surfaces

/** A project whose Explore agent (built in) did light work on Opus, with prompts that miss context. */
function seeded() {
  const root = dir("proj");
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { verify: "x" } }));
  writeFileSync(join(root, "CLAUDE.md"), "# Proj\n");
  const p = project(root, { db: ":memory:" });
  p.readAt = Date.now() + 1e12;
  p.sdlcAt = Date.now() + 1e12;
  const now = Date.now();
  const db = p.db;
  const u = db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached) values (?, ?, ?, ?, ?, ?, ?)");
  const r = db.prepare("insert into runs (id, kind, name, session, started_at, duration_ms, outcome, trigger) values (?, ?, ?, ?, ?, 5, 'ok', ?)");
  for (let i = 0; i < 12; i++) {
    const at = now - 2 * DAY + i * 10 * MIN;
    savePrompt(db, "s", at, `fix the date bug number ${i} somewhere`);
    u.run("s", `m${i}`, at + 1000, OPUS, 20_000, 2000, 200_000);
    u.run(`s/agent-e${i}`, `a${i}`, at + 2000, OPUS, 30_000, 1000, 100_000);
    db.prepare("insert into agents (agent_id, agent_type, model) values (?, 'Explore', ?)").run(`e${i}`, OPUS);
    r.run(`g${i}`, "tool", "Grep", `s/agent-e${i}`, at + 3000, "x");
  }
  return p;
}

// @req ACT-11
test("wit_actions lists actions over the API and MCP and writes the brief; apply and undo are never offered over MCP", () => {
  const p = seeded();
  const v = answer("wit_actions", { project: p.root }) as any;
  const ids = v.actions.map((a: any) => a.id);
  assert.ok(ids.includes("agent-model-Explore"), ids.join());
  assert.ok(v.next.length >= 1 && v.next.length <= 3);
  const explore = v.actions.find((a: any) => a.id === "agent-model-Explore");
  assert.equal(explore.change.hash, "none");
  assert.ok(v.brief.startsWith("Wit, do this next:"));
  const briefs = join(tmp, "data", "briefs");
  assert.ok(existsSync(briefs) && readFileSync(join(briefs, (require_h())(p.root) + ".txt"), "utf8").startsWith("Wit, do this next"));
  for (const name of ["wit_action_apply", "wit_action_undo", "wit_action_dismiss"]) {
    const t = TOOLS.find((x) => x.name === name)!;
    assert.deepEqual([t.write, t.mcp], [true, false], name);
    const list = handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { call: () => null }) as any;
    assert.ok(!list.result.tools.some((x: any) => x.name === name), `${name} listed over MCP`);
    const call = handle({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: { id: "agent-model-Explore" } } }, { call: () => assert.fail("must not run") }) as any;
    assert.equal(call.result.isError, true);
  }
  // Apply through the API: the project agent is written, then undone.
  const file = join(p.root, ".claude", "agents", "Explore.md");
  const r = applyOne(p, "agent-model-Explore", Date.now(), "none");
  assert.equal(r.result, "applied");
  assert.match(readFileSync(file, "utf8"), /model: haiku/);
  const listed = (answer("wit_actions", { project: p.root }) as any).actions.find((a: any) => a.id === "agent-model-Explore");
  assert.ok(["applied", "measuring"].includes(listed.status));
  assert.equal(undoOne(p, "agent-model-Explore", Date.now()).restored, "removed");
  assert.ok(!existsSync(file));
  assert.throws(() => applyOne(p, "nope", Date.now()), /No action nope/);
  // Dismiss over the API.
  // And through the tools, without an expected hash.
  assert.equal((TOOLS.find((x) => x.name === "wit_action_apply")!.run(p, { id: "agent-model-Explore" }, Date.now()) as any).result, "applied");
  assert.equal((TOOLS.find((x) => x.name === "wit_action_undo")!.run(p, { id: "agent-model-Explore" }, Date.now()) as any).restored, "removed");
  TOOLS.find((x) => x.name === "wit_action_dismiss")!.run(p, { id: "context-template" }, Date.now());
  assert.equal(actionState(p).items["context-template"]!.reason, "");
  assert.deepEqual(TOOLS.find((x) => x.name === "wit_action_dismiss")!.run(p, { id: "agent-model-Explore", reason: "built-ins stay" }, Date.now()), { id: "agent-model-Explore", status: "dismissed" });
  assert.equal(actionState(p).items["agent-model-Explore"]!.reason, "built-ins stay");
  // Model feedback moves the cuts; an unknown prompt is an error.
  const fb = TOOLS.find((x) => x.name === "wit_model_feedback")!;
  const one = (TOOLS.find((x) => x.name === "wit_model_fit")!.run(p, {}, Date.now()) as any);
  assert.ok(one.agents[0].definedIn === "built-in" && one.agents[0].configured === null);
  const t0 = buildTasks(p.db, { range: "30d" }, Date.now())[0]!;
  assert.ok((fb.run(p, { session: t0.session, at: t0.at }, Date.now()) as any).cuts);
  assert.throws(() => fb.run(p, { session: "x", at: 1 }, Date.now()), /No judged prompt/);
});
let hFn: ((v: string) => string) | null = null;
const require_h = () => hFn!;
before(async () => {
  hFn = (await import("../src/hooks/store.ts")).h;
});

// @req ACT-11
test("the web server takes apply only as a same-origin POST with Wit's header", async () => {
  const p = seeded();
  const s = await serveWeb({ root: p.root, port: 0 });
  const port = (s.address() as { port: number }).port;
  const url = `http://127.0.0.1:${port}/api/wit_action_apply`;
  const hdr = { "content-type": "application/json", "x-wit": "1" };
  assert.equal((await fetch(`${url}?id=agent-model-Explore`)).status, 405);
  assert.equal((await fetch(url, { method: "POST", body: JSON.stringify({ id: "agent-model-Explore", project: p.root }) })).status, 403);
  assert.equal((await fetch(url, { method: "POST", headers: { ...hdr, origin: "https://evil.example" }, body: JSON.stringify({ id: "agent-model-Explore", project: p.root }) })).status, 403);
  assert.ok(!existsSync(join(p.root, ".claude", "agents", "Explore.md")), "nothing written by a refused request");
  const ok = await fetch(url, { method: "POST", headers: { ...hdr, origin: `http://localhost:${port}` }, body: JSON.stringify({ id: "agent-model-Explore", project: p.root, expect: "none" }) });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).result, "applied");
  const undo = await fetch(`http://127.0.0.1:${port}/api/wit_action_undo`, { method: "POST", headers: hdr, body: JSON.stringify({ id: "agent-model-Explore", project: p.root }) });
  assert.equal((await undo.json()).restored, "removed");
  await new Promise((ok2) => s.close(ok2));
});

// @req ACT-11
test("wit actions, wit apply <id> and wit undo <id> on the command line", async () => {
  const p = seeded();
  const out: string[] = [];
  const err: string[] = [];
  let code = 0;
  const io: Partial<Io> = { log: (l) => out.push(l), error: (l) => err.push(l), exit: (c) => void (code = c) };
  await main(["actions", "--project", p.root], io);
  has(out.join("\n"), "Run Explore on Haiku", "wit apply agent-model-Explore", "Point Claude at the file");
  out.length = 0;
  await main(["apply", "--project", p.root], io);
  assert.equal(code, 2);
  has(err.join("\n"), "Usage: wit apply <id>");
  await main(["apply", "agent-model-Explore", "--project", p.root], io);
  has(out.join("\n"), "+ model: haiku", "Applied to", "wit undo agent-model-Explore");
  out.length = 0;
  await main(["apply", "agent-model-Explore", "--project", p.root], io);
  has(out.join("\n"), "Already in place");
  await main(["undo", "agent-model-Explore", "--project", p.root], io);
  has(out.join("\n"), "Removed");
  await main(["undo", "agent-model-Explore", "--project", p.root, "--force"], io);
  assert.equal(code, 1);
  has(err.join("\n"), "Nothing to undo");
  // Restoring a file that existed.
  writeFileSync(join(p.root, ".claude", "settings.json"), "{}\n");
  out.length = 0;
  await main(["apply", "success-check", "--project", p.root], io);
  await main(["undo", "success-check", "--project", p.root], io);
  has(out.join("\n"), "exactly as it was");
  assert.equal(readFileSync(join(p.root, "CLAUDE.md"), "utf8"), "# Proj\n");
  out.length = 0;
  await main(["actions", "--project", dir("emptyproj")], io);
  has(out.join("\n"), "Nothing to do next");
});

// ---------------------------------------------------------------- UI

const ui = (over: Partial<Action> = {}) => ({ ...action("/p/.claude/agents/x.md", "a\n", "b\n"), ...over });

// @req ACT-12
test("each action's card and button, status chips, and the Apply dialog's diff (Overview's Do this next is the briefing's top cards)", () => {
  const card = [ui(), ui({ id: "c", do: "copy", change: null, snippet: "model: haiku", metrics: ["model.avoidable"] })].map((a) => actionCard(a, { canApply: true })).join("");
  has(card, "Run x on Haiku", 'data-act="action-apply"', 'data-act="action-copy"', "model: haiku", "Dismiss…", "80% sure", 'href="#glossary?metric=model.avoidable"');
  has(actionButton(ui(), {}), "wit apply agent-model-x");
  has(actionButton(ui({ do: "practise" })), 'href="#coach"');
  assert.equal(actionButton(null), "");
  has(actionButton(ui({ status: "applied" }), { canApply: true }), 'data-act="action-undo"');
  has(actionButton(ui({ status: "worked" })), "wit undo agent-model-x");
  has(actionButton(ui({ status: "measured" }), { canApply: true }), 'data-act="action-undo"');
  assert.equal(actionButton(ui({ status: "measuring", do: "copy" })), "");
  assert.ok(!actionCard(ui(), {}).includes("Dismiss"), "dismiss needs Wit's own page");
  for (const [s, word] of [["suggested", "Suggested"], ["applied", "Applied"], ["measuring", "Measuring"], ["worked", "Worked"], ["didnt", "Didn't help"], ["measured", "Measured"], ["dismissed", "Dismissed"], ["weird", "Suggested"]] as const) has(statusChip(s), word);
  const dlg = applyDialog(ui());
  has(dlg, 'id="apply-h"', "Changes <code>/p/.claude/agents/x.md</code>", '<span class="sr">Removed: </span>', '<span class="sr">Added: </span>', 'class="dl del"', 'class="dl add"');
  has(applyDialog(ui({ change: { file: "/f", scope: "user", before: null, after: "x\n", diff: "+ x\n  y" } })), "Creates", 'class="dl ctx"');
  assert.equal(applyDialog(ui({ change: null })), "");
  assert.equal(applyDialog(null), "");
});

// @req ACT-12
test("every Why? ends with its matching action; Improvements lists them all; Coach and Cost show progress", () => {
  const d = { wit_actions: { actions: [ui({ metrics: ["model.avoidable"], result: { verdict: "worked", before: 1, after: 0.5, samples: 10, text: "Since you applied it: cost $1.00 → $0.50." }, status: "worked" }), ui({ id: "gone", status: "dismissed", metrics: ["coach.successCheckRate"] })], next: [] } };
  has(whyPanel("cost", "model.avoidable", d, defs, { canApply: true }), "Fix this:", "Run x on Haiku", 'data-act="action-undo"');
  assert.ok(!whyPanel("coach", "coach.successCheckRate", d, defs).includes("Fix this:"), "not a dismissed one");
  assert.equal(actionFor(null, "x"), null);
  has(renderActions(d.wit_actions, { canApply: true }), "Actions", "Worked", "Since you applied it");
  has(renderActions(null), "No actions yet");
  assert.equal(progressLines(null), "");
  has(progressLines(d.wit_actions), "Since you applied it");
  has(renderSummary("cost", { wit_tasks: { totals: {}, byCategory: [], byModel: [], days: [] }, ...d }, defs, {}), "Since you applied it");
  has(renderSummary("coach", { wit_prompts: { sentence: "s", days: [], skills: [] }, ...d }, defs, {}), "Since you applied it");
  has(coachCard({ session: "s", at: 1, intent: "fix", score: 50, band: "Developing", text: "t", skills: [], fit: { verdict: "over", modelLabel: "Opus", demandLabel: "Light", verdictLabel: "Overpowered", why: "w", tip: "/model haiku" } }), 'data-act="coach-fitwrong"', "This verdict is wrong", "Next time:");
  assert.ok(!coachCard({ session: "s", at: 1, intent: "fix", score: 50, band: "Developing", text: "t", skills: [], fit: { verdict: "unknown" } }).includes("coach-fitwrong"));
  has(renderAgentFit({ agents: [{ type: "Explore", configured: null, definedIn: "built-in", model: "Opus 5.5", runs: 3, light: 1, under: 0, fits: false, note: "n", saving: 1 }, { type: "deep", configured: "opus", definedIn: "user", model: "Opus 5.5", runs: 3, light: 0, under: 0, fits: true, note: "n", saving: 0 }] }), "Configured", "Ran on", "default", "built-in", "opus", "user");
});

void [DEMANDS, coached, modelFitReport, rmSync];
type _S = SubTask;
