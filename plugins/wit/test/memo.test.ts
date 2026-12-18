// A value worked out from the store, kept while the store is unchanged and for a short window (PERF-5):
// answers asked together (a range change asks Overview and health at once) work it out once.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openStore } from "../src/core/store.ts";
import { storeMemo } from "../src/core/memo.ts";

const counting = () => {
  let n = 0;
  return { f: () => ++n, get n() { return n; } };
};

// @req PERF-5
test("a kept value is reused for the same store and key while the store is unchanged and the window is open", () => {
  const db = openStore(":memory:");
  const kept = storeMemo<number>(10_000);
  const c = counting();
  assert.equal(kept(db, "a", 1_000, c.f), 1);
  assert.equal(kept(db, "a", 1_000 + 9_999, c.f), 1, "reused inside the window");
  assert.equal(c.n, 1);
  assert.equal(kept(db, "b", 1_000, c.f), 2, "another key is its own value");
  assert.equal(kept(db, "a", 1_000 + 10_000, c.f), 3, "worked out again once the window has passed");
  assert.equal(kept(db, "a", 500, c.f), 4, "and when the clock is earlier than when it was kept");
  assert.equal(kept(openStore(":memory:"), "a", 500, c.f), 5, "another store is its own value");
  assert.equal(kept.computed, 5, "it counts how often it worked a value out");
});

// @req PERF-5
test("a write to the store, by this connection or another, means the value is worked out again", () => {
  const db = openStore(":memory:");
  const kept = storeMemo<number>(10_000);
  const c = counting();
  kept(db, "a", 0, c.f);
  db.prepare("insert into commits (sha, at, authored_at, subject, landed) values ('x', 1, 1, 's', 1)").run();
  assert.equal(kept(db, "a", 1, c.f), 2, "this connection's write");
  assert.equal(kept(db, "a", 2, c.f), 2);
  // Another connection to the same file.
  const file = join(mkdtempSync(join(tmpdir(), "wit-memo-")), "store.db");
  const one = openStore(file);
  const two = openStore(file);
  kept(one, "f", 0, c.f);
  two.prepare("insert into commits (sha, at, authored_at, subject, landed) values ('y', 1, 1, 's', 1)").run();
  assert.equal(kept(one, "f", 1, c.f), 4, "another connection's write");
  one.close();
  two.close();
});

// @req PERF-5
test("a value whose working-out writes to the store is still reused: only later writes count", () => {
  const db = openStore(":memory:");
  const kept = storeMemo<number>(10_000);
  let n = 0;
  const writes = () => {
    db.prepare("insert into commits (sha, at, authored_at, subject, landed) values (?, 1, 1, 's', 1)").run(`w${++n}`);
    return n;
  };
  assert.equal(kept(db, "a", 0, writes), 1);
  assert.equal(kept(db, "a", 1, writes), 1);
});
