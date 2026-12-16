// The practices' exact edges: the holdout arm's pinned hash, and when arms.jsonl is written.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { armOf, practiceRules } from "../src/hooks/practices.ts";
import { tempDir } from "./hooks-helpers.ts";

function withHome<T>(fn: (dir: string) => T, metrics?: string): T {
  const saved = { WIT_HOME: process.env.WIT_HOME, WIT_METRICS: process.env.WIT_METRICS };
  const dir = tempDir("wit-practices-edges-");
  process.env.WIT_HOME = dir;
  if (metrics === undefined) delete process.env.WIT_METRICS;
  else process.env.WIT_METRICS = metrics;
  try {
    return fn(dir);
  } finally {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

function switchOn(dir: string, ...ids: string[]) {
  mkdirSync(join(dir, "practices"), { recursive: true });
  writeFileSync(join(dir, "practices", "state.json"), JSON.stringify(Object.fromEntries(ids.map((id) => [id, { on: true, since: 1 }]))));
}

// @req PRAC-4
test("the holdout arm is pinned: the same sessions land on the same side in every release", () => {
  // Arms already recorded are read back by session, so the hash must never change under them.
  const want = ["with", "with", "with", "with", "with", "with", "without", "with", "without", "with"];
  assert.deepEqual(want.map((_, i) => armOf(`sess-${i}`, "tdd")), want);
});

// @req PRAC-4
test("a recorded arm is stamped with the time in whole seconds", () => {
  withHome((dir) => {
    switchOn(dir, "tdd");
    const before = Math.floor(Date.now() / 1000);
    practiceRules("sess-2");
    const after = Math.floor(Date.now() / 1000);
    const rec = JSON.parse(readFileSync(join(dir, "practices", "arms.jsonl"), "utf8"));
    assert.deepEqual({ ...rec, ts: 0 }, { ts: 0, s: "sess-2", id: "tdd", arm: "with" });
    assert.ok(Number.isInteger(rec.ts) && rec.ts >= before && rec.ts <= after, `ts ${rec.ts}`);
  });
});

// @req PRIV-2 PRAC-5
test("with metrics off the rules still go out but no arm is recorded", () => {
  withHome((dir) => {
    switchOn(dir, "tdd");
    assert.match(practiceRules("sess-2") ?? "", /Wit practices/);
    assert.equal(existsSync(join(dir, "practices", "arms.jsonl")), false);
  }, "off");
});

