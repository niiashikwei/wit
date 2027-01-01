// The product lens (PROD-13), the ranking across products (INV-3) and the "What changed" tool (TIME-3).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { apply } from "../src/collect/write.ts";
import type { Kind } from "../src/collect/parse.ts";
import { recordSnapshot } from "../src/collect/snapshots.ts";
import { mostUsed } from "../src/analyze/products.ts";
import { tasksReport } from "../src/analyze/tasks.ts";
import { overview, tokens, toolsTable } from "../src/analyze/metrics.ts";
import { openStore } from "../src/core/store.ts";
import { answer, productInput, project, scopeOf } from "../src/surfaces/api.ts";

const NOW = Date.now();
const ENV = ["WIT_HOME", "WIT_DB", "CLAUDE_CONFIG_DIR"] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-lens-")));
before(() => {
  process.env.WIT_HOME = join(tmp, "data");
  process.env.WIT_DB = ":memory:";
  process.env.CLAUDE_CONFIG_DIR = join(tmp, "claude");
});
after(() => {
  for (const k of ENV) if (saved[k] === undefined) delete process.env[k];
  else process.env[k] = saved[k];
  rmSync(tmp, { recursive: true, force: true });
});

const run = (id: string, kind: Kind, name: string, session: string, at: number) => ({ id, kind, name, detail: null, session, branch: "main", cwd: null, startedAt: at, durationMs: 10, outcome: "ok" as const, toolUseId: null, trigger: null, output: null });
/** Two products' work in one store: a Claude Code session and a Codex one, each with a prompt, a reply and tool calls. */
function seeded() {
  const db = openStore(":memory:");
  const work = (product: string, session: string, model: string, tokensIn: number, tools: string[]) => {
    const at = NOW - 3_600_000;
    apply(db, {
      runs: tools.map((t, i) => run(`${session}-${i}`, t.startsWith("skill:") ? "skill" : "tool", t.replace(/^skill:/, ""), session, at + 1000 + i)),
      results: [],
      prompts: [{ session, at, text: "fix the parser" }],
      usage: [{ session, messageId: `${session}-m`, model, branch: "main", tokensIn, tokensOut: 10, tokensCached: 0, work: 1, orchestration: 0, text: 0 }],
      lastText: null,
      at: at + 500,
    }, undefined, undefined, product);
  };
  work("claude-code", "cc1", "claude-sonnet-4-5", 1000, ["Read", "Read", "mcp__github__get_pr", "mcp__github__list", "skill:ship"]);
  work("codex", "cx1", "gpt-5.2", 300, ["Read", "shell"]);
  return db;
}

// @req PROD-13
test("the product lens: a scope's product narrows tasks, tokens and the tables to that product's rows", () => {
  assert.equal(scopeOf({ product: "codex" }).product, "codex");
  assert.equal(scopeOf({ product: "Robert'); drop" }).product, undefined, "only a product id is taken");
  assert.equal(scopeOf({}).product, undefined);
  // One check reads a product named in any question: the lens and both sides of a comparison.
  for (const bad of ["Robert'); drop", "", "x", 7, null, "a".repeat(40)]) assert.equal(productInput(bad), null, String(bad));
  assert.equal(productInput("gemini-cli"), "gemini-cli");
  const tools = readFileSync(join(import.meta.dirname, "..", "src", "surfaces", "tools.ts"), "utf8");
  assert.doesNotMatch(tools, /typeof input\.(a|b|product) === "string"/, "compare reads products through productInput");
  const db = seeded();
  const all = tasksReport(db, { range: "7d" }, NOW);
  const codex = tasksReport(db, { range: "7d", product: "codex" }, NOW);
  assert.equal(all.totals.tasks, 2);
  assert.equal(codex.totals.tasks, 1);
  assert.deepEqual(codex.byModel.map((m) => m.model), ["gpt-5.2"]);
  assert.deepEqual(codex.byBranch.map((b) => [b.branch, b.replies, b.sessions]), [["main", 1, 1]]);
  const def = { hooks: [], skills: [], agents: [] } as never;
  const fresh = (product?: string) => { const t = tokens(db, { range: "7d", product }, NOW, def).totals; return t.work.new + t.orchestration.new + t.replies.new; };
  assert.equal(fresh("claude-code"), fresh() - 310);
  const names = (s: { product?: string | null }) => (toolsTable(db, { range: "7d", ...s }, NOW) as { name: string }[]).map((r) => r.name).sort();
  assert.deepEqual(names({ product: "codex" }), ["Read", "shell"]);
  assert.ok(names({}).includes("shell") && names({}).includes("Read"));
});

// @req PROD-13 UI-23
test("Setup's sessions count a product's sessions with no hook or tool runs, as Aider's are: from its prompts and replies too", () => {
  const db = seeded();
  const at = NOW - 3_600_000;
  apply(db, { runs: [], results: [], prompts: [{ session: "ai1", at: at - 60_000, text: "rename it" }], usage: [], lastText: null, at: at + 500 }, undefined, undefined, "aider");
  apply(db, { runs: [], results: [], prompts: [], usage: [{ session: "cx2", messageId: "cx2-m", model: "gpt-5.2", branch: "dev", tokensIn: 5, tokensOut: 1, tokensCached: 0, work: 1, orchestration: 0, text: 0 }], lastText: null, at: at + 500 }, undefined, undefined, "codex");
  const sessions = (s: Record<string, string>) => overview(db, { range: "7d", ...s }, NOW).kpis.sessions;
  assert.equal(sessions({ product: "aider" }), 1, "Aider's session, known only from its prompt");
  assert.equal(sessions({ product: "codex" }), 2, "a session known only from its replies counts too");
  assert.equal(sessions({}), 4);
  // A prompt has no branch: under a branch only runs and replies can say which.
  assert.equal(sessions({ branch: "dev" }), 1);
  assert.equal(sessions({ session: "ai1" }), 1);
  assert.equal(sessions({ range: "1h", product: "aider" }), 0, "outside the range");
});

// @req INV-3
test("one ranking of everything used across products and kinds, MCP tools counted under their server", () => {
  const db = seeded();
  const r = mostUsed(db, NOW - 86_400_000, NOW);
  assert.deepEqual(r.map((u) => [u.kind, u.name, u.uses, u.products]), [
    ["tool", "Read", 3, ["claude-code", "codex"]],
    ["mcp", "github", 2, ["claude-code"]],
    ["skill", "ship", 1, ["claude-code"]],
    ["tool", "shell", 1, ["codex"]],
  ]);
  assert.ok(r.every((u) => u.lastAt > 0));
  assert.equal(mostUsed(db, NOW - 86_400_000, NOW, 1).length, 1);
  assert.deepEqual(mostUsed(db, 0, 1), []);
  // Ties: same uses and last use sort by name; products used equally sort by id.
  const tie = openStore(":memory:");
  const at = NOW - 60_000;
  for (const [product, session, tool] of [["codex", "t1", "Zed"], ["claude-code", "t2", "Zed"], ["codex", "t3", "Alpha"]] as const) {
    apply(tie, { runs: [run(`${session}-0`, "tool", tool, session, at)], results: [], prompts: [], usage: [], lastText: null, at }, undefined, undefined, product);
  }
  apply(tie, { runs: [run("t4-0", "tool", "Alpha", "t4", at)], results: [], prompts: [], usage: [], lastText: null, at }, undefined, undefined, "codex");
  assert.deepEqual(mostUsed(tie, 0, NOW).map((u) => [u.name, u.products]), [["Alpha", ["codex"]], ["Zed", ["claude-code", "codex"]]]);
});

// @req TIME-3
test("wit_what_changed lists the toolset's changes newest first, optionally only the last N days", async () => {
  // A folder that exists: a tool answers only for one (PRIV-6).
  mkdirSync(join(tmp, "proj"), { recursive: true });
  const p = project(join(tmp, "proj"), { db: ":memory:", projectsDir: join(tmp, "none") });
  recordSnapshot(p.db, NOW - 40 * 86_400_000, [{ id: "skill:a", label: "a", scope: "project", version: null }]);
  recordSnapshot(p.db, NOW - 20 * 86_400_000, [{ id: "skill:a", label: "a", scope: "project", version: null }, { id: "skill:b", label: "b", scope: "project", version: null }]);
  recordSnapshot(p.db, NOW - 2 * 86_400_000, [{ id: "skill:b", label: "b", scope: "project", version: null }]);
  const all = (await answer("wit_what_changed", { project: p.root })) as { events: { kind: string; id: string }[]; total: number };
  assert.deepEqual(all.events.filter((e) => e.id.startsWith("skill:")).map((e) => `${e.kind} ${e.id}`), ["removed skill:b", "removed skill:a", "added skill:b"], "the store's own snapshot of the empty project comes last");
  const recent = (await answer("wit_what_changed", { project: p.root, days: 7 })) as { events: { kind: string; id: string }[] };
  assert.deepEqual(recent.events.filter((e) => e.id.startsWith("skill:")).map((e) => e.id), ["skill:b", "skill:a"]);
  const products = (await answer("wit_products", { project: p.root })) as { ranking: unknown[] };
  assert.ok(Array.isArray(products.ranking));
});
