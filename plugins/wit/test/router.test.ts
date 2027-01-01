// The model router's analysis: the shared free rules, pricing every past prompt on today's routes,
// scoring real reroutes, learning from outcomes, and the ranked lists (ROUTE-2, ROUTE-4–ROUTE-7).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { costAt, costOf } from "../src/core/pricing.ts";
import {
  costOnRoute, DEFAULT_TUNING, type Decision, learn, matchDecision, parseDecisions, preRoute, realSaving, replay, review, type Reviewed, type Rules, routerReport, ruleRoute,
} from "../src/analyze/router.ts";
import type { SubTask, Task } from "../src/analyze/tasks.ts";
import { PLUGIN } from "./hooks-helpers.ts";

const rules: Rules = JSON.parse(readFileSync(join(PLUGIN, "router", "rules.json"), "utf8"));
const NOW = Date.UTC(2026, 11, 8, 12);
const OPUS = "claude-opus-5-5";
const SONNET = "claude-sonnet-5-5";
const HAIKU = "claude-haiku-5-5";

const tokens = { tokensIn: 1_000_000, tokensOut: 20_000, tokensCached: 500_000, tokensWrite: 100_000, tokensWrite1h: 0 };
const sub = (model: string | null, over: Partial<SubTask> = {}): SubTask => ({
  ...tokens, session: "s/agent-1", type: "scout", model, toolCalls: 3, toolErrors: 0, edits: 0, cost: model ? costOf(model, tokens) : 0, ...over,
});
/** A task whose main thread ran on `model`, with the given agents. */
function task(over: Partial<Omit<Task, "agents">> & { model?: string | null; subs?: SubTask[] } = {}): Task {
  const model = over.model === undefined ? OPUS : over.model;
  const main = { ...tokens, cost: model ? costOf(model, tokens) : 0, model, effort: null, fast: false };
  const { subs, model: _model, ...rest } = over;
  const subagents = subs ?? [];
  return {
    id: "t", session: "s", at: over.at ?? NOW - 3_600_000, endAt: NOW, prompt: over.prompt ?? "rename getUser to fetchUser in api.ts", category: "feature", corrected: false,
    tokensNew: 0, tokensIn: 0, tokensOut: 5000, tokensCached: 0, cost: main.cost + subagents.reduce((s, a) => s + a.cost, 0), work: 0, orchestration: 0, toolCalls: 9, toolErrors: 0,
    agents: subagents.length, skills: [], files: [], models: {}, durationMs: 0, main, dirs: 0, tests: 0, subagents, switches: 0, ...rest,
  } as Task;
}
const decision = (over: Partial<Decision> = {}): Decision => ({ at: NOW - 3_600_000, source: "llm", route: "sonnet", prompt: "rename getUser to fetchUser in api.ts", ...over });

// @req ROUTE-2
test("overrides, system messages and short follow-ups come from the shared rules, in that order", () => {
  assert.deepEqual(preRoute("!OPUS redesign the cache", rules), { source: "override", route: "opus" });
  assert.deepEqual(preRoute("!main just answer", rules), { source: "override", route: "main" });
  assert.deepEqual(preRoute('<scheduled-task name="x">do a long thing', rules), { source: "template", route: "main" });
  assert.deepEqual(preRoute("thanks", rules), { source: "followup", route: "main" });
  assert.deepEqual(preRoute("yes do it now please", rules), { source: "followup", route: "main" });
  assert.deepEqual(preRoute("", rules), { source: "followup", route: "main" });
  assert.equal(preRoute("rename getUser to fetchUser in api.ts please", rules), null);
  assert.equal(preRoute("yes but first rename every handler in the api and then add tests", rules), null, "nine words is no follow-up");
});

// @req ROUTE-2
test("the regex rules: the first matching rule wins, and none means the main model", () => {
  const long = "please look at the dashboard\nand tidy the labels\nand then update the footer " + "word ".repeat(25);
  const also = "make the table nicer and also keep the header sticky " + "word ".repeat(25);
  const cases: [string, string, string][] = [
    ["yes, build v8 now please", "opus", "2a"],
    ["yes go ahead and build it for me", "opus", "2a"],
    ["fix all the remaining defects in the report", "opus", "2a"],
    ["gate 2 approved, carry on with the rest", "opus", "2a"],
    ["where is the retry logic for webhooks handled", "haiku", "2b"],
    ["rotate the production credentials", "opus", "3"],
    ["why does the build keep failing", "opus", "4"],
    [long, "opus", "4c"],
    [also, "opus", "4c"],
    ["add a walkthrough for new users", "opus", "4d"],
    ["grep for usages of fetchUser", "haiku", "5"],
    ["rename getUser to fetchUser in api.ts", "sonnet", "6"],
    ["explain how closures work", "main", "8"],
    ["rename the thing please", "main", "8"],
  ];
  for (const [prompt, route, rule] of cases) assert.deepEqual([ruleRoute(prompt, rules).route, ruleRoute(prompt, rules).rule], [route, rule], prompt);
  assert.equal(ruleRoute("rename the thing in `util`", rules).route, "sonnet", "a file-like target is needed");
  assert.notEqual(ruleRoute("where is it, and delete the old record", rules).rule, "2b", "a lookup that changes something is no lookup");
  assert.equal(ruleRoute("rotate the production credentials", rules).why, "risky or irreversible change");
});

// @req ROUTE-4
test("the rules use a stored prompt's line count when one is kept", () => {
  const stored = `please tidy these three ${"word ".repeat(32)}`.trim();
  assert.deepEqual([ruleRoute(stored, rules, 3).route, ruleRoute(stored, rules, 3).rule], ["opus", "4c"]);
  assert.equal(ruleRoute(stored, rules).route, "main", "no count: the text's own one line");
  assert.equal(replay(stored, rules, 3).route, "opus");
  assert.equal(ruleRoute(stored.replaceAll(" word word", "\nword word"), rules, 1).route, "main", "the count wins over the text");
  assert.equal(replay("thanks", rules, 9).source, "followup");
});

// @req ROUTE-2 ROUTE-4
test("a replay uses the free layer first, then the regex rules, never Haiku", () => {
  assert.deepEqual(replay("!haiku find it", rules), { source: "override", route: "haiku", why: "" });
  assert.deepEqual(replay("rotate the production credentials", rules), { source: "rules", route: "opus", why: "risky or irreversible change" });
  assert.deepEqual(replay("tell me a story about a dragon", rules), { source: "rules", route: "main", why: "" });
});

// @req ROUTE-1
test("the decision log is read line by line, skipping anything that is not a decision", () => {
  const text = [
    JSON.stringify({ ts: "2026-12-08T10:00:00", source: "llm", route: "opus", prompt: "x", confidence: 0.9, reason: "hard", ms: 900 }),
    "not json",
    JSON.stringify({ ts: "garbage", source: "llm", route: "main" }),
    JSON.stringify({ ts: "2026-12-08T10:01:00", route: "main" }),
    JSON.stringify({ ts: "2026-12-08T10:02:00", source: "llm-fail", route: "-" }),
    "",
  ].join("\n");
  const d = parseDecisions(text);
  assert.equal(d.length, 2);
  assert.equal(d[0]!.at, new Date("2026-12-08T10:00:00").getTime());
  assert.deepEqual([d[0]!.confidence, d[0]!.reason, d[0]!.ms], [0.9, "hard", 900]);
  assert.equal(d[1]!.prompt, "", "a missing prompt is empty");
});

// @req ROUTE-5
test("a decision is matched to its prompt by its opening words and time, preferring the closest and the same-model filter's", () => {
  const t = task({ prompt: "Rename   getUser to fetchUser in api.ts" });
  const key = "rename getuser to fetchuser in api.ts";
  const map = (ds: Decision[]) => new Map([[key, ds]]);
  const near = decision({ at: t.at + 1000, source: "rules" });
  const far = decision({ at: t.at + 120_000 });
  const late = decision({ at: t.at + 600_000 });
  assert.equal(matchDecision(t, map([far, near, late])), near);
  const filter = decision({ at: t.at + 1000, source: "same-model" });
  assert.equal(matchDecision(t, map([filter, near])), filter, "at the same time the same-model filter's line supersedes the rule line it suppressed");
  assert.equal(matchDecision(t, map([near, filter])), filter);
  assert.equal(matchDecision(t, map([late])), null, "outside three minutes");
  assert.equal(matchDecision(t, new Map()), null);
  assert.equal(matchDecision({ at: t.at, prompt: "something else" }, map([near])), null);
});

// @req ROUTE-4
test("a prompt is priced on a route: the first two main turns stay, the rest moves to the target model", () => {
  const t = task({ toolCalls: 9 });
  const m = t.main;
  assert.equal(costOnRoute(t, "main", "a"), m.cost, "no router: the real cost");
  const part = (f: number) => ({ tokensIn: m.tokensIn * f, tokensOut: m.tokensOut * f, tokensCached: m.tokensCached * f, tokensWrite: m.tokensWrite * f, tokensWrite1h: 0 });
  const delegated = costAt(part(0.2), 3, OPUS) + costAt(part(0.8), 1, OPUS);
  assert.ok(Math.abs(costOnRoute(t, "haiku", "a") - delegated) < 1e-9, "2 of 10 turns stay on Opus");
  assert.ok(costOnRoute(t, "haiku", "a") < m.cost);
  assert.ok(costOnRoute(t, "opus", "a") - m.cost < 1e-9, "Opus work from an Opus session costs the same");
  const onSonnet = costOnRoute(t, "main", "b");
  assert.ok(Math.abs(onSonnet - costAt(m, 2, OPUS)) < 1e-9 && onSonnet < m.cost, "the session on Sonnet");
  assert.ok(costOnRoute(t, "haiku", "b") < costOnRoute(t, "haiku", "a"));
  const sonnetMain = task({ model: SONNET });
  assert.equal(costOnRoute(sonnetMain, "main", "b"), sonnetMain.cost, "a session already on Sonnet is not repriced");
  const noTurns = task({ toolCalls: 0 });
  assert.ok(Math.abs(costOnRoute(noTurns, "haiku", "a") - costAt(noTurns.main, 3, OPUS)) < 1e-9, "one turn: nothing left to delegate");
  const withAgent = task({ subs: [sub(HAIKU)] });
  assert.ok(Math.abs(costOnRoute(withAgent, "main", "a") - withAgent.cost) < 1e-9, "agents that ran keep their cost");
  const unpriced = task({ model: null });
  assert.equal(costOnRoute(unpriced, "haiku", "a"), unpriced.cost, "no priced main model: the real cost");
});

// @req ROUTE-4
test("the report replays each prompt from its whole stored text and line count, shows the task's excerpt, and says how many had no count", () => {
  const long = `${"word ".repeat(60)}and find the root cause`;
  const tasks = [task({ id: "a", at: 1, prompt: "word…" }), task({ id: "b", at: 2, prompt: "tidy…" }), task({ id: "c", at: 3, prompt: "explain how closures work" })];
  const asked = new Map([["a", { text: long, lines: 1 }], ["b", { text: `tidy ${"word ".repeat(35)}`, lines: 3 }], ["c", { text: "explain how closures work", lines: null }]]);
  const r = routerReport({ tasks, decisions: [], rules, tuning: DEFAULT_TUNING, enabled: false, now: NOW, asked });
  assert.deepEqual(r.rows.sort((x, y) => x.at - y.at).map((x) => [x.text, x.route]), [["word…", "opus"], ["tidy…", "opus"], ["explain how closures work", "main"]]);
  assert.equal(r.withoutLines, 1);
  assert.equal(routerReport({ tasks, decisions: [], rules, tuning: DEFAULT_TUNING, enabled: false, now: NOW }).withoutLines, 3, "nothing stored beside them");
});

// @req ROUTE-4 ROUTE-5
test("what routing really saved: the agents priced on the main model, less what it cost", () => {
  assert.equal(realSaving(task({ model: null })), 0);
  assert.equal(realSaving(task()), 0);
  const t = task({ subs: [sub(HAIKU)] });
  assert.ok(realSaving(t) > 0);
  assert.ok(Math.abs(realSaving(t) - (costAt(sub(HAIKU), 3, OPUS) - sub(HAIKU).cost)) < 1e-9);
});

// @req ROUTE-5
test("a reroute starts at 100 and loses points for each thing that went wrong", () => {
  const followed = task({ subs: [sub(HAIKU)], prompt: "find where the retry logic lives" });
  const good = review(followed, decision({ route: "haiku", confidence: 0.9, reason: "lookup" }), undefined, rules);
  assert.deepEqual([good.score, good.grade, good.followed, good.effect, good.wouldHave, good.confidence, good.reason], [100, "good", true, "cheaper", "opus", 0.9, "lookup"]);
  assert.match(good.notes.join(), /saved \$/);

  const ignored = review(task(), decision({ route: "haiku" }), undefined, rules);
  assert.deepEqual([ignored.score, ignored.grade, ignored.followed, ignored.confidence, ignored.reason], [60, "mixed", false, null, null]);
  assert.match(ignored.notes[0]!, /hint ignored: no haiku subagent ran/);

  const escalated = review(task({ subs: [sub(OPUS)] }), decision({ route: "haiku" }), undefined, rules);
  assert.deepEqual([escalated.score, escalated.grade, escalated.followed], [30, "poor", false], "ignored and escalated");
  assert.match(escalated.notes.join(), /escalated to opus/);

  const corrected = review(task({ subs: [sub(SONNET)], corrected: true }), decision({ route: "sonnet" }), undefined, rules);
  assert.equal(corrected.score, 70);
  assert.match(corrected.notes.join(), /you corrected it next/);

  const t = task({ subs: [sub(SONNET)] });
  const next = (offset: number, prompt: string) => task({ at: t.at + offset, prompt });
  assert.equal(review(t, decision(), next(60_000, "!opus do it properly"), rules).score, 80);
  assert.match(review(t, decision(), next(60_000, "!opus do it"), rules).notes.join(), /overrode the next prompt/);
  assert.equal(review(t, decision(), next(20 * 60_000, "!opus do it"), rules).score, 100, "a quarter of an hour later is another request");
  assert.equal(review(t, decision(), next(60_000, "carry on"), rules).score, 100);

  const small = review(task({ tokensOut: 100, subs: [sub(OPUS)] }), decision({ route: "opus" }), undefined, rules);
  assert.deepEqual([small.score, small.effect], [80, "same model"]);
  assert.match(small.notes.join(), /small task sent to Opus/);
  const bigOpus = review(task({ tokensOut: 9000, subs: [sub(OPUS)] }), decision({ route: "opus" }), undefined, rules);
  assert.equal(bigOpus.score, 100);
  const sys = review(task({ prompt: '<scheduled-task name="x">hand back', tokensOut: 100, subs: [sub(OPUS)] }), decision({ route: "opus" }), undefined, rules);
  assert.deepEqual([sys.score, sys.template], [70, true]);
  assert.match(sys.notes.join(), /system\/app message sent to Opus/);
  assert.equal(review(task({ tokensOut: 100, prompt: '<task-notification>' }), decision({ route: "opus" }), undefined, rules).template, true);

  const pricier = review(task({ model: SONNET, subs: [sub(OPUS)] }), decision({ route: "opus" }), undefined, rules);
  assert.equal(pricier.effect, "pricier");
  const unknown = review(task({ model: null, subs: [sub(null)] }), decision({ route: "fable" }), undefined, rules);
  assert.equal(unknown.wouldHave, "opus", "no priced main model reads as Opus");
  const floor = review(task({ corrected: true, tokensOut: 1 }), decision({ route: "haiku" }), undefined, rules);
  assert.deepEqual([floor.score, floor.grade], [30, "poor"]);
});

// @req ROUTE-6
test("the router learns from your overrides and from poorly scored reroutes", () => {
  const rv = (over: Partial<Reviewed>): Reviewed => ({ ...review(task(), decision({ route: "haiku" }), undefined, rules), ...over });
  const decisions = [
    decision({ source: "override", route: "opus", prompt: "!opus work out why the nightly job hangs" }),
    decision({ source: "override", route: "main", prompt: "!main ok" }),
    decision({ source: "llm", route: "opus", prompt: "not an override at all here" }),
    decision({ source: "override", route: "opus", prompt: "!opus work out why the nightly job hangs" }),
  ];
  const poor = (routedTo: string, text: string, notes: string[], extra: Partial<Reviewed> = {}) => rv({ grade: "poor", routedTo, text, notes, template: false, ...extra });
  const record = [
    poor("haiku", "find the slow query", ["escalated to opus"]),
    poor("sonnet", "rewrite the importer", ["you corrected it next"]),
    poor("opus", "what is a monad", ["small task sent to Opus (likely over-routed)"]),
    poor("opus", "nothing actionable", ["hint ignored: no opus subagent ran"]),
    poor("opus", "<scheduled-task>", ["escalated to opus"], { template: true }),
    rv({ grade: "good", notes: ["escalated to opus"], text: "was fine" }),
    poor("sonnet", "work out why the nightly job hangs", ["you corrected it next"]),
  ];
  const { tuning, notes } = learn({ min_conf: 0.7, examples: [{ prompt: "work out why the nightly job hangs", route: "opus", why: "old" }] }, decisions, record);
  const byPrompt = Object.fromEntries(tuning.examples.map((e) => [e.prompt, e.route]));
  assert.deepEqual(byPrompt, {
    "work out why the nightly job hangs": "opus", "find the slow query": "sonnet", "rewrite the importer": "opus", "what is a monad": "main",
  });
  assert.equal(notes.length, 1);
  assert.match(notes[0]!, /Learned 3 labelled examples \(0 from your overrides, 3 from poorly scored reroutes\)/);
  const fresh = learn(DEFAULT_TUNING, decisions, []);
  assert.match(fresh.notes[0]!, /1 from your overrides/);
  assert.deepEqual(learn(DEFAULT_TUNING, [], []), { tuning: DEFAULT_TUNING, notes: [] });
  const many = Array.from({ length: 25 }, (_, i) => decision({ source: "override", route: "opus", prompt: `!opus investigate case number ${i} thoroughly` }));
  assert.equal(learn(DEFAULT_TUNING, many, []).tuning.examples.length, 20, "the latest 20");
});

// @req ROUTE-6
test("the confidence threshold tightens when downward routes fail and relaxes when they almost never do", () => {
  const down = (n: number, poor: number): Reviewed[] =>
    Array.from({ length: n }, (_, i) => ({ ...review(task({ subs: [sub(HAIKU)] }), decision({ route: "haiku" }), undefined, rules), grade: i < poor ? ("poor" as const) : ("good" as const), text: `p${i}`, notes: [] }));
  const conf = (r: Reviewed[], c = 0.7) => learn({ min_conf: c, examples: [] }, [], r);
  assert.equal(conf(down(9, 9)).tuning.min_conf, 0.7, "under ten: no evidence");
  const tighter = conf(down(10, 3));
  assert.equal(tighter.tuning.min_conf, 0.75);
  assert.match(tighter.notes[0]!, /0\.70 → 0\.75 \(30% of 10 downward reroutes scored poor\)/);
  assert.equal(conf(down(10, 3), 0.9).tuning.min_conf, 0.9, "never above 0.9");
  assert.equal(conf(down(20, 0)).tuning.min_conf, 0.65);
  assert.equal(conf(down(20, 0), 0.6).tuning.min_conf, 0.6, "never below 0.6");
  assert.equal(conf(down(10, 0)).tuning.min_conf, 0.7, "relaxing needs twenty");
  assert.equal(conf(down(20, 2)).tuning.min_conf, 0.7, "between 5% and 15%: hold");
  assert.deepEqual(conf(down(20, 2)).notes, []);
});

// @req ROUTE-4 ROUTE-5 ROUTE-7
test("the report prices every prompt, scores real reroutes and ranks what to do next", () => {
  const day = (d: number) => NOW - d * 86_400_000;
  const tasks = [
    task({ at: day(1), prompt: "rename getUser to fetchUser in api.ts", subs: [sub(SONNET)] }),
    task({ at: day(1) + 60_000, prompt: "rotate the production credentials" }),
    task({ at: day(2), prompt: "tell me a story about a dragon" }),
    task({ at: day(9), prompt: "grep for usages of fetchUser", session: "older" }),
    task({ at: day(9) + 5000, prompt: "thanks", session: "older", model: SONNET }),
  ];
  const decisions: Decision[] = [
    decision({ at: tasks[0]!.at, prompt: "rename getUser to fetchUser in api.ts", route: "sonnet", source: "llm", ms: 4000, confidence: 0.9 }),
    decision({ at: tasks[1]!.at, prompt: "rotate the production credentials", route: "main", source: "llm" }),
    decision({ at: tasks[3]!.at, prompt: "grep for usages of fetchUser", route: "haiku", source: "rules" }),
    decision({ at: tasks[0]!.at, prompt: "x", route: "-", source: "llm-fail" }),
    decision({ at: tasks[2]!.at, prompt: "y", route: "main", source: "llm", ms: 3000 }),
    decision({ at: tasks[2]!.at, prompt: "tell me a story about a dragon", route: "opus", source: "llm", confidence: 0.8 }),
    decision({ at: tasks[2]!.at, prompt: "<scheduled-task>", route: "main", source: "template" }),
  ];
  const r = routerReport({ tasks, decisions, rules, tuning: DEFAULT_TUNING, enabled: true, now: NOW });
  assert.equal(r.enabled, true);
  assert.equal(r.prompts, 5);
  assert.equal(r.since, tasks[3]!.at);
  assert.ok(r.spend > 0);
  assert.deepEqual(r.mix, { main: 2, haiku: 1, sonnet: 1, opus: 1 });
  assert.ok(r.would.b.all > r.would.a.all, "the session on Sonnet saves more than the router alone");
  assert.ok(r.would.b.week > 0 && r.would.b.week <= r.would.b.all);
  assert.deepEqual(r.days.map((d) => d.day), [...r.days.map((d) => d.day)].sort());
  assert.equal(r.days.length, 3);
  assert.equal(r.real.rerouted, 3);
  assert.equal(r.quality.n, 3);
  assert.equal(r.quality.followed, 1);
  assert.equal(r.quality.good + r.quality.mixed + r.quality.poor, 3);
  assert.ok(r.quality.avg != null);
  assert.deepEqual(r.record.map((x) => x.at), [...r.record.map((x) => x.at)].sort((a, b) => b - a), "newest first");
  assert.equal(r.record.find((x) => x.routedTo === "haiku")!.effect, "cheaper");
  assert.ok(r.rows.every((x, i) => i === 0 || r.rows[i - 1]!.saveB >= x.saveB), "biggest saving first");
  assert.equal(r.rows.find((x) => x.text.startsWith("rotate"))!.routed, "main", "a main decision is logged but is no reroute");
  assert.equal(r.rows.find((x) => x.text.startsWith("thanks"))!.routed, null, "no decision logged");
  assert.equal(r.rows.find((x) => x.text.startsWith("rename"))!.routed, "sonnet");
  assert.deepEqual(r.sources, { llm: 4, rules: 1, "llm-fail": 1, template: 1 });

  const titles = r.levers.map((l) => l.title);
  assert.ok(titles[0]!.startsWith("Run your sessions on Sonnet"), "the biggest value per minute first");
  assert.ok(titles.includes("Decide whether routing hints should be enforced"));
  assert.ok(titles.includes("Set ANTHROPIC_API_KEY so the classifier calls the API directly"));
  assert.ok(!titles.some((t) => t.startsWith("Log the Claude CLI")), "Haiku answered, so it is not down");
  assert.deepEqual(r.levers.map((l) => l.roi), [...r.levers.map((l) => l.roi)].sort((a, b) => b - a));
  assert.equal(r.doing[0]!.title, "Keeps system and app messages on the main model");
  assert.deepEqual(r.doing.map((d) => d.score), [80, 60, 40, 20]);
  assert.equal(r.doing[1]!.status, "waiting for data");
  assert.equal(r.doing[2]!.status, "waiting for data");
  assert.equal(r.tuning.min_conf, 0.7);
});

// @req ROUTE-7
test("with Haiku down and nothing yet routed the report says what unblocks it, and an empty log is fine", () => {
  const down = routerReport({ tasks: [task({ prompt: "tell me a story about a dragon" })], decisions: [decision({ source: "llm-fail", route: "-", at: NOW - 3_600_000, prompt: "x" })], rules, tuning: { min_conf: 0.7, examples: [{ prompt: "p", route: "opus", why: "w" }] }, enabled: false, now: NOW });
  assert.ok(down.levers.some((l) => l.title.startsWith("Log the Claude CLI back in")));
  assert.equal(down.doing[1]!.status, "active");
  assert.ok(down.levers.some((l) => l.title.startsWith("Run your sessions on Sonnet")), "and it still shows the Sonnet saving");

  const empty = routerReport({ tasks: [], decisions: [], rules, tuning: DEFAULT_TUNING, enabled: false, now: NOW });
  assert.deepEqual([empty.since, empty.prompts, empty.spend, empty.quality.avg, empty.record.length, empty.days.length], [null, 0, 0, null, 0, 0]);
  assert.deepEqual(empty.levers.map((l) => l.title), ["Correct bad routes with !opus / !sonnet / !haiku / !main"]);
  const cheap = routerReport({ tasks: [task({ model: SONNET })], decisions: [], rules, tuning: DEFAULT_TUNING, enabled: true, now: NOW });
  assert.equal(cheap.levers.length, 1, "no Sonnet advice for a session already on Sonnet");
  const fast = routerReport({ tasks: [task({ prompt: "tell me about dragons" })], decisions: [decision({ ms: 800, prompt: "tell me about dragons", route: "main" })], rules, tuning: DEFAULT_TUNING, enabled: true, now: NOW });
  assert.ok(!fast.levers.some((l) => l.title.startsWith("Set ANTHROPIC_API_KEY")), "a fast classifier needs no API key");
});

// @req ROUTE-7
test("a prompt with no priced model adds no spend to the stronger-model share, and ten downward Haiku reroutes put threshold tuning to work", () => {
  const unpriced = routerReport({ tasks: [task({ model: null })], decisions: [], rules, tuning: DEFAULT_TUNING, enabled: true, now: NOW });
  assert.equal(unpriced.levers.length, 1);
  const tasks = Array.from({ length: 10 }, (_, i) => task({ at: NOW - 3_600_000 - i * 600_000, prompt: `find where handler ${i} lives`, subs: [sub(HAIKU)] }));
  const decisions = tasks.map((t) => decision({ at: t.at, prompt: t.prompt, route: "haiku", source: "llm" }));
  const r = routerReport({ tasks, decisions, rules, tuning: DEFAULT_TUNING, enabled: true, now: NOW });
  assert.equal(r.doing.find((d) => d.title === "Tunes its confidence threshold")!.status, "active");
  assert.equal(r.tuning.min_conf, 0.7, "nothing failed, but ten is too few to relax");
});

// @req ROUTE-11
test("a failed classification is not a decision: the rule decision logged beside it is the one matched and counted", () => {
  const t = task({ prompt: "Backstop capacity check across both Macs", model: SONNET, subs: [sub(HAIKU)] });
  const key = "backstop capacity check across both macs";
  const failed = decision({ at: t.at + 1000, source: "llm-fail", route: "-", prompt: t.prompt });
  const rule = decision({ at: t.at + 1000, source: "rules", route: "haiku", prompt: t.prompt });
  assert.equal(matchDecision(t, new Map([[key, [failed, rule]]])), rule, "logged first, the failure still doesn't hide the rule's decision");
  assert.equal(matchDecision(t, new Map([[key, [failed]]])), null, "a failure alone decided nothing");
  const r = routerReport({ tasks: [t], decisions: [failed, rule], rules, tuning: DEFAULT_TUNING, enabled: true, now: NOW });
  assert.equal(r.real.rerouted, 1);
  assert.equal(r.real.saved, realSaving(t));
  assert.ok(r.real.saved > 0, "the Haiku agent cost less than the main model would have");
});
