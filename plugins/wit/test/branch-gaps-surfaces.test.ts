// Branches in the CLI, its extra commands, the MCP server and the Coach view that no other test takes.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { setState } from "../src/analyze/coach.ts";
import { readBudget, setBudget } from "../src/core/budget.ts";
import { savePrompt } from "../src/analyze/coach.ts";
import { readTrials } from "../src/improve/discover/trials.ts";
import type { ProcessRunner } from "../src/improve/bench/sandbox.ts";
import { project } from "../src/surfaces/api.ts";
import { main } from "../src/surfaces/cli.ts";
import { setBenchRunner, setScanWiring } from "../src/surfaces/discover.ts";
import { handle } from "../src/surfaces/mcp.ts";
import { promptCostLine } from "../web/src/views.js";
import { fakeNet } from "./scan-helpers.ts";

const DAY = 86_400_000;
const ENV = ["WIT_HOME", "WIT_DB", "CLAUDE_CONFIG_DIR", "CLAUDE_PROJECT_DIR", "WIT_PROJECT"] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-branch-gaps-")));
before(() => {
  process.env.WIT_HOME = join(tmp, "data");
  process.env.WIT_DB = ":memory:";
  process.env.CLAUDE_CONFIG_DIR = join(tmp, "claude");
  delete process.env.CLAUDE_PROJECT_DIR;
  delete process.env.WIT_PROJECT;
});
after(() => {
  setScanWiring();
  setBenchRunner();
  setBudget(null);
  for (const k of ENV) if (saved[k] === undefined) delete process.env[k];
  else process.env[k] = saved[k];
  rmSync(tmp, { recursive: true, force: true });
});

function cli(root: string) {
  const out: string[] = [], err: string[] = [], codes: number[] = [];
  const io = { log: (l: string) => void out.push(l), error: (l: string) => void err.push(l), exit: (c: number) => void codes.push(c), status: () => {} };
  return { out, err, codes, run: (...a: string[]) => main([...a, "--project", root], io) };
}

// @req ACT-12
test("wit actions prints an applied action as [status] and its before/after result", async () => {
  const root = join(tmp, "actions");
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { verify: "x" } }));
  writeFileSync(join(root, "CLAUDE.md"), "# Proj\n");
  const p = project(root, { db: ":memory:" });
  p.readAt = Date.now() + 1e12;
  p.sdlcAt = Date.now() + 1e12;
  const now = Date.now();
  for (let i = 0; i < 12; i++) savePrompt(p.db, "s", now - 2 * DAY + i * 600_000, `fix the date bug number ${i} somewhere`);
  setState(p.db, "actions", JSON.stringify({ items: { "success-check": { status: "applied", at: now - 5 * DAY } }, weights: {} }));
  const c = cli(root);
  await c.run("actions");
  const text = c.out.join("\n");
  // Every prompt came after it was applied: nothing before to compare, so Measured, with no verdict.
  assert.match(text, /\[measured\] .*success/i);
  assert.match(text, /\n  .* since, with nothing before to compare\./);
});

// @req BUD-1
test("wit budget <dollars> with no period defaults to a month", async () => {
  const c = cli(join(tmp, "budget"));
  mkdirSync(join(tmp, "budget"), { recursive: true });
  await c.run("budget", "5");
  assert.match(c.out.join("\n"), /month/i);
  assert.deepEqual(readBudget(), { amount: 5, period: "month" });
  await c.run("budget", "off");
  setBudget(null);
});

/** A fake machine for the benchmark round. */
const fakeProc: ProcessRunner = {
  run: async (cmd, args) => ({ code: 0, stdout: cmd === "git" ? (args.includes("rev-parse") ? "abc" : "") : cmd === "claude" ? JSON.stringify({ total_cost_usd: 0.01 }) : "", stderr: "", ms: 5, timedOut: false }),
};

// @req TRIAL-1
test("wit trial end <id> revert ends the trial", async () => {
  setScanWiring({ fetch: fakeNet({}).fetch });
  const root = join(tmp, "trial");
  mkdirSync(root, { recursive: true });
  const c = cli(root);
  await c.run("trial", "start", "product:codex");
  const id = readTrials().at(-1)!.id;
  await c.run("trial", "end", String(id), "revert");
  assert.equal(c.out.pop(), `Trial #${id} ended: revert.`);
  setScanWiring();
});

// @req BENCH-5
test("wit bench run --yes prints a round's note when the budget stops it part-way", async () => {
  setBenchRunner(fakeProc);
  const root = join(tmp, "bench");
  mkdirSync(join(root, ".claude", "wit"), { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: root });
  writeFileSync(join(root, ".claude", "wit", "bench.json"), JSON.stringify({ runs: 1, maxCostPerRun: 0.01, tasks: [{ id: "t", prompt: "p", check: "true" }], arms: [{ id: "a", product: "claude-code" }, { id: "b", product: "claude-code", model: "m" }] }));
  setBudget({ amount: 0.015, period: "month" });
  const c = cli(root);
  await c.run("bench", "run", "--yes");
  assert.match(c.out.at(-2)!, /^Round 1: stopped\. Stopped before run 2 of 2: /);
  setBudget(null);
  await c.run("bench", "run", "--yes");
  assert.match(c.out.at(-2)!, /^Round 2: done$/);
  setBenchRunner();
});

// @req UI-5
test("initialize without a protocolVersion answers the server's own; a tool call without params names no tool", () => {
  const init = handle({ jsonrpc: "2.0", id: 1, method: "initialize" }, { call: () => null }) as any;
  assert.equal(init.result.protocolVersion, "2025-06-18");
  const bare = handle({ jsonrpc: "2.0", id: 3, method: "initialize", params: {} }, { call: () => null }) as any;
  assert.equal(bare.result.protocolVersion, "2025-06-18");
  const seen: unknown[][] = [];
  const call = handle({ jsonrpc: "2.0", id: 2, method: "tools/call" }, { call: (n, i) => (seen.push([n, i]), { ok: true }) }) as any;
  assert.deepEqual(seen, [["", {}]]);
  handle({ jsonrpc: "2.0", id: 4, method: "tools/call", params: {} }, { call: (n, i) => (seen.push([n, i]), null) });
  assert.deepEqual(seen[1], ["", {}]);
  assert.equal(call.result.content[0].text, JSON.stringify({ ok: true }));
});

// @req COACH-15
test("the prompts' cost header says 'prompts' for more than one", () => {
  const html = promptCostLine({ prompts: 3, priced: 3, median: 0.5, top10: 2 });
  assert.match(html, /3 prompts in this range · median /);
});

// @req COACH-15
test("the prompts' cost header says 'prompt' for exactly one", () => {
  assert.match(promptCostLine({ prompts: 1, priced: 1, median: 0.5, top10: 0.5 }), /1 prompt in this range · median /);
});

// @req COACH-15
test("the prompts' cost header counts the unpriced prompts it leaves out", () => {
  assert.match(promptCostLine({ prompts: 3, priced: 1, median: 0.5, top10: 0.5 }), / · 2 unpriced left out<\/p>$/);
});

// @req COACH-15
test("the unpriced cost header says 'prompts' for more than one", () => {
  assert.equal(promptCostLine({ prompts: 2, priced: 0 }), '<p class="meta">2 prompts in this range; none on a priced model, so no dollar figures.</p>');
});

// @req COACH-15
test("the unpriced cost header says 'prompt' for exactly one", () => {
  assert.match(promptCostLine({ prompts: 1, priced: 0 }), /^<p class="meta">1 prompt in this range; /);
});
