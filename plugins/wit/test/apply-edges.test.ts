// Apply and undo at their edges (ACT-10, PRAC-25/26): the expect hash's exact form, an action that
// says apply but has no change, a backup that's gone, and a file Wit made that's gone before undo.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { type Action, emptyState, lineDiff } from "../src/improve/actions.ts";
import { applyAction, applyFiles, backupDir, hash, undoAction } from "../src/surfaces/apply.ts";

const NOW = Date.UTC(2026, 11, 10, 12);
const dir = () => realpathSync(mkdtempSync(join(tmpdir(), "wit-apply-edges-")));
const action = (file: string, before: string | null, after: string, over: Partial<Action> = {}): Action => ({
  id: "agent-model-x", kind: "agent-model", what: "Run x on Haiku", why: "w", evidence: [], principle: "p", glossary: "model.avoidable",
  impact: { unit: "usd", low: 1, high: 2, text: "saves" }, confidence: 0.8, effortHours: 0.1, do: "apply",
  change: { file, scope: "project", before, after, diff: lineDiff(before, after) }, snippet: null, tip: null,
  measure: { metric: "agent.cost:x", label: "l", better: "lower" }, score: 1, status: "suggested", appliedAt: null, result: null, metrics: [], ...over,
});

// @req ACT-10
test("the expect hash is the first 16 hex of the text's sha256", () => {
  assert.equal(hash("abc"), createHash("sha256").update("abc").digest("hex").slice(0, 16));
  assert.equal(hash("abc"), "ba7816bf8f01cfea");
});

// @req ACT-10
test("apply refuses an action that says apply but carries no change, and one with a change that isn't to apply", () => {
  const root = dir();
  const ctx = { root, home: dir(), now: NOW, state: emptyState() };
  const file = join(root, "CLAUDE.md");
  assert.throws(() => applyAction({ ...action(file, null, "x\n"), change: null }, ctx), /agent-model-x has nothing to apply: practise it instead/);
  assert.throws(() => applyAction(action(file, null, "x\n", { do: "copy" }), ctx), /nothing to apply: copy its snippet instead/);
  assert.ok(!existsSync(file), "nothing written");
});

// @req ACT-10
test("undo refuses, with its reason, a record whose backup file is gone", () => {
  const root = dir();
  const ctx = { root, home: dir(), now: NOW, state: { items: { g: { status: "applied" as const, at: 1, backup: join(backupDir(root), "missing.json") } }, weights: {} } };
  assert.throws(() => undoAction("g", ctx), /Nothing to undo for g: it wasn't applied by Wit, or its backup is gone/);
});

// @req PRAC-25
test("a forced undo of a switch that created a file Wit's since lost removes nothing and still undoes", () => {
  const root = dir();
  const file = join(root, ".claude", "wit.json");
  const ctx = { root, home: dir(), now: NOW, state: emptyState() };
  const a = applyFiles("item:x", [{ file, before: null, after: "{}\n" }], ctx);
  rmSync(file);
  const u = undoAction("item:x", { ...ctx, state: a.state }, { force: true });
  assert.deepEqual([u.restored, u.state.items["item:x"]!.status, existsSync(file)], ["bytes", "suggested", false]);
});
