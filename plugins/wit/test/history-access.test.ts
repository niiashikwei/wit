// history.db as the server, MCP and ingest reach it besides openHistory (DATA-15): the requests they
// add for the filler, reading a built file without writing to it, and hearing another process's writes.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { addRequest, addRequestOnce, readHistory, watchHistory } from "../src/core/historyAccess.ts";
import { HISTORY_VERSION, openHistory } from "../src/core/history.ts";
import { tempDir } from "./hooks-helpers.ts";

let roots = 0;
const fresh = () => {
  const root = `/work/access-${roots++}`;
  return { root, path: join(tempDir("wit-access-"), "h.history.db") };
};

// @req DATA-15
test("a request is added with its kind, payload and time, its id never reused, and only of a kind the filler knows", () => {
  const { root, path } = fresh();
  const h = openHistory(root, { path })!;
  addRequest(h.db, "head moved", '{"sha":"a"}', 5);
  addRequest(h.db, "intent", null, 6);
  h.db.exec("delete from history_requests where id = 2");
  addRequest(h.db, "priority", '{"source":"page"}', 7);
  assert.deepEqual(
    h.db.prepare("select id, kind, payload, at from history_requests order by id").all().map((r) => ({ ...r })),
    [
      { id: 1, kind: "head moved", payload: '{"sha":"a"}', at: 5 },
      { id: 3, kind: "priority", payload: '{"source":"page"}', at: 7 },
    ],
  );
  assert.throws(() => addRequest(h.db, "tags" as never, null, 8), /CHECK constraint/);
  h.db.close();
});

// @req DATA-15 ARCH-32
test("a request added once is left out while one of the same kind and payload is still there, and added again once it is gone", () => {
  const { root, path } = fresh();
  const h = openHistory(root, { path })!;
  const rows = () => h.db.prepare("select kind, payload, at from history_requests order by id").all().map((r) => ({ ...r }));
  addRequestOnce(h.db, "priority", '{"fid":"a"}', 5);
  addRequestOnce(h.db, "priority", '{"fid":"a"}', 6);
  addRequestOnce(h.db, "intent", '{"fid":"a"}', 7);
  addRequestOnce(h.db, "priority", '{"fid":"b"}', 8);
  assert.deepEqual(rows(), [
    { kind: "priority", payload: '{"fid":"a"}', at: 5 },
    { kind: "intent", payload: '{"fid":"a"}', at: 7 },
    { kind: "priority", payload: '{"fid":"b"}', at: 8 },
  ]);
  h.db.exec("delete from history_requests");
  addRequestOnce(h.db, "priority", '{"fid":"a"}', 9);
  assert.deepEqual(rows(), [{ kind: "priority", payload: '{"fid":"a"}', at: 9 }]);
  h.db.close();
});

// @req DATA-15
test("readHistory reads a history.db a filler built at this version, read-only, and closes it; anything else reads as nothing", () => {
  const { root, path } = fresh();
  const count = (db: DatabaseSync) => (db.prepare("select count(*) as n from commits_pos").get() as { n: number }).n;
  assert.equal(readHistory(root, count, { path }), null, "no file");
  assert.equal(existsSync(path), false, "and none made");
  writeFileSync(path, "not a database, just some text that is long enough to have a header's worth of bytes in it.");
  assert.equal(readHistory(root, count, { path }), null, "one SQLite can't read");
  rmSync(path);
  mkdirSync(path);
  assert.equal(readHistory(root, count, { path }), null, "one SQLite can't open");
  rmSync(path, { recursive: true });
  openHistory(root, { path })!.db.close();
  assert.equal(readHistory(root, count, { path }), null, "one no filler has built");
  const built = openHistory(root, { path, filler: true }).db;
  built.prepare("insert into commits_pos (pos, sha, at) values (1, 'a', 1)").run();
  let seen: DatabaseSync | undefined;
  assert.equal(readHistory(root, (db) => ((seen = db), count(db)), { path }), 1, "built at this version");
  assert.equal(seen!.isOpen, false, "closed once read");
  assert.throws(() => readHistory(root, (db) => db.exec("delete from commits_pos"), { path }), /readonly/, "a read that writes is refused");
  built.exec(`pragma user_version = ${HISTORY_VERSION + 1}`);
  assert.equal(readHistory(root, count, { path }), null, "built by another version");
  built.close();
  // Under :memory:, the process's own connection, left open.
  const mine = `/work/access-memory-${roots++}`;
  openHistory(mine, { path: null, filler: true }).db.prepare("insert into commits_pos (pos, sha, at) values (1, 'a', 1)").run();
  assert.equal(readHistory(mine, (db) => ((seen = db), count(db)), { path: null }), 1);
  assert.equal(seen!.isOpen, true);
});

// @req DATA-15
test("watchHistory hears another connection's writes to history.db through its data_version, once per change, and nothing under :memory:", () => {
  const { root, path } = fresh();
  const w = watchHistory();
  assert.equal(w.moved(root, path), false, "no file yet");
  writeFileSync(path, "not a database, just some text that is long enough to have a header's worth of bytes in it.");
  assert.equal(w.moved(root, path), false, "one it can't read: looked at again next time");
  rmSync(path);
  const other = openHistory(root, { path, filler: true }).db;
  assert.equal(w.moved(root, path), false, "the first look sees where it starts");
  assert.equal(w.moved(root, path), false, "nothing written");
  addRequest(other, "intent", null, 1);
  assert.equal(w.moved(root, path), true, "another connection wrote");
  assert.equal(w.moved(root, path), false, "heard once");
  w.forget(root);
  addRequest(other, "intent", null, 2);
  assert.equal(w.moved(root, path), false, "forgotten: the next look starts again");
  addRequest(other, "intent", null, 3);
  assert.equal(w.moved(root, path), true);
  other.close();
  w.forget("/work/never-watched");
  w.close();
  w.close();
  assert.equal(w.moved(`/work/access-memory-${roots++}`, null), false, "under :memory: nothing else writes it");
});
