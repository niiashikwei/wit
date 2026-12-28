// Since start is kept across a store rebuild (BUD-15): Wit's reads by closed day and when the project
// began live in KEPT tables, backfilled by openStore before its drop loop and from a pre-2.16 store, and
// the kept days plus the reads since equal a full count.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { dayOf, firstSeen, witReads } from "../src/analyze/witReads.ts";
import { keepDays } from "../src/analyze/keptDays.ts";
import { cleanupDays, keepBeforeDrop } from "../src/surfaces/budget.ts";
import { KEPT, openStore, TABLES, VERSION } from "../src/core/store.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 10, 12);

/** A conversation with one Wit result `daysAgo` and a turn reading it every day after, to `NOW`. */
function history(db: DatabaseSync, daysAgo: number, session = "s") {
  const t0 = NOW - daysAgo * DAY;
  const put = db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached) values (?, ?, ?, 'claude-sonnet-4-5', 100, 0, ?)");
  put.run(session, "m0", t0, 900);
  db.prepare("insert into runs (id, kind, name, session, started_at, outcome, chars) values (?, 'tool', 'mcp__plugin_wit_wit__wit_overview', ?, ?, 'ok', 400)").run(`${session}-t`, session, t0);
  for (let d = 0; d < daysAgo; d++) put.run(session, `m${d + 1}`, t0 + d * DAY + 3_600_000, 1100);
}
const sum = (xs: { tokens?: number; usd: number | null }[]) => ({ tokens: xs.reduce((n, x) => n + (x.tokens ?? 0), 0), usd: Math.round(xs.reduce((n, x) => n + (x.usd ?? 0), 0) * 1e9) / 1e9 });

// @req BUD-15
test("project_days and project_start are KEPT: a VERSION raise drops the runs and keeps the closed days and the first session", () => {
  assert.ok(KEPT.includes("project_days") && KEPT.includes("project_start"));
  assert.ok(!TABLES.includes("project_days") && !TABLES.includes("project_start"));
  const path = join(mkdtempSync(join(tmpdir(), "wit-kept-")), "acme.db");
  const db = openStore(path, "acme", keepBeforeDrop);
  history(db, 10);
  const first = firstSeen(db)!;
  const before = keepDays(db, "acme", NOW, 30);
  assert.equal(before.start, first);
  db.exec(`pragma user_version = ${VERSION - 1}`);
  db.close();
  const again = openStore(path, "acme", keepBeforeDrop);
  assert.equal((again.prepare("select count(*) as n from runs").get() as { n: number }).n, 0, "the runs are read again from the transcripts");
  const kept = keepDays(again, "acme", NOW, 30);
  assert.equal(kept.start, first, "first_seen survives");
  assert.deepEqual(sum(kept.closed), sum(before.closed), "the closed days survive");
  assert.ok(kept.closed.length > 0);
  again.close();
});

// @req BUD-15
test("openStore backfills a pre-2.16 store's reads into project_days before anything is dropped, named by its file", () => {
  const path = join(mkdtempSync(join(tmpdir(), "wit-kept-")), "-Users-me-acme.db");
  const db = openStore(path);
  // A store from before 2.16: the same tables, without the KEPT days.
  history(db, 5);
  db.exec("drop table project_days; drop table project_start");
  db.close();
  const now = Date.now();
  const again = openStore(path, undefined, keepBeforeDrop);
  const rows = again.prepare("select project, sum(count) as n, count(*) as days from project_days group by project").all() as { project: string; n: number; days: number }[];
  assert.deepEqual(rows.map((r) => [r.project, r.n]), [["-Users-me-acme", 1]], "its one Wit result, kept under the project the file is named for");
  const start = again.prepare("select first_seen, closed_to from project_start").get() as { first_seen: number; closed_to: number };
  assert.deepEqual({ ...start }, { first_seen: NOW - 5 * DAY, closed_to: dayOf(now) });
  again.close();
  // A store too old to read (no usage table) is rebuilt all the same, keeping nothing.
  const old = join(mkdtempSync(join(tmpdir(), "wit-kept-")), "old.db");
  const o = openStore(old);
  o.exec("drop table usage; drop table project_days; drop table project_start");
  o.exec("pragma user_version = 3");
  o.close();
  const rebuilt = openStore(old, "old", keepBeforeDrop);
  assert.equal((rebuilt.prepare("select count(*) as n from project_days").get() as { n: number }).n, 0);
  assert.equal((rebuilt.prepare("pragma user_version").get() as { user_version: number }).user_version, VERSION);
  rebuilt.close();
});

// @req BUD-15
test("since start from the kept days plus the reads since the last of them equals counting the whole history, and each day is summed once", () => {
  const db = openStore(":memory:");
  history(db, 40);
  history(db, 3, "t");
  const full = witReads(db, 0, NOW);
  const kept = keepDays(db, "p", NOW, 30);
  assert.equal(kept.tailFrom, dayOf(NOW));
  assert.ok(kept.closed.every((c) => c.at < kept.tailFrom));
  const tail = witReads(db, kept.tailFrom, NOW);
  assert.deepEqual(sum([...kept.closed, ...tail]), sum(full));
  assert.equal(kept.closed.reduce((n, c) => n + c.count, 0) + tail.reduce((n, c) => n + c.count, 0), 2);
  // Later, the same days aren't read again: a change to the store before the last closed day is not counted twice.
  db.prepare("update usage set model = 'mystery-model' where at < ?").run(NOW - 10 * DAY);
  const later = keepDays(db, "p", NOW + DAY, 30);
  assert.equal(later.tailFrom, dayOf(NOW + DAY));
  assert.deepEqual(sum(later.closed.filter((c) => c.at < dayOf(NOW))), sum(kept.closed), "closed days are kept as they were");
  // An earlier moment than the last close reads only the days before it.
  assert.equal(keepDays(db, "p", NOW - 5 * DAY, 30).tailFrom, dayOf(NOW - 5 * DAY));
  // Results that share a turn are kept as estimated (≈), apart from the counted ones on the same day.
  const shared = openStore(":memory:");
  const t0 = NOW - 3 * DAY;
  const turn = shared.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached) values ('s', ?, ?, 'claude-sonnet-4-5', 100, 0, ?)");
  turn.run("m0", t0, 900);
  for (const [id, chars] of [["a", 300], ["b", 100]] as const) shared.prepare("insert into runs (id, kind, name, session, started_at, outcome, chars) values (?, 'tool', 'mcp__plugin_wit_wit__wit_overview', 's', ?, 'ok', ?)").run(id, t0, chars);
  turn.run("m1", t0 + HOUR, 1300);
  assert.deepEqual(keepDays(shared, "sh", NOW, 30).closed.map((c) => [c.est, c.count, c.tokens]), [[true, 2, 400]], "a turn's 400 tokens of growth, split 300:100");
  // An unpriced day keeps its count apart, never $0.
  const u = openStore(":memory:");
  history(u, 2);
  u.prepare("update usage set model = 'mystery-model'").run();
  const k = keepDays(u, "u", NOW, 30);
  assert.deepEqual(k.closed.map((c) => [c.usd, c.unpriced]), [[null, 1], [null, 0]]);
});

// @req BUD-15
test("a project first seen near Claude Code's cleanup age is only known from its oldest transcript kept (partial); a store with nothing has no start", () => {
  const empty = keepDays(openStore(":memory:"), "e", NOW, 30);
  assert.deepEqual(empty, { start: null, partial: false, closed: [], tailFrom: NOW });
  const young = openStore(":memory:");
  history(young, 20);
  assert.equal(keepDays(young, "y", NOW, 30).partial, false, "20 days old, younger than the 30 Claude Code keeps");
  const old = openStore(":memory:");
  history(old, 28);
  assert.equal(keepDays(old, "o", NOW, 30).partial, true, "28 days: older transcripts may already be gone");
  assert.equal(keepDays(old, "o", NOW + 60 * DAY, 30).partial, true, "kept as first decided");
  // An older transcript read later moves the start back.
  history(old, 29, "late");
  assert.equal(keepDays(old, "o", NOW, 30).start, NOW - 29 * DAY);
  // Claude Code's cleanup age, from its settings (30 when unset or broken).
  const home = mkdtempSync(join(tmpdir(), "wit-claude-"));
  const saved = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = home;
  try {
    assert.equal(cleanupDays(), 30);
    writeFileSync(join(home, "settings.json"), JSON.stringify({ cleanupPeriodDays: 90 }));
    assert.equal(cleanupDays(), 90);
    writeFileSync(join(home, "settings.json"), JSON.stringify({ cleanupPeriodDays: "never" }));
    assert.equal(cleanupDays(), 30);
    rmSync(join(home, "settings.json"));
    mkdirSync(join(home, "settings.json"));
    assert.equal(cleanupDays(), 30);
  } finally {
    if (saved === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = saved;
  }
});

// @req BUD-15
test("the store imports nothing from analysis: what it keeps before a drop is a step its caller passes in, run before the drop with the store's project", () => {
  const src = readFileSync(join(import.meta.dirname, "..", "src", "core", "store.ts"), "utf8");
  assert.doesNotMatch(src, /from "\.\.\/analyze\//, "core/store.ts depends on no analysis module");
  const path = join(mkdtempSync(join(tmpdir(), "wit-kept-")), "-p-acme.db");
  const calls: [string, number][] = [];
  const spy = (db: DatabaseSync, project: string) => void calls.push([project, (db.prepare("select count(*) as n from runs").get() as { n: number }).n]);
  const db = openStore(path, undefined, spy);
  assert.deepEqual(calls, [], "a new store has nothing to keep");
  history(db, 3);
  db.exec(`pragma user_version = ${VERSION - 1}`);
  db.close();
  openStore(path, undefined, spy).close();
  assert.deepEqual(calls, [["-p-acme", 1]], "called once, before the runs are dropped, with the project named by the file");
  openStore(path, undefined, spy).close();
  assert.equal(calls.length, 1, "a current store isn't kept again");
  // Without a step, a stale store is rebuilt all the same and keeps nothing.
  const bare = openStore(path);
  bare.exec(`pragma user_version = ${VERSION - 1}`);
  bare.close();
  const rebuilt = openStore(path);
  assert.equal((rebuilt.prepare("pragma user_version").get() as { user_version: number }).user_version, VERSION);
  rebuilt.close();
  // The shell's step keeps the days with Claude Code's own cleanup age.
  assert.equal(typeof keepBeforeDrop, "function");
});
