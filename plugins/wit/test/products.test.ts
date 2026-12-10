// The Product port (PROD): every AI coding product is an adapter that reads its own data into the
// one store, every row tagged with the product it came from. Claude Code is the first adapter.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ingest } from "../src/collect/ingest.ts";
import { apply } from "../src/collect/write.ts";
import { PRODUCTS } from "../src/collect/products/registry.ts";
import { PRODUCT_LABEL, type Product } from "../src/collect/products/port.ts";
import { slug } from "../src/core/paths.ts";
import { openStore } from "../src/core/store.ts";
import { tmp } from "./sdlc-helpers.ts";

const NOW = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
const jsonl = (rows: unknown[]) => `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`;

/** A fake product that records what it was asked for and reads one line. */
function fake(seen: { root: string; home: string }[], needsHome = true): Product {
  return { family: "codex", needsHome, ingest: (_db, ctx) => (seen.push({ root: ctx.root, home: ctx.home }), 1) };
}

// @req PROD-1
test("Claude Code is the first product in the registry, and every product has a name", () => {
  assert.equal(PRODUCTS[0]!.family, "claude-code");
  for (const p of PRODUCTS) assert.ok(PRODUCT_LABEL[p.family]);
  assert.equal(new Set(PRODUCTS.map((p) => p.family)).size, PRODUCTS.length, "one adapter per product");
});

// @req PROD-1
test("ingest reads every product in the registry, each told the project and the user's home", () => {
  const root = tmp();
  const projects = tmp();
  const home = tmp();
  const db = openStore(":memory:");
  const seen: { root: string; home: string }[] = [];
  const products = [PRODUCTS[0]!, fake(seen)];
  assert.equal(ingest(db, { root, projectsDir: projects, logDirs: [], products }), 0, "a test's own projects folder reads only products that need no home");
  assert.equal(seen.length, 0);
  // Which products need the home is each adapter's own capability, not a check on its name.
  assert.deepEqual(PRODUCTS.filter((p) => !p.needsHome).map((p) => p.family), ["claude-code", "aider"]);
  const homeless: { root: string; home: string }[] = [];
  assert.equal(ingest(db, { root, projectsDir: projects, logDirs: [], products: [fake(homeless, false)] }), 1);
  assert.deepEqual(homeless, [{ root, home: "" }]);
  assert.doesNotMatch(readFileSync(join(import.meta.dirname, "..", "src", "collect", "ingest.ts"), "utf8"), /family ===/, "the generic loop names no product");
  assert.equal(ingest(db, { root, projectsDir: projects, logDirs: [], products, home }), 1);
  assert.deepEqual(seen, [{ root, home }]);
  assert.equal(ingest(db, { root, logDirs: [], products: [fake(seen)] }), 1, "without a projects folder, the real home");
  assert.notEqual(seen.at(-1)!.home, "");
});

// @req PROD-2
test("usage, tool runs and prompts carry the product that wrote them; Claude Code's by default", () => {
  const root = tmp();
  const projects = tmp();
  const dir = join(projects, slug(root));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "s1.jsonl"), jsonl([
    { sessionId: "s1", timestamp: iso(NOW - 3000), type: "user", message: { content: "fix the bug" } },
    { sessionId: "s1", timestamp: iso(NOW - 2000), type: "assistant", message: { id: "m1", model: "claude-opus-5-5", content: [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: "a.ts" } }], usage: { input_tokens: 10, output_tokens: 5 } } },
  ]));
  const db = openStore(":memory:");
  ingest(db, { root, projectsDir: projects, logDirs: [] });
  apply(db, { runs: [{ id: "c1", kind: "tool", name: "shell", detail: null, session: "x1", branch: null, cwd: null, startedAt: NOW, durationMs: null, outcome: "running", toolUseId: "c1", trigger: null, output: null }], results: [], prompts: [{ session: "x1", at: NOW, text: "add a test" }], usage: [{ session: "x1", messageId: "r1", model: "gpt-5", branch: null, tokensIn: 1, tokensOut: 1, tokensCached: 0, work: 0, orchestration: 0, text: 0 }], lastText: null, at: NOW }, undefined, "rollout.jsonl", "codex");
  const by = (table: string) => db.prepare(`select product, count(*) as n from ${table} group by product order by product`).all().map((r) => `${r.product}:${r.n}`);
  assert.deepEqual(by("usage"), ["claude-code:1", "codex:1"]);
  assert.deepEqual(by("prompts"), ["claude-code:1", "codex:1"]);
  assert.deepEqual(by("runs"), ["claude-code:1", "codex:1"]);
});
