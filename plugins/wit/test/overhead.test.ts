// Wit's own tokens (BUD-7..9): tokens on every spend line (measured or estimated), each hook injection
// recorded, and the rolling last hour, day and 30 days by part, from an injected clock.
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { overhead, PARTS, readSpend, recordSpend, tokensFromUsd, WINDOWS } from "../src/core/budget.ts";
import { witHome } from "../src/core/paths.ts";
import { emit, projectSlug } from "../src/hooks/store.ts";
import { Wit } from "./hooks-helpers.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 10, 12);
const FIXTURE = join(import.meta.dirname, "fixtures", "overhead-spend.jsonl");
const saved = process.env.WIT_HOME;
before(() => {
  process.env.WIT_HOME = realpathSync(mkdtempSync(join(tmpdir(), "wit-overhead-")));
});
beforeEach(() => writeFileSync(join(witHome(), "spend.jsonl"), ""));
after(() => {
  if (saved === undefined) delete process.env.WIT_HOME;
  else process.env.WIT_HOME = saved;
});

// @req BUD-7
test("a spend line keeps its tokens and whether they were measured; an old line without tokens is estimated from its dollars", () => {
  recordSpend({ at: NOW, part: "bench", usd: 0.5, count: 1, tokens: 120_000, est: false });
  recordSpend({ at: NOW, part: "judge", usd: 0.002, count: 1, tokens: 900, est: true });
  recordSpend({ at: NOW, part: "scan", usd: 0, count: 7, tokens: 0, est: false });
  // Written by 2.4.0: no tokens. Haiku's input list price is $1 a million, Sonnet's $3.
  appendFileSync(join(witHome(), "spend.jsonl"), ['{"at":1,"part":"judge","usd":0.001,"count":1}', '{"at":1,"part":"solid","usd":0.003,"count":1}', '{"at":1,"part":"bench","usd":null,"count":1}', '{"at":1,"part":"scan","usd":0,"count":3}', '{"at":1,"part":"judge","usd":0.001,"count":1,"tokens":-5}', ""].join("\n"));
  const s = readSpend();
  assert.deepEqual(s.map((x) => [x.part, x.tokens, x.est]), [
    ["bench", 120_000, false],
    ["judge", 900, true],
    ["scan", 0, false],
    ["judge", 1000, true],
    ["solid", 1000, true],
    ["bench", 0, true],
    ["scan", 0, true],
    ["judge", 1000, true],
  ]);
  assert.equal(tokensFromUsd("scan", 5), 0, "Scan's requests are not model tokens");
  assert.equal(tokensFromUsd("judge", null), 0, "no price, no estimate: 0, still flagged");
  assert.equal(tokensFromUsd("bench", 3), 1_000_000);
  assert.equal(tokensFromUsd("inject", 1), 0);
});

// @req BUD-9
test("the rolling hour, day and 30 days include their edges, leave out older and future lines, and sum by part", () => {
  const at = (ms: number, part: string, tokens: number, est = false, usd: number | null = 0) => ({ at: NOW - ms, part, usd, count: 1, tokens, est }) as never;
  const spend = [
    at(0, "inject", 10, true, null), // now
    at(HOUR, "inject", 20, true, null), // the hour's edge: in
    at(HOUR + 1, "judge", 300, true, 0.01), // just past the hour
    at(DAY, "bench", 4000, false, 0.2), // the day's edge
    at(DAY + 1, "solid", 50_000, true, 0.15),
    at(30 * DAY, "scan", 0, false, 0), // the month's edge
    at(30 * DAY + 1, "bench", 9_999_999, false, 9), // too old
    at(-1, "judge", 777, true, 0.5), // a clock that ran ahead: not yet
  ];
  const reads = [{ at: NOW - 2 * HOUR, part: "reads" as const, usd: null, count: 1, tokens: 250, est: true }];
  const o = overhead(NOW, spend, reads);
  assert.deepEqual([o.hour.tokens, o.day.tokens, o.month.tokens], [30, 4580, 54_580]);
  assert.deepEqual([o.hour.from, o.day.from, o.month.from], [NOW - WINDOWS.hour, NOW - WINDOWS.day, NOW - WINDOWS.month]);
  assert.equal(o.now, NOW);
  assert.equal(o.hour.estimated, true);
  assert.equal(o.hour.usd, 0);
  assert.equal(o.hour.unpriced, 2, "injections have no price: counted apart, never $0");
  assert.ok(Math.abs(o.month.usd - 0.36) < 1e-9);
  assert.deepEqual(o.parts, o.month.parts);
  assert.equal(o.usd, o.month.usd);
  assert.equal(o.estimated, true);
  assert.equal(o.start.from, NOW - 30 * DAY - 1, "since the oldest line, with no project to start it");
  assert.deepEqual(o.month.parts.map((p) => p.part), PARTS.map((p) => p.id));
  const by = Object.fromEntries(o.day.parts.map((p) => [p.part, p]));
  assert.deepEqual([by.inject!.tokens, by.inject!.count, by.inject!.est, by.inject!.unpriced], [30, 2, true, 2]);
  assert.deepEqual([by.bench!.tokens, by.bench!.est], [4000, false]);
  assert.deepEqual([by.reads!.tokens, by.reads!.est], [250, true]);
  assert.ok(o.day.parts.every((p) => typeof p.label === "string" && p.label.length > 0));
  // Only measured tokens: not estimated.
  assert.equal(overhead(NOW, [at(0, "bench", 5, false, 0.1)]).hour.estimated, false);
  // A line with no tokens at all (an older caller) is estimated from its dollars.
  assert.deepEqual(overhead(NOW, [{ at: NOW, part: "bench", usd: 3, count: 1 }]).hour.parts.find((p) => p.part === "bench")!.est, true);
  assert.equal(overhead(NOW, [{ at: NOW, part: "bench", usd: 3, count: 1 }]).hour.tokens, 1_000_000);
  assert.deepEqual(overhead(NOW, spend), overhead(NOW, spend), "pure: the same data gives the same answer");
});

// @req BUD-9
test("with nothing recorded every window is 0, measured, and there is no start", () => {
  const o = overhead(NOW, [], []);
  assert.deepEqual([o.hour.tokens, o.day.tokens, o.month.tokens, o.start.tokens, o.usd, o.estimated, o.first.at, o.start.from], [0, 0, 0, 0, 0, false, null, NOW]);
  assert.ok(o.month.parts.every((p) => p.tokens === 0 && p.count === 0 && !p.est));
  assert.deepEqual(overhead(NOW).month.tokens, 0, "reads the spend log by default");
});

// @req BUD-9
test("the pinned fixture: a day of mixed old and new lines gives the pinned windows", () => {
  writeFileSync(join(witHome(), "spend.jsonl"), readFileSync(FIXTURE, "utf8"));
  const o = overhead(NOW);
  assert.deepEqual(
    { hour: o.hour.tokens, day: o.day.tokens, month: o.month.tokens, estimated: o.estimated, since: o.start.from },
    { hour: 1712, day: 157_212, month: 1_157_212, estimated: true, since: NOW - 20 * DAY },
  );
  assert.deepEqual(o.day.parts.filter((p) => p.count).map((p) => [p.part, p.tokens, p.count, p.est]), [
    ["inject", 5712, 4, true],
    ["judge", 1500, 1, true],
    ["bench", 150_000, 1, false],
  ]);
});

// @req BUD-8 PRIV-1 BUD-16
test("a hook answer the model reads is recorded as Wit's own tokens, never its text; a message only you see is not", () => {
  const w = new Wit();
  const spend = () => { try { return readFileSync(join(w.home, "spend.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
  const out = w.hook("session_start", { session_id: "s1", cwd: w.work, source: "startup" });
  const ctx = out!.hookSpecificOutput.additionalContext as string;
  const lines = spend();
  assert.equal(lines.length, 1);
  assert.deepEqual({ ...lines[0], at: 0 }, { at: 0, part: "inject", usd: null, count: 1, tokens: Math.ceil(ctx.length / 4), est: true, event: "SessionStart", project: projectSlug(w.work) }, "tagged with the project the hook ran in (BUD-16)");
  assert.ok(Math.abs(lines[0].at - Date.now()) < 60_000);
  assert.doesNotMatch(readFileSync(join(w.home, "spend.jsonl"), "utf8"), /etiquette|Grep/, "only a count, never the text");
  // A read the guard denies: its reason goes to the model too.
  w.setTuning({ read_guard: { mode: "nudge" } });
  assert.equal(w.read(w.big)!.hookSpecificOutput.permissionDecision, "deny");
  assert.deepEqual(spend().map((l) => l.event), ["SessionStart", "PreToolUse"]);
  // Nothing recorded with metrics off.
  w.hook("session_start", { session_id: "s2", cwd: w.work }, { WIT_METRICS: "off" });
  assert.equal(spend().length, 2);
});

// @req BUD-8
test("emit records only what the model reads, and a home it can't write never breaks the hook", () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "wit-emit-")));
  const keep = { WIT_HOME: process.env.WIT_HOME, WIT_METRICS: process.env.WIT_METRICS };
  const write = process.stdout.write;
  const out: string[] = [];
  process.stdout.write = ((s: string) => (out.push(s), true)) as never;
  try {
    process.env.WIT_HOME = home;
    delete process.env.WIT_METRICS;
    emit("UserPromptSubmit", "a hint only you see");
    emit("UserPromptSubmit", null, { additionalContext: "x".repeat(9) });
    emit("PreToolUse", null, { permissionDecision: "deny", permissionDecisionReason: "y".repeat(4) });
    const lines = readFileSync(join(home, "spend.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(lines.map((l) => [l.event, l.tokens]), [["UserPromptSubmit", 3], ["PreToolUse", 1]]);
    // The data home is a file: the recording fails quietly, the answer is still written.
    process.env.WIT_HOME = join(home, "spend.jsonl");
    const before = out.length;
    emit("SessionStart", null, { additionalContext: "z" });
    assert.equal(out.length, before + 1);
  } finally {
    process.stdout.write = write;
    for (const [k, v] of Object.entries(keep)) if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

// @req BUD-9 DEF-3 SNAP-1 BUD-13
test("wit_overhead answers the four windows read-only, over the API and MCP, with its metrics defined, and a snapshot keeps it", async () => {
  const { execFileSync } = await import("node:child_process");
  const { answer, project, TOOLS } = await import("../src/surfaces/api.ts");
  const { handle } = await import("../src/surfaces/mcp.ts");
  const { definition } = await import("../src/core/definitions.ts");
  const { SNAPSHOT_TOOLS } = await import("../src/surfaces/export.ts");
  const root = realpathSync(mkdtempSync(join(tmpdir(), "wit-overhead-p-")));
  execFileSync("git", ["init", "-q", root]);
  project(root, { db: ":memory:", projectsDir: mkdtempSync(join(tmpdir(), "wit-overhead-t-")) });
  // The fixture's lines, tagged for this project (BUD-16).
  const { slug } = await import("../src/core/paths.ts");
  writeFileSync(join(witHome(), "spend.jsonl"), readFileSync(FIXTURE, "utf8").split("\n").map((l) => (l.startsWith("{") ? JSON.stringify({ ...JSON.parse(l), project: slug(root) }) : l)).join("\n"));
  const o = answer("wit_overhead", {}, { root, now: NOW }) as ReturnType<typeof overhead>;
  assert.deepEqual([o.now, o.hour.tokens, o.day.tokens, o.month.tokens, o.estimated], [NOW, 1712, 157_212, 1_157_212, true]);
  assert.deepEqual(Object.keys(o).sort(), ["day", "estimated", "first", "hour", "injectPrice", "month", "name", "now", "parts", "project", "start", "taggedFrom", "usd"]);
  assert.deepEqual([o.project, (o as unknown as { name: string }).name, o.first], [slug(root), basename(root), { at: null, partial: false }], "a project with no runs has no first session");
  assert.equal(o.injectPrice, null, "no usage in this project: no model to price the injections at");
  assert.deepEqual(answer("wit_overhead", {}, { root, now: NOW }), o, "the same data, the same answer");
  const tool = TOOLS.find((t) => t.name === "wit_overhead")!;
  assert.equal(tool.write, undefined, "read-only");
  for (const id of Object.values(tool.metrics!)) assert.ok(definition(id), id);
  assert.equal(definition("budget.witTokens")!.name, "Wit's own tokens");
  assert.match(definition("budget.witTokens")!.definition, /≈/);
  assert.equal(definition("budget.injected")!.unit, "tokens");
  const list = handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { call: () => null }) as { result: { tools: { name: string; description: string }[] } };
  assert.match(list.result.tools.find((t) => t.name === "wit_overhead")!.description, /last hour, day and 30 days and since the project began/);
  assert.ok(SNAPSHOT_TOOLS.includes("wit_overhead"));
});

// @req BUD-12
test("injected tokens are priced as an estimate at the input price passed in; without it they stay unpriced, never $0", () => {
  const at = (ms: number, part: string, tokens: number, usd: number | null, est = true) => ({ at: NOW - ms, part, usd, count: 1, tokens, est }) as never;
  const spend = [at(0, "inject", 1_000_000, null), at(HOUR, "inject", 500_000, null), at(2 * HOUR, "judge", 1000, 0.5), at(DAY / 2, "inject", 100, 0.25), at(DAY / 2, "bench", 10, null, false)];
  const price = { model: "claude-sonnet-4-5", usdPerMTok: 3 };
  const bare = overhead(NOW, spend);
  assert.equal(bare.injectPrice, null);
  assert.deepEqual([bare.hour.usd, bare.hour.unpriced, bare.hour.usdEst], [0, 2, false], "unpriced, not $0");
  const o = overhead(NOW, spend, [], price);
  assert.deepEqual(o.injectPrice, { model: "claude-sonnet-4-5", label: "Sonnet 4.5", usdPerMTok: 3 });
  assert.ok(Math.abs(o.hour.usd - 4.5) < 1e-9, "1.5M tokens at $3 a million");
  assert.deepEqual([o.hour.unpriced, o.hour.usdEst], [0, true]);
  const inject = (w: typeof o.hour) => w.parts.find((p) => p.part === "inject")!;
  assert.deepEqual([inject(o.hour).usdEst, inject(o.hour).unpriced], [true, 0]);
  // A line that already has dollars keeps them; another part with no price stays unpriced.
  assert.ok(Math.abs(o.day.usd - (4.5 + 0.5 + 0.25)) < 1e-9);
  assert.deepEqual([o.day.unpriced, o.day.parts.find((p) => p.part === "bench")!.usdEst], [1, false], "only injections are estimated");
  assert.equal(o.day.parts.find((p) => p.part === "judge")!.usdEst, false, "a measured price is no estimate");
  assert.equal(o.usd, o.month.usd);
  assert.equal(o.month.usdEst, true);
  assert.deepEqual(overhead(NOW, spend, [], price), o, "pure");
  // A part with nothing to price: no estimate.
  assert.equal(overhead(NOW, [at(0, "judge", 5, 0.1)], [], price).hour.usdEst, false);
});

// @req BUD-12
test("the model the injections are priced at is the one with the most tokens in the last 30 days that has a price", async () => {
  const { openStore } = await import("../src/core/store.ts");
  const { mostUsedModel } = await import("../src/analyze/witReads.ts");
  const db = openStore(":memory:");
  assert.equal(mostUsedModel(db, NOW - 30 * DAY, NOW), null, "no usage: nothing to price at");
  const put = db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached) values ('s', ?, ?, ?, ?, ?, ?)");
  put.run("a", NOW - DAY, "claude-sonnet-4-5", 1000, 500, 0);
  put.run("b", NOW - DAY, "claude-opus-4-5", 400, 100, 0);
  put.run("c", NOW - DAY, "mystery-model", 90_000, 90_000, 0);
  put.run("d", NOW - DAY, null, 90_000, 0, 0);
  put.run("e", NOW - 90 * DAY, "claude-opus-4-5", 9_000_000, 0, 0);
  assert.deepEqual(mostUsedModel(db, NOW - 30 * DAY, NOW), { model: "claude-sonnet-4-5", usdPerMTok: 3 }, "the unpriced and the old do not count");
  put.run("f", NOW - DAY, "claude-opus-4-5", 5000, 0, 0);
  assert.deepEqual(mostUsedModel(db, NOW - 30 * DAY, NOW), { model: "claude-opus-4-5", usdPerMTok: 5 });
  db.prepare("update usage set model = 'mystery-model'").run();
  assert.equal(mostUsedModel(db, NOW - 30 * DAY, NOW), null, "only unpriced models: leave the injections unpriced");
});

// @req BUD-12
test("wit_overhead prices the injections at the model used most in this project, and says which", async () => {
  const { execFileSync } = await import("node:child_process");
  const { answer, project } = await import("../src/surfaces/api.ts");
  const root = realpathSync(mkdtempSync(join(tmpdir(), "wit-overhead-m-")));
  execFileSync("git", ["init", "-q", root]);
  const p = project(root, { db: ":memory:", projectsDir: mkdtempSync(join(tmpdir(), "wit-overhead-mt-")) });
  const { slug } = await import("../src/core/paths.ts");
  writeFileSync(join(witHome(), "spend.jsonl"), `${JSON.stringify({ at: NOW - 1000, part: "inject", usd: null, count: 1, tokens: 1_000_000, est: true, project: slug(root) })}\n`);
  const none = answer("wit_overhead", {}, { root, now: NOW }) as ReturnType<typeof overhead>;
  assert.deepEqual([none.injectPrice, none.hour.usd, none.hour.unpriced], [null, 0, 1]);
  p.db.prepare("insert into usage (session, message_id, at, model, tokens_in) values ('s', 'm', ?, 'claude-sonnet-4-5', 10)").run(NOW - HOUR);
  const o = answer("wit_overhead", {}, { root, now: NOW }) as ReturnType<typeof overhead>;
  assert.deepEqual(o.injectPrice, { model: "claude-sonnet-4-5", label: "Sonnet 4.5", usdPerMTok: 3 });
  assert.ok(Math.abs(o.hour.usd - 3) < 1e-9);
  assert.equal(o.hour.usdEst, true);
  const { definition } = await import("../src/core/definitions.ts");
  assert.match(definition("budget.witTokens")!.definition, /injected context is priced as an estimate/i);
  assert.match(definition("budget.injected")!.definition, /input price/);
  assert.doesNotMatch(definition("budget.injected")!.definition, /and unpriced because/);
});
