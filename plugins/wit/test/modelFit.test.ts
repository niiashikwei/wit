// Model fit: did each prompt use the right model? Capture, tiers, demand, verdicts, agents, the
// score and playbook, and where it shows up (MODEL-1–MODEL-9).
import assert from "node:assert/strict";
import { test } from "node:test";
import { tmpdir } from "node:os";
import { cheaperAlt, costAt, costOf, modelName, tierOf } from "../src/core/pricing.ts";
import { openStore } from "../src/core/store.ts";
import { apply } from "../src/collect/ingest.ts";
import { parseTranscriptLine } from "../src/collect/parse.ts";
import { buildTasks, type SubTask, type Task, tasksReport } from "../src/analyze/tasks.ts";
import { alias, demandOf, type FitInput, fitAll, fitView, judge, judgeAgent, kindOf, modelFitReport, money } from "../src/analyze/modelFit.ts";
import { coachReport, modelFocus, savePrompt } from "../src/analyze/coach.ts";
import { rank } from "../src/improve/improvements.ts";
import { judgedTasks, modelFit, TOOLS } from "../src/surfaces/api.ts";
import { lightAsk, modelHint } from "../src/hooks/modelHint.ts";
import { DEFINITIONS } from "../src/core/definitions.ts";
import { coachLine, KEY_NUMBERS, keyNumbers, overList, playbook, VIEWS, whyPanel } from "../web/src/nav.js";
import { coachCard, modelDot, modelRow, renderAgentFit, renderCoach, renderTokens } from "../web/src/views.js";
import { Wit } from "./hooks-helpers.ts";

const NOW = Date.UTC(2026, 11, 8, 12);
const MIN = 60_000;
const OPUS = "claude-opus-5-5";
const defs = DEFINITIONS as any[];
const has = (html: string, ...parts: string[]) => {
  for (const p of parts) assert.ok(html.includes(p), `expected ${JSON.stringify(p)} in output`);
};
const spend = (cost = 1, out = 1000) => ({ tokensIn: 10_000, tokensOut: out, tokensCached: 100_000, tokensWrite: 5000, tokensWrite1h: 5000, cost });
const input = (over: Partial<FitInput> = {}): FitInput => ({
  intent: "question", prompt: "how does caching work?", files: 0, toolCalls: 2, toolErrors: 0, dirs: 0, tests: 0, agents: 0, tokensOut: 1000,
  model: OPUS, effort: null, fast: false, spend: spend(costOf(OPUS, spend())), corrected: false, redone: false, ...over,
});

// @req MODEL-1
test("each reply's fast mode and effort are read from the transcript and stored", () => {
  const line = (extra: Record<string, unknown>, usage: Record<string, unknown> = {}) =>
    JSON.stringify({ type: "assistant", sessionId: "s", timestamp: new Date(NOW).toISOString(), ...extra, message: { id: `m${JSON.stringify(extra)}`, model: OPUS, content: [{ type: "text", text: "hi" }], usage: { input_tokens: 1, output_tokens: 2, ...usage } } });
  const fast = parseTranscriptLine(line({ effort: "high" }, { speed: "fast" })).usage[0]!;
  assert.equal(fast.speed, "fast");
  assert.equal(fast.effort, "high");
  const plain = parseTranscriptLine(line({})).usage[0]!;
  assert.ok(!("speed" in plain) && !("effort" in plain), "absent when the transcript doesn't say");
  const db = openStore(":memory:");
  apply(db, parseTranscriptLine(line({ effort: "high" }, { speed: "fast" })));
  apply(db, parseTranscriptLine(line({})));
  assert.deepEqual(db.prepare("select speed, effort from usage order by speed desc").all().map((r) => ({ ...r })), [{ speed: "fast", effort: "high" }, { speed: null, effort: null }]);
});

// @req MODEL-2
test("models sit on a tier ladder, priced again on a tier of the same generation", () => {
  assert.deepEqual(["claude-haiku-4-5", "claude-sonnet-5", OPUS, "claude-fable-5", "mythos-x", "gpt-x", null].map(tierOf), [1, 2, 3, 4, 4, null, null]);
  assert.deepEqual([cheaperAlt(OPUS), cheaperAlt("claude-haiku-4-5"), cheaperAlt(null)], [2, null, null]);
  const t = { tokensIn: 1e6, tokensOut: 1e6, tokensCached: 0 };
  assert.equal(costAt(t, 2, OPUS), costOf("claude-sonnet-5-5", t), "Opus 5.5 → Sonnet 5.5");
  assert.equal(costAt(t, 1, "claude-opus-4-1"), costOf("claude-haiku-5-5", t), "no Haiku 4.1 listed: the family's latest");
  assert.equal(costAt(t, 3), costOf("claude-opus-5-6", t));
  assert.deepEqual([modelName(OPUS), modelName("claude-haiku-4-5-20251001"), modelName("claude-sonnet-5"), modelName("gpt-x"), modelName(null)], ["Opus 5.5", "Haiku 4.5", "Sonnet 5", "gpt-x", "unknown"]);
  assert.equal(alias(1), "haiku");
  assert.deepEqual([money(0.004), money(1.5)], ["$0.004", "$1.50"]);
});

// @req MODEL-3
test("a task's demand comes mostly from what happened, plus hard-problem words in the ask", () => {
  const d = (over: Partial<FitInput>) => demandOf(input(over));
  assert.equal(d({}).demand, "light");
  assert.deepEqual(d({}).why, ["2 tool calls"]);
  assert.equal(d({ intent: "fix", files: 1, toolCalls: 6 }).demand, "moderate");
  assert.equal(d({ intent: "refactor", files: 4, toolCalls: 25 }).demand, "heavy");
  const deep = d({ intent: "feature", prompt: "fix the race condition in the scheduler", files: 7, toolCalls: 70, dirs: 4, toolErrors: 3, tests: 3, agents: 2, tokensOut: 70_000 });
  assert.equal(deep.demand, "deep");
  assert.deepEqual(deep.why, ["a hard-problem ask", "7 files", "70 tool calls", "4 folders", "3 failed calls", "3 test runs", "2 agents"]);
  assert.equal(d({ intent: "fix", files: 1, toolCalls: 1, agents: 1, tokensOut: 30_000 }).points, 4);
  assert.deepEqual(d({ toolCalls: 1, agents: 1 }).why, ["1 tool call", "1 agent"]);
});

// @req MODEL-4
test("verdicts: right-sized, overpowered with the saving, underpowered only with evidence", () => {
  const over = judge(input());
  assert.equal(over.verdict, "over");
  assert.equal(over.suggest, 1);
  assert.ok(over.saving > 0 && over.costThere! < over.cost);
  assert.match(over.why, /^Light task \(2 tool calls\) on Opus 5\.5: Haiku or Sonnet would do it; you'd have saved ~\$[\d.]+ \(\$[\d.]+ → \$[\d.]+\)\.$/);
  assert.equal(over.tip, "/model haiku for questions like this, or ask the `scout` agent.");
  assert.equal(judge(input({ intent: "fix", files: 1, toolCalls: 6 })).tip, "/model sonnet for small changes like this, or hand it to the `implementer` agent.");
  assert.match(judge(input({ intent: "fix", files: 1, toolCalls: 6 })).why, /^Moderate task .* Sonnet would do it/);
  const heavyFable = judge(input({ intent: "refactor", files: 4, toolCalls: 25, model: "claude-fable-5", spend: spend(costOf("claude-fable-5", spend())) }));
  assert.equal(heavyFable.tip, "/model opus for tasks like this.");
  assert.match(heavyFable.why, /Sonnet or Opus would do it/);
  // Nothing cheaper: right-sized.
  assert.equal(judge(input({ spend: { ...spend(0), cost: 0 } })).verdict, "right");
  assert.match(judge(input({ model: "claude-haiku-4-5" })).why, /Haiku 4\.5: a good fit\.$/);
  // Underpowered needs evidence.
  const weak = { intent: "refactor" as const, files: 4, toolCalls: 25, model: "claude-haiku-4-5" };
  assert.equal(judge(input(weak)).verdict, "right");
  const under = judge(input({ ...weak, corrected: true, toolErrors: 4 }));
  assert.equal(under.verdict, "under");
  assert.equal(under.suggest, 3);
  assert.equal(under.why, "This touched 4 files with corrected next and 4 failed tool calls on Haiku 4.5; Opus is worth it here.");
  assert.equal(under.tip, "/model opus before tasks like this.");
  const redone = judge(input({ ...weak, files: 1, intent: "fix", toolCalls: 6, redone: true }));
  assert.equal(redone.verdict, "under");
  assert.match(redone.why, /^This touched 1 file with redone on a stronger model on Haiku 4\.5; Sonnet is worth it here\.$/);
  // A hard task at low effort that struggled: more effort, not a bigger model.
  const low = judge(input({ intent: "refactor", files: 9, toolCalls: 70, toolErrors: 5, tests: 4, effort: "low" }));
  assert.equal(low.verdict, "under");
  assert.equal(low.suggest, 3);
  assert.match(low.why, /^This touched 9 files with 5 failed tool calls on Opus 5\.5 at low effort; Opus with higher effort is worth it here\.$/);
  assert.equal(low.tip, "/model opus and a higher effort before tasks like this.");
  assert.match(judge(input({ intent: "question", toolCalls: 70, toolErrors: 3, tokensOut: 70_000, model: "claude-haiku-4-5" })).why, /^This heavy task with/);
  // Evidence on Opus at its own level is no reason to call it overpowered either.
  assert.equal(judge(input({ corrected: true })).verdict, "right");
  // Effort and fast mode on a light task.
  assert.equal(judge(input({ effort: "high" })).effortNote, "high effort on a light task: lower effort would do.");
  assert.equal(judge(input({ fast: true })).effortNote, "fast mode on a light task: standard speed would do.");
  assert.equal(judge(input({ effort: "low" })).effortNote, null);
  // No model, and a go-ahead that continues the task before it.
  assert.equal(judge(input({ model: null })).verdict, "unknown");
  assert.equal(judge(input({ intent: "reply", prompt: "yes go ahead" })).verdict, "unknown");
  assert.equal(judge(input({ intent: "reply", prompt: "open wit" })).verdict, "over", "a short command is still judged");
  // A downgrade held back.
  const held = judge(input({ held: true }));
  assert.deepEqual([held.verdict, held.held, held.saving], ["right", true, 0]);
  assert.match(held.why, /kept, because your cheaper runs of tasks like this were corrected/);
  assert.deepEqual(Object.keys(fitView(over)).sort(), ["demand", "demandLabel", "effort", "effortNote", "fast", "held", "model", "modelLabel", "saving", "savingLow", "tier", "tip", "verdict", "verdictLabel", "why"]);
});

const sub = (over: Partial<SubTask> = {}): SubTask => ({ session: "s/agent-a", type: "Explore", model: OPUS, toolCalls: 3, toolErrors: 0, edits: 0, ...spend(costOf(OPUS, spend())), ...over });

// @req MODEL-5
test("agents are judged on their own work: a search on Opus could be a scout run on Haiku", () => {
  assert.equal(judgeAgent(sub()).tip, "This Explore search could have run on Haiku via `scout`.");
  assert.equal(judgeAgent(sub({ type: "worker", edits: 1, toolCalls: 6 })).tip, "This worker run could have run on Sonnet via `implementer`.");
  assert.equal(judgeAgent(sub({ model: "claude-haiku-4-5" })).tip, null);
  assert.deepEqual(["question", "fix", "refactor", "ops", "review", "reply"].map((i) => kindOf(i as never, 0)), ["question", "small", "broad", "ops", "ops", "question"]);
  assert.deepEqual([kindOf("question", 1), kindOf("fix", 3)], ["small", "broad"]);
});

const task = (i: number, over: Partial<Task> = {}): Task => ({
  id: `s:${i}`, session: "s", at: NOW - 2 * 86_400_000 + i * MIN, endAt: 0, prompt: "how does caching work?", category: "explore", corrected: false,
  tokensNew: 0, tokensIn: 0, tokensOut: 1000, tokensCached: 0, cost: 0, work: 0, orchestration: 0, toolCalls: 2, toolErrors: 0, agents: 0, skills: [], files: [], models: {}, durationMs: 0,
  main: { ...spend(costOf(OPUS, spend())), model: OPUS, effort: null, fast: false }, dirs: 0, tests: 0, subagents: [], switches: 0, ...over,
});

// @req MODEL-6
test("the score is the cost-weighted share right-sized, calibrating first; downgrades that got corrected are not suggested again", () => {
  assert.equal(modelFitReport([], NOW).sentence, "No prompts with a model to judge yet.");
  const few = modelFitReport(fitAll([task(0)]), NOW);
  assert.deepEqual([few.calibrating, few.score], [true, null]);
  assert.match(few.sentence, /^Calibrating \(1\/10\)/);
  // A redo on a stronger model marks the first try underpowered.
  const redo = fitAll([task(0, { prompt: "fix the parser bug in src/parse.ts when the input is empty", files: ["src/parse.ts"], toolCalls: 6, main: { ...task(0).main, model: "claude-haiku-4-5" } }), task(1, { prompt: "fix the parser bug in src/parse.ts when the input is empty", files: ["src/parse.ts"], toolCalls: 6 })]);
  assert.equal(redo[0]!.fit.verdict, "under");
  assert.deepEqual(redo[0]!.fit.evidence, ["redone on a stronger model"]);
  // Cheaper runs of a kind of task that kept getting corrected: no downgrade suggested.
  const cheap = (i: number) => task(i, { corrected: true, main: { ...task(0).main, model: "claude-haiku-4-5" } });
  const held = fitAll([cheap(0), cheap(1), task(2)]);
  assert.equal(held[2]!.fit.held, true);
  assert.equal(held[2]!.fit.verdict, "right");
  assert.equal(modelFitReport(held, NOW).playbook[0]!.held, true);
  assert.equal(modelFitReport(fitAll([task(0, { prompt: `what ${"is this ".repeat(40)}?` })]), NOW).top[0]!.excerpt.length, 120);
  // A fortnight of history: questions on Opus, an agent that only searches, one hard task done well.
  const tasks = [
    ...Array.from({ length: 10 }, (_, i) => task(i, { subagents: [sub({ session: `s/agent-${i}` })] })),
    task(10, { prompt: "refactor the store across modules", files: ["a/x.ts", "b/y.ts", "c/z.ts", "d/w.ts"], dirs: 4, toolCalls: 40, tests: 3, agents: 1, subagents: [sub({ type: "deep-reasoner", toolCalls: 40, edits: 6, tokensOut: 30_000 })] }),
    task(11, { main: { ...task(0).main, model: null } }),
    task(12, { at: NOW - 20 * 86_400_000 }),
  ];
  const r = modelFitReport(fitAll(tasks), NOW);
  assert.equal(r.judged, 11);
  assert.deepEqual(r.counts, { right: 1, over: 10, under: 0 });
  assert.ok(r.score! > 0 && r.score! < 70);
  assert.match(r.sentence, /^Model fit is \d+: 10 of 11 prompts were overpowered, ~\$[\d.]+\/week avoidable\.$/);
  assert.ok(r.avoidable > 0 && r.avoidablePerWeek === r.avoidable, "under a week of data counts as one week");
  assert.equal(r.byModel[0]!.label, "Opus 5.5");
  assert.ok(r.byModel[0]!.rightSized < r.byModel[0]!.cost);
  assert.deepEqual(r.playbook.map((p) => [p.label, p.model, p.prompts]), [["Your questions", "Haiku", 10], ["Cross-file changes", "Opus", 1]]);
  assert.deepEqual(r.agents.map((a) => [a.type, a.fits, a.note]), [["Explore", false, "Did 100% light tasks: consider Haiku."], ["deep-reasoner", true, "Fits the work it does."]]);
  assert.deepEqual(r.patterns.map((p) => p.id), ["model-route-questions", "model-default-sonnet", "model-agent-Explore"]);
  assert.match(r.patterns[0]!.title, /^Route questions to Haiku: saves ~\$[\d.]+\/week$/);
  assert.equal(r.top.length, 5);
  assert.equal(r.top[0]!.suggest, "Haiku");
  // Agents that struggled, and ones that did mostly small fixes.
  const struggling = modelFitReport(fitAll([task(0, { subagents: [1, 2].map((i) => sub({ session: `s/agent-${i}`, type: "weak", model: "claude-haiku-4-5", toolCalls: 70, toolErrors: 4, tokensOut: 70_000 })) })]), NOW);
  assert.equal(struggling.agents[0]!.note, "2 of 2 runs struggled: a stronger model is worth it.");
  const fixes = modelFitReport(fitAll([task(0, { subagents: [1, 2, 3].map((i) => sub({ session: `s/agent-${i}`, type: "fixer", edits: 1, toolCalls: 6 })) })]), NOW);
  assert.match(fixes.patterns.find((p) => p.id === "model-agent-fixer")!.title, /^fixer → Sonnet for its small fixes/);
  const underpowered = modelFitReport(fitAll([task(0, { prompt: "refactor everything", files: ["a", "b", "c", "d"], toolCalls: 30, corrected: true, main: { ...task(0).main, model: "claude-haiku-4-5" } })]), NOW);
  assert.equal(underpowered.underpowered.length, 1);
  assert.match(underpowered.sentence, /^Calibrating/);
  const cheapNoSave = modelFitReport(fitAll(Array.from({ length: 10 }, (_, i) => task(i, { main: { ...task(0).main, model: "claude-haiku-4-5" } }))), NOW);
  assert.equal(cheapNoSave.sentence, "Model fit is 88: 0 of 10 prompts were overpowered.", "shrunk toward 65");
  // The week's focus when model fit is furthest behind.
  const f = modelFocus(r, fitAll(tasks));
  assert.equal(f.label, "Model fit");
  assert.match(f.example!.note, /^Ran on Opus 5\.5; Haiku would have done it for ~\$[\d.]+ less\.$/);
  assert.equal(f.good, null);
  const g = modelFocus({ ...cheapNoSave }, fitAll([task(0, { main: { ...task(0).main, model: "claude-haiku-4-5" } })]));
  assert.deepEqual([g.example, g.good], [null, "how does caching work?"]);
});

/** A store with one Opus question, one heavy fix and an agent run, for the wiring. */
function store() {
  const db = openStore(":memory:");
  const p = db.prepare("insert into prompts (session, at, text) values (?, ?, ?)");
  const u = db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached, tokens_write, tokens_write_1h, speed, effort) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const r = db.prepare("insert into runs (id, kind, name, session, started_at, duration_ms, outcome, trigger) values (?, ?, ?, ?, ?, ?, ?, ?)");
  for (let i = 0; i < 11; i++) {
    const at = NOW - 3 * 86_400_000 + i * 10 * MIN;
    savePrompt(db, "s", at, `what does module ${i} do?`);
    u.run("s", `q${i}`, at + 1000, OPUS, 20_000, 2000, 200_000, 10_000, 10_000, i ? "standard" : "fast", "high");
    r.run(`qr${i}`, "tool", "Read", "s", at + 2000, 5, "ok", `src/m${i}.ts`);
  }
  const at = NOW - 86_400_000;
  savePrompt(db, "s", at, "refactor the store across modules and fix the race condition");
  u.run("s", "h1", at + 1000, OPUS, 50_000, 40_000, 400_000, 0, 0, null, null);
  u.run("s", "h2", at + 2000, "claude-sonnet-5", 1, 1, 0, 0, 0, null, null);
  u.run("s/agent-a9", "h3", at + 3000, OPUS, 20_000, 1000, 100_000, 0, 0, null, null);
  db.prepare("insert into agents (agent_id, agent_type, model) values ('a9', 'Explore', ?)").run(OPUS);
  db.prepare("insert into agents (agent_id, agent_type, model) values ('zz', null, ?)").run(OPUS);
  for (let i = 0; i < 8; i++) r.run(`he${i}`, "tool", "Edit", "s", at + 4000 + i, 5, i < 3 ? "error" : "ok", `pkg${i % 4}/f${i}.ts`);
  r.run("hb", "tool", "Bash", "s", at + 5000, 5, "ok", "npm test");
  r.run("ha", "tool", "Grep", "s/agent-a9", at + 6000, 5, "error", "x");
  r.run("hw", "tool", "Edit", "s/agent-a9", at + 6001, 5, "ok", "pkg0/f0.ts");
  r.run("hx", "tool", "Read", "s/agent-zz", at + 6002, 5, "ok", "y");
  return db;
}

// @req MODEL-7
test("tasks carry the main thread's model, effort and fast mode, folders, test runs and each agent's own work", () => {
  const db = store();
  const tasks = buildTasks(db, { range: "30d" }, NOW);
  const q = tasks[0]!;
  assert.deepEqual([q.main.model, q.main.effort, q.main.fast], [OPUS, "high", true]);
  const h = tasks.at(-1)!;
  assert.equal(h.main.model, OPUS, "the model that wrote most of it");
  assert.deepEqual([h.dirs, h.tests, h.main.fast, h.main.effort], [4, 1, false, null]);
  assert.deepEqual(h.subagents.map((s) => [s.type, s.toolCalls, s.toolErrors, s.edits]), [["Explore", 2, 1, 1]]);
  const r = tasksReport(db, { range: "30d" }, NOW);
  assert.ok(r.totals.avoidable > 0);
  assert.ok(r.byModel.find((m) => m.model === OPUS)!.rightSized! < r.byModel.find((m) => m.model === OPUS)!.cost);
  assert.equal(r.byModel.find((m) => m.model === "claude-sonnet-5")!.rightSized, r.byModel.find((m) => m.model === "claude-sonnet-5")!.cost);
  assert.ok(r.list.every((t) => t.fit.verdict));
  assert.equal(r.overpowered[0]!.model, "Opus 5.5");
  // An agent with no meta file is just "agent".
  db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out) values ('s/agent-zz', 'z1', ?, ?, 1, 1)").run(NOW - 86_400_000 + 7000, OPUS);
  db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out) values ('s', 'z2', ?, null, 1, 1)").run(NOW - 3 * 86_400_000 + 1500);
  assert.ok(buildTasks(db, { range: "30d" }, NOW).at(-1)!.subagents.some((s) => s.type === "agent"));
});

// @req MODEL-7 COACH-17
test("the Coach, the Cost view, Practices › Tools, Improvements and the Overview line all show model fit", () => {
  const db = store();
  const c = coachReport(db, NOW, { session: "s", at: NOW - 3 * 86_400_000 }) as any;
  assert.equal(c.modelFit.judged, 12);
  assert.equal(c.prompts[0].model.label, "Opus 5.5");
  assert.equal(c.selected.fit.verdict, "over");
  assert.equal(c.focus.label, "Model fit", "furthest behind: this week's one focus");
  assert.equal(c.recap.focus, "Model fit");
  assert.equal((coachReport(db, NOW, { session: "nope", at: 1 }) as any).selected, null);
  // A weak skill and model fit side by side: whichever is further behind is the one focus.
  const both = (model: string) => {
    const d2 = openStore(":memory:");
    for (let i = 0; i < 40; i++) {
      const at = NOW - 86_400_000 + i * MIN;
      savePrompt(d2, "s1", at, `Fix the crash in src/api/server${i}.ts when the body is empty`);
      d2.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out) values ('s1', ?, ?, ?, 5000, 500)").run(`m${i}`, at + 1000, model);
    }
    return coachReport(d2, NOW) as any;
  };
  const fine = both("claude-sonnet-5");
  assert.ok(fine.weakest && fine.modelFit.score >= 85);
  assert.equal(fine.focus.skill, fine.weakest.skill);
  const behind = both(OPUS);
  assert.ok(behind.weakest && behind.modelFit.score < behind.weakest.score);
  assert.equal(behind.focus.skill, "model");
  // COACH-17: the first suggestion is the week's focus, so model fit leads them when it is the focus, still at most three.
  assert.deepEqual([behind.suggestions[0].skill, behind.suggestions[0].label, behind.suggestions[0].worth], ["model", "Model fit", null]);
  assert.ok(behind.suggestions.length <= 3 && behind.suggestions.slice(1).every((s: any) => s.skill !== "model"));
  assert.equal(behind.suggestions[1].skill, behind.weakest.skill, "then the weakest skills");
  assert.equal(fine.suggestions[0].skill, fine.focus.skill, "a skill focus is the first suggestion as before");
  // Key numbers: Coach and Cost each swap one in, still 4.
  assert.equal(KEY_NUMBERS.coach.length, 4);
  assert.equal(KEY_NUMBERS.cost.length, 4);
  assert.ok(VIEWS.find((v) => v.key === "practices")!.tools.includes("wit_model_fit"), "Practices › Tools shows it (2.16)");
  const nums = keyNumbers("coach", { wit_prompts: c }, defs);
  assert.equal(nums[3]!.display, String(c.modelFit.score));
  assert.equal(keyNumbers("coach", { wit_prompts: { ...c, modelFit: { ...c.modelFit, calibrating: true, judged: 4 } } }, defs)[3]!.display, "Calibrating 4/10");
  assert.equal(keyNumbers("coach", { wit_prompts: { ...c, modelFit: { ...c.modelFit, calibrating: true, judged: 0 } } }, defs)[3]!.display, "–");
  has(whyPanel("coach", "model.fit", { wit_prompts: c }, defs), "Your questions", "You matched it");
  const t = tasksReport(db, { range: "30d" }, NOW);
  assert.ok(keyNumbers("cost", { wit_tasks: t }, defs)[3]!.value! > 0);
  has(whyPanel("cost", "model.avoidable", { wit_tasks: t }, defs), "avoidable", "Opus 5.5");
  has(whyPanel("cost", "model.avoidable", { wit_tasks: { ...t, overpowered: [] } }, defs), "every prompt ran on a model suited to it");
  assert.equal(overList([]), "");
  has(overList([{ prompt: "x".repeat(100), model: "Opus 5.5", cost: 1, saving: 0.5 }]), "…");
  has(renderTokens(t), "Model fit", "Overpowered", "right-sized $");
  has(renderTokens({ ...t, list: t.list.map((x: any) => ({ ...x, fit: null })), byModel: t.byModel.map((m: any) => ({ ...m, rightSized: undefined })) }), '<span class="meta">–</span>');
  // The Coach card's model row and the timeline's dot.
  const html = renderCoach(c, { now: NOW });
  has(html, "Which model for what", 'class="mdot m-opus"', "Opus 5.5, overpowered");
  has(coachCard(c.selected), "<h4>Model</h4>", "Opus 5.5 · high effort · fast", "Light task", "Overpowered", "high effort on a light task", "<b>Next time:</b> /model haiku");
  assert.equal(modelRow(null), "");
  assert.equal(modelRow({ verdict: "unknown" }), "");
  has(modelRow({ verdict: "right", verdictLabel: "Right-sized", modelLabel: "Sonnet 5", demandLabel: "Moderate", why: "ok", tip: null, effortNote: null, effort: null, fast: false }), "Right-sized");
  assert.equal(modelDot(null), "");
  has(modelDot({ label: "Haiku 4.5", tier: 1, verdict: "under" }), "m-haiku", "underpowered");
  has(modelDot({ label: "gpt", tier: null, verdict: "right" }), "m-other");
  assert.ok(!renderCoach({ ...c, modelFit: { ...c.modelFit, playbook: [] } }, { now: NOW }).includes("Which model for what"));
  has(playbook({ playbook: [{ label: "Your questions", model: "Opus", prompts: 2, matched: 1, held: true }] }), "kept: cheaper runs were corrected");
  assert.equal(playbook(null), "");
  // Developer hours saved moved from Cost to Improvements only (its Trials View since 2.16), with its own driver.
  has(whyPanel("improvements", "savings.developerHours", { wit_improvements: { savings: { tokens: { last_30d: 5 }, developerHours: { allTime: 2 } } } }, defs, {}, "trials"), "Tokens saved");
  has(whyPanel("improvements", "savings.developerHours", { wit_improvements: { savings: {} } }, defs, {}, "trials"), "Tokens saved");
  has(whyPanel("improvements", "savings.developerHours", {}, defs, {}, "trials"), "Savings appear");
  const hours = (KEY_NUMBERS as any).improvements.trials.find((k: any) => k.id === "savings.developerHours");
  assert.deepEqual([hours.get({ wit_improvements: { savings: { developerHours: { perWeek: 1.5 } } } }), hours.get({ wit_improvements: { savings: {} } })], [1.5, null]);
  // Practices › Tools: does each agent's model fit its work?
  const m = TOOLS.find((x) => x.name === "wit_model_fit")!.run({ db, root: tmpdir() } as never, {}, NOW) as any;
  has(renderAgentFit(m), "Agent models", "Explore", "Overpowered");
  has(renderAgentFit({ agents: [{ type: "a", model: "Opus 5.5", runs: 3, light: 0, under: 0, fits: true, note: "Fits the work it does.", saving: 0 }, { type: "b", model: "Haiku 4.5", runs: 3, light: 0, under: 2, fits: false, note: "x", saving: 0 }] }), "Fits", "Underpowered");
  has(renderAgentFit({ agents: [] }), "No agents ran");
  has(renderAgentFit(null), "Waiting");
  // Overview: the weekly sentence names the saving.
  assert.match(coachLine({ ...c, calibrating: false, scored: 12, recap: { weekOf: "w" }, modelFit: { avoidablePerWeek: 3 } }, null)!, /You'd save ~\$3\.00\/week by right-sizing models\.$/);
  assert.equal(coachLine({ ...c, calibrating: false, scored: 12, recap: { weekOf: "w" }, modelFit: { avoidablePerWeek: 0.2 } }, null), c.sentence);
  assert.equal(coachLine({ ...c, calibrating: false, scored: 12, recap: { weekOf: "w" }, modelFit: undefined }, null), c.sentence);
  // Improvements: patterns join the ranked backlog.
  const items = rank({ weeks: 1, now: NOW, hooks: [], rules: [], skills: [], agents: [], tools: [], kpis: { hints: 0, hintsConverted: 0, overrides: 0 }, defined: { hooks: [], skills: [], agents: [] }, lastActivity: null, timingSince: 1, modelFit: modelFitReport(fitAll(buildTasks(db, { range: "30d" }, NOW)), NOW).patterns.concat([{ id: "model-agent-x", title: "x → Haiku", evidence: "e", how: "h", promptsPerWeek: 4, link: { kind: "agent", name: "x" } }]) });
  assert.ok(items.some((i) => i.id === "model-route-questions" && i.area === "tokens"));
  assert.ok(items.some((i) => i.id === "model-agent-x" && i.area === "agent"));
});

// @req PERF-5 MODEL-7
test("the last 30 days' tasks are judged once for answers asked together (model fit, improvements, actions, the briefing): kept for 10 s while nothing new is written to the store", () => {
  const db = store();
  const p = { db, root: tmpdir() } as never;
  const judged = judgedTasks(p, NOW);
  assert.equal(judged.filter((j) => j.fit.verdict !== "unknown").length, 12);
  assert.equal(judgedTasks(p, NOW + 5_000), judged, "asked again within 10 s: the same judging, not worked out again");
  assert.equal(modelFit(p, NOW + 5_000).judged, 12);
  assert.equal(judgedTasks(p, NOW + 5_000), judged, "model fit read the same judging");
  const later = judgedTasks(p, NOW + 10_000);
  assert.notEqual(later, judged, "10 s on, worked out again");
  assert.deepEqual(later.map((j) => j.task.id), judged.map((j) => j.task.id));
  db.prepare("insert into prompts (session, at, text) values ('new', ?, 'one more')").run(NOW + 9_000);
  assert.notEqual(judgedTasks(p, NOW + 10_000), later, "a write to the store works it out again");
});

// @req MODEL-7
test("wit_model_fit answers over the API and MCP, for the project or one prompt", () => {
  const db = store();
  const tool = TOOLS.find((t) => t.name === "wit_model_fit")!;
  const p = { db, root: tmpdir() } as never;
  const all = tool.run(p, {}, NOW) as any;
  assert.equal(all.judged, 12);
  assert.equal(all.selected, null);
  const one = tool.run(p, { session: "s", at: NOW - 86_400_000 }, NOW) as any;
  assert.equal(one.selected.prompt, "refactor the store across modules and fix the race condition");
  assert.ok(one.selected.agents.length);
  assert.equal((tool.run(p, { session: "s", at: 1 }, NOW) as any).selected, null);
});

// @req MODEL-9
test("the live hint is opt-in, regex-only, and names a cheaper model for a light question on a strong one", () => {
  assert.ok(lightAsk("what does this function do?"));
  assert.ok(!lightAsk("how do I fix the login crash?"), "asks for a change");
  assert.ok(!lightAsk("please look at this"));
  assert.ok(!lightAsk(`what ${"x ".repeat(50)}`), "too long to be light");
  assert.equal(modelHint("what is a race?", OPUS), "Wit: a light question on Opus; /model haiku would do it (or ask the `scout` agent).");
  assert.match(modelHint("why is it slow?", "claude-fable-5")!, /on Fable/);
  assert.equal(modelHint("what is it?", "claude-sonnet-5"), null);
  assert.equal(modelHint("what is it?", null), null);
  assert.equal(modelHint("add a cart", OPUS), null);
  const w = new Wit();
  // Off by default: no output, and the prompt marker carries only the light flag.
  assert.equal(w.hook("user_prompt", { session_id: "s", prompt: "what is a race?" }, { ANTHROPIC_MODEL: OPUS }), null);
  assert.equal(w.events().at(-1)!.l, 1);
  // On: the model the session started on, else ANTHROPIC_MODEL.
  const on = { WIT_MODEL_HINT: "on" };
  w.hook("session_start", { session_id: "h", cwd: w.work, model: OPUS }, on);
  assert.match(w.hook("user_prompt", { session_id: "h", prompt: "what is a race?" }, on)!.systemMessage, /light question on Opus/);
  assert.equal(w.hook("user_prompt", { session_id: "h", prompt: "refactor the store" }, on), null);
  assert.match(w.hook("user_prompt", { session_id: "x", prompt: "what is a race?" }, { ...on, ANTHROPIC_MODEL: "claude-fable-5" })!.systemMessage, /on Fable/);
  w.hook("session_start", { session_id: "n", cwd: w.work }, on);
  assert.equal(w.hook("user_prompt", { session_id: "n", prompt: "what is a race?" }, { ...on, ANTHROPIC_MODEL: undefined }), null);
  assert.ok(!JSON.stringify(w.events()).includes("race"), "never the text");
});
