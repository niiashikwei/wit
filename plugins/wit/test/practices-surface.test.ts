// The practice tools, the dashboard's POST, the CLI, the reviewer agents and the blind SOLID judge (PRAC-3, PRAC-9, PRAC-11, PRAC-12).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { practicesReport } from "../src/analyze/practices.ts";
import { readSpend, recordSpend, setBudget } from "../src/core/budget.ts";
import { openStore } from "../src/core/store.ts";
import { practicesDir, readState } from "../src/hooks/practices.ts";
import { judgeSolid, parseScores, SAMPLE, solidPrompt } from "../src/improve/solidJudge.ts";
import { claudeRunner, REPLY_TOKENS } from "../src/improve/promptJudge.ts";
import { project, TOOLS } from "../src/surfaces/api.ts";
import { main } from "../src/surfaces/cli.ts";
import { handle } from "../src/surfaces/mcp.ts";
import { practicesSummary } from "../src/surfaces/practices.ts";
import { serveWeb } from "../src/surfaces/server.ts";
import { PLUGIN } from "./hooks-helpers.ts";
import { slug } from "../src/core/paths.ts";
import { apply } from "../src/collect/ingest.ts";

const ENV = ["WIT_HOME", "WIT_DB", "WIT_PROJECT", "CLAUDE_CONFIG_DIR", "WIT_PORT", "CLAUDE_PROJECT_DIR", "WIT_CLAUDE_BIN"] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-practices-surface-")));
const NOW = Date.UTC(2026, 11, 9, 12);
const MIN = 60_000;
let n = 0;
const reset = () => {
  process.env.WIT_HOME = join(tmp, `home${++n}`);
};

before(() => {
  process.env.WIT_DB = ":memory:";
  process.env.CLAUDE_CONFIG_DIR = join(tmp, "claude");
  for (const k of ["WIT_PROJECT", "WIT_PORT", "CLAUDE_PROJECT_DIR", "WIT_CLAUDE_BIN"]) delete process.env[k];
  mkdirSync(join(tmp, "claude"), { recursive: true });
  reset();
});
after(() => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  rmSync(tmp, { recursive: true, force: true });
});

// @req PRAC-3
test("the testing, design and requirements reviewers are read-only Sonnet agents that end with a verdict line", () => {
  for (const [name, item] of [["practice-tests", "tdd=pass|fail"], ["practice-design", "solid=pass|fail"], ["practice-requirements", "requirements=pass|fail"]] as const) {
    const text = readFileSync(join(PLUGIN, "agents", `${name}.md`), "utf8");
    const front = /^---\n([\s\S]*?)\n---\n/.exec(text)![1]!;
    assert.match(front, new RegExp(`^name: ${name}$`, "m"));
    assert.match(front, /^model: sonnet$/m);
    const tools = /^tools: (.*)$/m.exec(front)![1]!.split(/,\s*/);
    assert.ok(!tools.some((t) => /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(t)), `${name} has no edit tools`);
    assert.match(text, /PRACTICE-VERDICT/);
    assert.ok(text.includes(item), name);
    assert.match(text, /never edit/);
  }
});

// @req PRAC-11
test("reading the practices is read-only; switching and scoring are write tools that never reach MCP", () => {
  assert.ok(!TOOLS.find((t) => t.name === "wit_practices")!.write);
  const list = handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { call: () => null }) as any;
  const names = list.result.tools.map((t: any) => t.name);
  assert.ok(names.includes("wit_practices"));
  for (const name of ["wit_practice_toggle", "wit_practice_score"]) {
    const t = TOOLS.find((x) => x.name === name)!;
    assert.deepEqual([t.write, t.mcp], [true, false], name);
    assert.ok(!names.includes(name), `${name} listed over MCP`);
    const call = handle({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: { id: "tdd", on: true } } }, { call: () => assert.fail("must not run") }) as any;
    assert.equal(call.result.isError, true);
  }
  reset();
  const root = join(tmp, "proj");
  mkdirSync(root, { recursive: true });
  const p = project(root);
  const report = TOOLS.find((t) => t.name === "wit_practices")!.run(p, {}, NOW) as ReturnType<typeof practicesReport>;
  assert.deepEqual([report.cards.length, report.on, report.adherence], [10, 0, null]);
  const toggle = TOOLS.find((t) => t.name === "wit_practice_toggle")!;
  assert.deepEqual(toggle.run(p, { id: "plan", on: true }, NOW), { id: "plan", on: true, changed: true });
  assert.deepEqual(Object.keys(readState()), ["plan"]);
  assert.deepEqual(toggle.run(p, { id: "plan", on: "yes" }, NOW), { id: "plan", on: false, changed: true }, "only a real true switches it on");
  assert.throws(() => toggle.run(p, { id: "nope", on: true }, NOW), /Unknown practice/);
  assert.deepEqual(TOOLS.find((t) => t.name === "wit_practice_score")!.run(p, {}, NOW), { judged: 0, skipped: 0, blocked: null });
});

// @req PRAC-11
test("the dashboard switches a practice only by a same-origin POST with Wit's header", async () => {
  reset();
  const root = join(tmp, "web");
  mkdirSync(root, { recursive: true });
  const s = await serveWeb({ root, port: 0 });
  const port = (s.address() as { port: number }).port;
  const url = `http://127.0.0.1:${port}/api/wit_practice_toggle`;
  const hdr = { "content-type": "application/json", "x-wit": "1" };
  const body = JSON.stringify({ id: "tdd", on: true });
  assert.equal((await fetch(url)).status, 405);
  assert.equal((await fetch(url, { method: "POST", body })).status, 403);
  assert.equal((await fetch(url, { method: "POST", headers: { ...hdr, origin: "https://evil.example" }, body })).status, 403);
  assert.deepEqual(readState(), {});
  const ok = await fetch(url, { method: "POST", headers: { ...hdr, origin: `http://localhost:${port}` }, body });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { id: "tdd", on: true, changed: true });
  const view = await (await fetch(`http://127.0.0.1:${port}/api/wit_practices`)).json();
  assert.equal(view.cards.find((c: any) => c.id === "tdd").on, true);
  const bad = await fetch(url, { method: "POST", headers: hdr, body: JSON.stringify({ id: "nope", on: true }) });
  assert.equal(bad.status, 500);
  assert.match((await bad.json()).error, /Unknown practice/);
  s.closeAllConnections();
  await new Promise((r) => s.close(r));
});

// @req PRAC-12
test("wit practices prints each practice, switches them and refuses what it can't do", async () => {
  reset();
  const root = join(tmp, "cli");
  mkdirSync(root, { recursive: true });
  const out: string[] = [];
  const err: string[] = [];
  const codes: number[] = [];
  const io = { log: (l: string) => void out.push(l), error: (l: string) => void err.push(l), status: () => {}, open: () => {}, exit: (c: number) => void codes.push(c) };
  const run = (...argv: string[]) => main([...argv, "--project", root], io);
  await run("practices");
  const first = out.pop()!;
  assert.match(first, /^0 of 10 practices on, gain so far \$0\.00 \(each task counted once\)\.\n\[off\] router +no holdout: see `wit router`.*\n\[off\] tdd +with 0 tasks in 0 sessions · without 0 in 0 · too early \(0 of 8 sessions without\)/);
  await run("practices", "on", "tdd");
  assert.equal(out.pop(), "tdd on.");
  await run("practices", "on", "tdd");
  assert.equal(out.pop(), "tdd on (no change).");
  await run("practices", "status");
  assert.match(out.pop()!, /^1 of 10 practices on\.? ?.*\n\[off\] router[^\n]*\n\[on\]  tdd/s);
  await run("practices", "off", "tdd");
  assert.equal(out.pop(), "tdd off.");
  await run("practices", "score");
  assert.equal(out.pop(), "SOLID: scored 0 tasks, skipped 0.");
  setBudget({ amount: 1, period: "day" });
  recordSpend({ at: Date.now(), part: "solid", usd: 2, count: 1 });
  await run("practices", "score");
  assert.equal(out.pop(), "SOLID: scored 0 tasks, skipped 0. Stopped: Wit's budget ($1.00 a day) has nothing left.");
  setBudget(null);
  await run("practices", "on");
  assert.deepEqual([err.pop(), codes.pop()], ["Usage: wit practices [status | on <id> | off <id> | score]", 2]);
  await run("practices", "nonsense");
  assert.deepEqual([err.pop(), codes.pop()], ["Usage: wit practices [status | on <id> | off <id> | score]", 2]);
  await run("practices", "on", "nope");
  assert.match(err.pop()!, /Unknown practice "nope"/);
  assert.equal(codes.pop(), 1);
});

// @req PRAC-12
test("the summary shows adherence, sessions and tasks per arm, a verdict word for each proven practice and the router's pointer", () => {
  const card = (id: string, over: object) => ({ id, on: true, nWith: 12, nWithout: 11, sWith: 9, sWithout: 8, needed: 10, neededSessions: 8, verdict: "helping", state: "helping", ...over });
  const text = practicesSummary({ on: 3, total: 10, adherence: 81, gain: { usd: 12.5, minutes: 30 }, tooEarly: 0, now: NOW, cards: [card("router", { state: "counterfactual" }), card("tdd", {}), card("plan", { verdict: "hurting" }), card("solid", { verdict: "none", on: false }), card("mockup", { verdict: "early", sWithout: 3 })] } as any);
  assert.equal(text.split("\n")[0], "3 of 10 practices on, adherence 81%, gain so far $12.50 (each task counted once).");
  assert.match(text, /\[on\]  router +no holdout: see `wit router` for what each prompt would have cost/);
  assert.match(text, /\[on\]  tdd +with 12 tasks in 9 sessions · without 11 in 8 · Helping/);
  assert.match(text, /\[on\]  plan +with 12 tasks in 9 sessions · without 11 in 8 · Hurting/);
  assert.match(text, /\[off\] solid +with 12 tasks in 9 sessions · without 11 in 8 · No clear difference/);
  assert.match(text, /\[on\]  mockup +with 12 tasks in 9 sessions · without 11 in 3 · too early \(3 of 8 sessions without\)/);
});

// @req PRAC-12 PRAC-37
test("the summary gives a practice measured on subagent runs a second line part: its runs, the prompted ones left out, and their verdict", () => {
  const card = (id: string, over: object) => ({ id, on: true, nWith: 2, nWithout: 0, sWith: 2, sWithout: 0, needed: 10, neededSessions: 8, verdict: "early", state: "early", ...over });
  const text = practicesSummary({ on: 2, total: 10, adherence: null, gain: { usd: 0, minutes: 0 }, tooEarly: 1, now: NOW, cards: [
    card("tdd", { state: "helping", verdictBy: "runs", runs: { nWith: 14, nWithout: 11, prompted: 3, verdict: "helping" } }),
    card("coverage", { runs: { nWith: 1, nWithout: 0, prompted: 0, verdict: "early" } }),
  ] } as any);
  assert.match(text, /\[on\]  tdd +with 2 tasks in 2 sessions · without 0 in 0 · too early \(0 of 8 sessions without\) · subagent runs: with 14 · without 11 \(3 prompted, left out\) · Helping/);
  assert.match(text, /\[on\]  coverage .* · subagent runs: with 1 · without 0 · too early$/m);
});

/** The judged tasks' project: under folders named scratchpad and tests, as a temp folder can be, whatever TMPDIR is. */
const JUDGE_SRC = join(tmp, "scratchpad", "tests", "judge-src");
const judged = () => {
  const db = openStore(":memory:");
  const code = JUDGE_SRC;
  mkdirSync(code, { recursive: true });
  writeFileSync(join(code, "a.ts"), "export const a = 1;\n".repeat(400));
  const prompt = db.prepare("insert into prompts (session, at, text) values (?, ?, ?)");
  const run = db.prepare("insert into runs (id, kind, name, session, started_at, duration_ms, outcome, trigger) values (?, 'tool', 'Edit', ?, ?, 5, 'ok', ?)");
  const arms: string[] = [];
  for (let i = 0; i < SAMPLE + 6; i++) {
    const s = `j${i}`;
    prompt.run(s, NOW - (i + 1) * 60 * MIN, `change ${i}`);
    run.run(`${s}-e`, s, NOW - (i + 1) * 60 * MIN + 1000, i === 3 ? join(code, "missing.ts") : join(code, "a.ts"));
    arms.push(JSON.stringify({ ts: 1, s, id: "solid", arm: i % 2 ? "with" : "without" }));
  }
  prompt.run("other", NOW - MIN, "no arm for this one");
  run.run("other-e", "other", NOW - MIN + 1000, join(code, "a.ts"));
  mkdirSync(practicesDir(), { recursive: true });
  writeFileSync(join(practicesDir(), "arms.jsonl"), arms.join("\n") + "\n");
  return db;
};

// @req PRAC-9
test("the judge's answer is five scores in a JSON object, or nothing", () => {
  assert.deepEqual(parseScores('Sure: {"S":80,"O":60,"L":100,"I":40,"D":70} done'), { principles: { S: 80, O: 60, L: 100, I: 40, D: 70 }, score: 70 });
  assert.equal(parseScores('{"S":150,"O":-5,"L":0,"I":0,"D":0}')!.principles.S, 100, "clamped");
  assert.equal(parseScores('{"S":150,"O":-5,"L":0,"I":0,"D":0}')!.principles.O, 0);
  assert.equal(parseScores("no scores here"), null);
  assert.equal(parseScores('{"S":1,"O":2}'), null);
  assert.equal(parseScores('{"S":"a","O":1,"L":1,"I":1,"D":1}'), null);
  assert.equal(parseScores("{not json}"), null);
  const prompt = solidPrompt([{ path: "/p/a.ts", text: "code" }]);
  assert.match(prompt, /SOLID/);
  assert.match(prompt, /--- \/p\/a\.ts\ncode/);
  assert.doesNotMatch(prompt, /\bwith(out)? (the )?practice|\barm\b/i, "the judge isn't told which arm");
});

// @req PRAC-9 BUD-2 BUD-7
test("the judge scores a sample of unjudged coding tasks without being told their arm, once each", () => {
  reset();
  const db = judged();
  const seen: string[] = [];
  const answers = ['{"S":90,"O":80,"L":70,"I":60,"D":50}', "garbage"];
  const r1 = judgeSolid(db, NOW, JUDGE_SRC, (input) => (seen.push(input), answers[seen.length === 2 ? 1 : 0]!));
  assert.deepEqual(r1, { judged: SAMPLE - 2, skipped: 2, blocked: null }, "one unreadable file and one unscorable answer are skipped");
  assert.equal(seen.length, SAMPLE - 1, "no call for a task whose files can't be read");
  assert.ok(seen.every((s) => !/export const a = 1;\n(.*\n){150}/.test(s)), "at most 150 lines of a file");
  assert.ok(seen.every((s) => s.includes("a.ts")));
  // Each prompt sent is Wit's own tokens (BUD-7): its size at about 4 characters a token plus the reply's allowance, an estimate.
  assert.deepEqual(readSpend().filter((s) => s.part === "solid").map((s) => [s.tokens, s.est]), seen.map((s) => [Math.ceil(s.length / 4) + 300, true]));
  // Its dollars are the text sent as input and the allowance as output, each once: Sonnet 4.5 at $3 and $15 a million.
  assert.deepEqual(readSpend().filter((s) => s.part === "solid").map((s) => s.usd), seen.map((s) => (Math.ceil(s.length / 4) * 3 + REPLY_TOKENS * 15) / 1e6), "the unscorable answer included");
  const lines = readFileSync(join(practicesDir(), "solid.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => !l.skipped);
  assert.equal(lines.length, SAMPLE - 2);
  assert.deepEqual([lines[0].score, lines[0].principles.S, lines[0].at], [70, 90, NOW]);
  assert.ok(lines.every((l) => l.arm === "with" || l.arm === "without"));
  assert.ok(!lines.some((l) => l.session === "other"), "a session with no SOLID arm isn't judged");
  const r2 = judgeSolid(db, NOW, JUDGE_SRC, () => '{"S":50,"O":50,"L":50,"I":50,"D":50}');
  assert.equal(r2.judged + r2.skipped, 6, "the rest next time; judged and skipped ones are not tried again");
  assert.equal(practicesReport(db, NOW).cards.find((c) => c.id === "solid")!.needsScore, false);
});

// @req PRAC-9 BUD-2
test("the default judge runs Sonnet through the claude CLI and says so when it can't", () => {
  reset();
  const db = judged();
  const bin = join(tmp, "fake-claude.sh");
  writeFileSync(bin, '#!/bin/sh\ncat >/dev/null\nif [ "$2" = "--model" ] && [ "$3" = "sonnet" ]; then echo \'{"S":10,"O":20,"L":30,"I":40,"D":50}\'; else echo wrong-model; fi\n', { mode: 0o755 });
  process.env.WIT_CLAUDE_BIN = bin;
  try {
    assert.deepEqual(judgeSolid(db, NOW, null), { judged: SAMPLE - 1, skipped: 1, blocked: null }, "with no folder known, the files' names alone say they are code");
    assert.equal(claudeRunner("x", bin, "sonnet").trim(), '{"S":10,"O":20,"L":30,"I":40,"D":50}');
    assert.equal(claudeRunner("x", bin).trim(), "wrong-model", "Haiku stays the default");
    process.env.WIT_CLAUDE_BIN = join(tmp, "no-such-claude");
    const spent = readSpend().length;
    assert.throws(() => judgeSolid(judged(), NOW, JUDGE_SRC), /Couldn't run/);
    assert.equal(readSpend().length, spent, "a judge that could not be run spent nothing");
  } finally {
    delete process.env.WIT_CLAUDE_BIN;
  }
});

// @req PRAC-9 BUD-16
test("a skipped task is recorded with why, so unreadable tasks can't hold the sample up or be billed again", () => {
  reset();
  const db = judged();
  let calls = 0;
  judgeSolid(db, NOW, JUDGE_SRC, () => (calls++, "no scores"));
  const skipped = readFileSync(join(practicesDir(), "solid.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual([skipped.length, new Set(skipped.map((l) => l.skipped)).size], [SAMPLE, 2], "unreadable and unscored, said apart");
  assert.ok(skipped.every((l) => typeof l.task === "string" && l.score === undefined));
  const again = judgeSolid(db, NOW, JUDGE_SRC, () => (calls++, '{"S":50,"O":50,"L":50,"I":50,"D":50}'), "-p-acme");
  assert.deepEqual([again.judged, again.skipped, calls], [6, 0, SAMPLE - 1 + 6], "the next run moves on to the rest");
  assert.deepEqual([...new Set(readSpend().filter((l) => l.part === "solid").map((l) => l.project))], [undefined, "-p-acme"], "each spend line names the project it judged for, when given (BUD-16)");
  assert.equal(practicesReport(db, NOW).cards.find((c) => c.id === "solid")!.nWith + practicesReport(db, NOW).cards.find((c) => c.id === "solid")!.nWithout, 6, "skips are not scores");
});

// @req BUD-16
test("wit_practice_score tags the SOLID judge's spend with the project it judged, from the project's folder", () => {
  reset();
  // The project's folder is the judged code's (JUDGE_SRC): the judge reads a task's files by their path in it (PRAC-9, 2.13).
  const root = JUDGE_SRC;
  const p = { ...project(root), db: judged() };
  const bin = join(tmp, "fake-claude-tag.sh");
  writeFileSync(bin, '#!/bin/sh\ncat >/dev/null\necho \'{"S":60,"O":60,"L":60,"I":60,"D":60}\'\n', { mode: 0o755 });
  process.env.WIT_CLAUDE_BIN = bin;
  try {
    TOOLS.find((t) => t.name === "wit_practice_score")!.run(p, {}, NOW);
  } finally {
    delete process.env.WIT_CLAUDE_BIN;
  }
  const tags = readSpend().filter((l) => l.part === "solid").map((l) => l.project);
  assert.ok(tags.length > 0, "the judge ran");
  assert.deepEqual([...new Set(tags)], [slug(root)]);
});

// @req PRAC-9
test("a file a shell command edited by a relative path is read from the session's folder", () => {
  reset();
  const db = openStore(":memory:");
  const code = join(tmp, "judge-rel");
  mkdirSync(join(code, "src"), { recursive: true });
  writeFileSync(join(code, "src", "b.ts"), "export const b = 2;\n");
  db.prepare("insert into prompts (session, at, text) values ('r1', ?, 'tidy b')").run(NOW - 60 * MIN);
  db.prepare("insert into runs (id, kind, name, session, started_at, duration_ms, outcome, trigger, cwd) values ('r1-e', 'tool', 'Bash', 'r1', ?, 5, 'ok', ?, ?)").run(NOW - 60 * MIN + 1000, "sed -i '' 's/1/2/' src/b.ts", code);
  mkdirSync(practicesDir(), { recursive: true });
  writeFileSync(join(practicesDir(), "arms.jsonl"), JSON.stringify({ ts: 1, s: "r1", id: "solid", arm: "with" }) + "\n");
  const seen: string[] = [];
  assert.deepEqual(judgeSolid(db, NOW, null, (i) => (seen.push(i), '{"S":60,"O":60,"L":60,"I":60,"D":60}')), { judged: 1, skipped: 0, blocked: null });
  assert.match(seen[0]!, /export const b = 2;/);
});

// @req PRAC-9 PROD-9
test("the judge samples and reads the project's code by its path in the project: a test folder inside it is left out, folders above it never decide", () => {
  reset();
  const root = join(tmp, "tests", "judge-folders");
  mkdirSync(join(root, "src"), { recursive: true });
  mkdirSync(join(root, "test"), { recursive: true });
  writeFileSync(join(root, "src", "a.ts"), "export const a = 1;\n");
  writeFileSync(join(root, "test", "helpers.ts"), "export const helper = 1;\n");
  const outside = join(tmp, "tests", "elsewhere", "tests", "c.ts");
  mkdirSync(join(outside, ".."), { recursive: true });
  writeFileSync(outside, "export const c = 3;\n");
  const db = openStore(":memory:");
  const edit = db.prepare("insert into runs (id, kind, name, session, started_at, duration_ms, outcome, trigger, cwd) values (?, 'tool', 'Edit', ?, ?, 5, 'ok', ?, ?)");
  const arms: string[] = [];
  // f1 changed source, a test helper and a file outside the project; f2 only the helper (no code task); f3 the same as f1, its folder known only from the session.
  for (const [s, files, cwd] of [["f1", ["src/a.ts", "test/helpers.ts", outside], null], ["f2", ["test/helpers.ts"], null], ["f3", ["src/a.ts", "test/helpers.ts"], root]] as const) {
    db.prepare("insert into prompts (session, at, text) values (?, ?, 'change it')").run(s, NOW - 60 * MIN);
    files.forEach((f, i) => edit.run(`${s}-${i}`, s, NOW - 60 * MIN + (i + 1) * 1000, f.startsWith("/") ? f : join(root, f), cwd));
    arms.push(JSON.stringify({ ts: 1, s, id: "solid", arm: "with" }));
  }
  mkdirSync(practicesDir(), { recursive: true });
  writeFileSync(join(practicesDir(), "arms.jsonl"), arms.join("\n") + "\n");
  const seen: string[] = [];
  const r = judgeSolid(db, NOW, root, (i) => (seen.push(i), '{"S":60,"O":60,"L":60,"I":60,"D":60}'));
  assert.deepEqual(r, { judged: 2, skipped: 0, blocked: null }, "f2 wrote only a test: no code to judge");
  assert.ok(seen.every((x) => x.includes("export const a = 1;") && !x.includes("helper")), "the test helper isn't sent as code");
  assert.equal(seen.filter((x) => x.includes("export const c = 3;")).length, 1, "a file outside the project is judged by its name alone, so no folder above it decides");
  // Through the tool, the project's own folder is the base.
  reset();
  const proj = join(tmp, "tests", "judge-tool");
  mkdirSync(join(proj, "src"), { recursive: true });
  mkdirSync(join(proj, "test"), { recursive: true });
  writeFileSync(join(proj, "src", "a.ts"), "export const a = 1;\n");
  writeFileSync(join(proj, "test", "helpers.ts"), "export const helper = 1;\n");
  const p = project(proj);
  p.db.prepare("insert into prompts (session, at, text) values ('t1', ?, 'change it')").run(NOW - 60 * MIN);
  ["src/a.ts", "test/helpers.ts"].forEach((f, i) => p.db.prepare("insert into runs (id, kind, name, session, started_at, duration_ms, outcome, trigger) values (?, 'tool', 'Edit', 't1', ?, 5, 'ok', ?)").run(`t1-${i}`, NOW - 60 * MIN + (i + 1) * 1000, join(proj, f)));
  mkdirSync(practicesDir(), { recursive: true });
  writeFileSync(join(practicesDir(), "arms.jsonl"), JSON.stringify({ ts: 1, s: "t1", id: "solid", arm: "with" }) + "\n");
  const bin = join(tmp, "fake-claude-helper.sh");
  writeFileSync(bin, '#!/bin/sh\nif grep -q helper; then echo no; else echo \'{"S":10,"O":20,"L":30,"I":40,"D":50}\'; fi\n', { mode: 0o755 });
  process.env.WIT_CLAUDE_BIN = bin;
  try {
    assert.deepEqual(TOOLS.find((t) => t.name === "wit_practice_score")!.run(p, {}, NOW), { judged: 1, skipped: 0, blocked: null });
  } finally {
    delete process.env.WIT_CLAUDE_BIN;
  }
});

// @req PRAC-9 PROD-9
test("the judge reads each shell edit as its shell meant it: from the folder that call ran in, ~ the home folder", () => {
  reset();
  const root = join(tmp, "judge-shell");
  const home = join(tmp, "judge-shell-home");
  for (const d of [join(root, "src"), join(root, "test"), join(root, "web"), join(home, "lib")]) mkdirSync(d, { recursive: true });
  writeFileSync(join(root, "src", "a.ts"), "export const a = 1;\n");
  writeFileSync(join(root, "test", "helpers.ts"), "export const helper = 1;\n");
  writeFileSync(join(home, "lib", "h.ts"), "export const h = 1;\n");
  const db = openStore(":memory:");
  db.prepare("insert into prompts (session, at, text) values ('sh', ?, 'change it')").run(NOW - 60 * MIN);
  const bash = db.prepare("insert into runs (id, kind, name, session, started_at, duration_ms, outcome, trigger, cwd) values (?, 'tool', 'Bash', 'sh', ?, 5, 'ok', ?, ?)");
  // From web/: a test helper and the source up a folder, and a file in the home folder; the session's latest folder is the project's.
  ([["sed -i '' s/1/2/ ../test/helpers.ts", join(root, "web")], ["sed -i '' s/1/2/ ../src/a.ts", join(root, "web")], ["sed -i '' s/1/2/ ~/lib/h.ts", join(root, "web")], ["ls", root]] as const).forEach(([cmd, cwd], i) =>
    bash.run(`sh-${i}`, NOW - 60 * MIN + (i + 1) * 1000, cmd, cwd),
  );
  mkdirSync(practicesDir(), { recursive: true });
  writeFileSync(join(practicesDir(), "arms.jsonl"), JSON.stringify({ ts: 1, s: "sh", id: "solid", arm: "with" }) + "\n");
  const was = process.env.HOME;
  process.env.HOME = home;
  try {
    const seen: string[] = [];
    assert.deepEqual(judgeSolid(db, NOW, root, (i) => (seen.push(i), '{"S":60,"O":60,"L":60,"I":60,"D":60}')), { judged: 1, skipped: 0, blocked: null });
    assert.match(seen[0]!, /export const a = 1;/, "../src/a.ts from web/ is the project's src/a.ts");
    assert.match(seen[0]!, /export const h = 1;/, "~ is the home folder");
    assert.doesNotMatch(seen[0]!, /helper/, "../test/helpers.ts from web/ is a test, not code");
  } finally {
    process.env.HOME = was;
  }
});

// @req PRAC-9 BUD-3
test("the judge sends nothing once Wit's budget has nothing left", () => {
  reset();
  const db = judged();
  setBudget({ amount: 1, period: "day" });
  recordSpend({ at: NOW - 1000, part: "solid", usd: 2, count: 1 });
  let calls = 0;
  const r = judgeSolid(db, NOW, JUDGE_SRC, () => (calls++, '{"S":50,"O":50,"L":50,"I":50,"D":50}'));
  assert.deepEqual([r.judged, r.skipped, calls], [0, 0, 0]);
  assert.match(r.blocked!, /nothing left/);
});

// @req PRAC-14
test("the router card follows the router's own flag, and one tool switches every practice, router included", () => {
  reset();
  const root = join(tmp, "all");
  mkdirSync(root, { recursive: true });
  const p = project(root);
  const tool = (name: string) => TOOLS.find((t) => t.name === name)!;
  const router = (on: boolean) => (tool("wit_router_toggle").run(p, { on }, NOW), (tool("wit_practices").run(p, {}, NOW) as ReturnType<typeof practicesReport>).cards.find((c) => c.id === "router")!.on);
  assert.equal(router(true), true, "switching the router on shows on");
  assert.equal(router(false), false);
  const all = tool("wit_practices_all");
  assert.deepEqual([all.write, all.mcp], [true, false]);
  assert.deepEqual(all.run(p, { on: true }, NOW), { on: true, changed: 10, errors: [] });
  const report = tool("wit_practices").run(p, {}, NOW) as ReturnType<typeof practicesReport>;
  assert.deepEqual([report.on, report.total], [10, 10]);
  assert.deepEqual(all.run(p, { on: true }, NOW), { on: true, changed: 0, errors: [] }, "already on changes nothing");
  assert.deepEqual(all.run(p, { on: false }, NOW), { on: false, changed: 10, errors: [] });
  assert.deepEqual(Object.keys(readState()), []);
  assert.equal((tool("wit_practices").run(p, {}, NOW) as ReturnType<typeof practicesReport>).on, 0);
  // A router that can't be switched is reported and the nine practices still go.
  writeFileSync(join(tmp, "claude", "settings.json"), "{not json");
  const partial = all.run(p, { on: true }, NOW) as { changed: number; errors: { id: string; message: string }[] };
  assert.equal(partial.changed, 9);
  assert.deepEqual(partial.errors.map((e) => e.id), ["router"]);
  assert.match(partial.errors[0]!.message, /not valid JSON/);
  rmSync(join(tmp, "claude", "settings.json"));
});

// @req PRAC-14
test("wit practices on all and off all switch everything, and say what they couldn't", async () => {
  reset();
  const root = join(tmp, "cli-all");
  mkdirSync(root, { recursive: true });
  const out: string[] = [];
  const err: string[] = [];
  const codes: number[] = [];
  const io = { log: (l: string) => void out.push(l), error: (l: string) => void err.push(l), status: () => {}, open: () => {}, exit: (c: number) => void codes.push(c) };
  const run = (...argv: string[]) => main([...argv, "--project", root], io);
  await run("practices", "on", "all");
  assert.equal(out.pop(), "All practices on.");
  assert.equal(Object.keys(readState()).length, 9);
  await run("practices", "off", "all");
  assert.equal(out.pop(), "All practices off.");
  assert.deepEqual(codes, []);
  writeFileSync(join(tmp, "claude", "settings.json"), "{not json");
  await run("practices", "on", "all");
  assert.equal(out.pop(), "All practices on, except router.");
  assert.match(err.pop()!, /^router: Refused/);
  assert.equal(codes.pop(), 1);
  rmSync(join(tmp, "claude", "settings.json"));
});

// @req PRAC-10 PRAC-39
test("wit_practices answers over the page's range (30 days unless asked), with your rate and the practices' tools", () => {
  reset();
  const root = join(tmp, "proj-tools");
  mkdirSync(join(root, ".claude", "hooks"), { recursive: true });
  writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: ".claude/hooks/coverage-gate.sh" }] }] } }));
  const p = project(root);
  const tool = TOOLS.find((t) => t.name === "wit_practices")!;
  assert.deepEqual(Object.keys(tool.inputSchema.properties as object), ["range", "project"]);
  const r = tool.run(p, {}, NOW) as any;
  assert.equal(r.range, "30d");
  assert.deepEqual([r.rate.usdPerHour, r.rate.isDefault], [100, true]);
  assert.deepEqual(r.hookWait, { ms: 0, byHook: {} });
  const gate = r.tools.tools.find((t: any) => t.name === "coverage-gate");
  assert.deepEqual([gate.group, gate.practices, gate.matched], ["project", ["coverage"], "name"]);
  assert.deepEqual(r.tools.own.coverage.map((t: any) => t.name), ["coverage-gate"]);
  assert.ok(r.tools.shared.some((t: any) => t.name === "user_prompt"), "Wit's prompt hook carries every rule");
  assert.equal((tool.run(p, { range: "7d" }, NOW) as any).range, "7d");
});

// @req PRAC-39
test("wit_practices' tools carry the rules that blocked or warned and the MCP and built-in tools that ran, read from the store", () => {
  reset();
  const root = join(tmp, "proj-rules");
  mkdirSync(root, { recursive: true });
  const p = project(root);
  const run = (o: object) => ({ kind: "hook", name: "x", detail: null, session: "s1", branch: "main", cwd: null, startedAt: NOW - 60_000, durationMs: null, outcome: "ok", toolUseId: null, trigger: null, output: null, ...o });
  apply(p.db, {
    runs: [
      run({ id: "b1", name: "guard", detail: "PreToolUse:Bash", outcome: "block", rule: "branch-guard", toolUseId: "tb" }),
      run({ id: "t1", kind: "tool", name: "mcp__github__get_issue", durationMs: 300 }),
      run({ id: "t2", kind: "tool", name: "Read", durationMs: 20 }),
    ] as never,
    results: [], prompts: [], usage: [], lastText: null, at: null,
  });
  const r = TOOLS.find((t) => t.name === "wit_practices")!.run(p, {}, NOW) as any;
  assert.deepEqual(r.tools.rules.map((x: any) => [x.name, x.blocks, x.warns]), [["branch-guard", 1, 0]]);
  assert.deepEqual(r.tools.mcp.map((x: any) => [x.label, x.kind, x.runs]).sort(), [["Read", "built-in", 1], ["github", "MCP", 1]]);
  assert.deepEqual([r.tools.counts.kind.rule, r.tools.counts.kind.tool], [undefined, undefined], "counted from their own rows, not twice");
});
