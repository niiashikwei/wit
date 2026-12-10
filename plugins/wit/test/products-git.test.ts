// Commits any AI product co-wrote, recognised by vendor (PROD-11).
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS } from "../src/core/config.ts";
import { aiProducts, ingestGit, isAI } from "../src/collect/git.ts";
import { openStore } from "../src/core/store.ts";
import { Repo } from "./sdlc-helpers.ts";

const T0 = Date.UTC(2026, 9, 1, 12);

// @req PROD-11
test("each AI product is recognised from its Co-Authored-By trailer, footer or author mark", () => {
  const co = (who: string) => `Fix it\n\nCo-Authored-By: ${who}`;
  assert.deepEqual(aiProducts(co("Claude Opus <noreply@anthropic.com>"), "Dev"), ["claude-code"]);
  assert.deepEqual(aiProducts("🤖 Generated with [Claude Code](https://claude.com/claude-code)", "Dev"), ["claude-code"]);
  assert.deepEqual(aiProducts(co("Copilot <175728472+Copilot@users.noreply.github.com>"), "Dev"), ["copilot"]);
  assert.deepEqual(aiProducts(co("Cursor Agent <cursoragent@cursor.com>"), "Dev"), ["cursor"]);
  assert.deepEqual(aiProducts(co("Codex <codex@openai.com>"), "Dev"), ["codex"]);
  assert.deepEqual(aiProducts(co("Gemini <gemini-cli@google.com>"), "Dev"), ["gemini-cli"]);
  assert.deepEqual(aiProducts(co("Windsurf <cascade@codeium.com>"), "Dev"), ["windsurf"]);
  assert.deepEqual(aiProducts("Add a parser", "Dev (aider)"), ["aider"]);
  assert.deepEqual(aiProducts(`${co("Claude <noreply@anthropic.com>")}\nCo-authored-by: Copilot <x@github.com>`, "Dev").sort(), ["claude-code", "copilot"]);
  assert.deepEqual(aiProducts(co("Pat <pat@example.com>"), "Dev"), []);
  assert.deepEqual(aiProducts("mentions claude and copilot in prose", "Dev"), [], "only trailers count");
  assert.ok(isAI(co("Codex <codex@openai.com>")), "any product's commit is AI-written");
});

// @req PROD-11
test("commits record which products co-wrote them and whether they touch tests", () => {
  const r = new Repo();
  r.commit("Add a\n\nCo-Authored-By: Copilot <x@github.com>", { "src/a.ts": "a", "test/a.test.ts": "t" }, T0);
  r.commit("Add b", { "src/b.ts": "b" }, T0 + 1000);
  const db = openStore(":memory:");
  assert.equal(ingestGit(db, r.root, { ...DEFAULTS }), 2);
  const rows = db.prepare("select subject, ai, products, tests from commits order by at").all().map((x) => ({ ...x }));
  assert.deepEqual(rows, [
    { subject: "Add a", ai: 1, products: "copilot", tests: 1 },
    { subject: "Add b", ai: 0, products: "", tests: 0 },
  ]);
});
