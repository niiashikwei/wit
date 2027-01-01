// A store changed under an open project: upgraded by a newer Wit (DATA-18), or set aside and made anew by another process (DATA-19).
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { setState } from "../src/analyze/coach.ts";
import { ingest } from "../src/collect/ingest.ts";
import { setAside } from "../src/core/damaged.ts";
import { slug } from "../src/core/paths.ts";
import { openStore, VERSION } from "../src/core/store.ts";
import { answer, project, refresh, refreshSdlc, TOOLS } from "../src/surfaces/api.ts";

const made = realpathSync(mkdtempSync(join(tmpdir(), "wit-changed-")));
const saved = Object.fromEntries(["WIT_HOME", "CLAUDE_CONFIG_DIR"].map((k) => [k, process.env[k]]));
before(() => {
  process.env.WIT_HOME = join(made, "data");
  process.env.CLAUDE_CONFIG_DIR = join(made, "claude");
  // A change of the test's own, and whether it ran.
  TOOLS.push({ name: "wit_test_change", description: "", inputSchema: {}, write: true, run: (p) => (setState(p.db, "mine", "1"), "changed") });
});
after(() => {
  TOOLS.pop();
  for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k];
  else process.env[k] = v;
  rmSync(made, { recursive: true, force: true });
});

const count = (db: DatabaseSync, t: string) => (db.prepare(`select count(*) as n from ${t}`).get() as { n: number }).n;
/** What `read` gives from the store at `path`, over a connection of its own, as another process would see it. */
function seen<T>(path: string, read: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(path);
  try {
    return read(db);
  } finally {
    db.close();
  }
}

/** A project held open on a store in a file, its one prompt read; `say` adds another to its transcript. */
function held() {
  const root = mkdtempSync(join(made, "t-"));
  const transcript = join(root, "transcripts", slug(root), "s.jsonl");
  let said = 0;
  const say = (text: string) => appendFileSync(transcript, `${JSON.stringify({ sessionId: "s", timestamp: new Date(Date.now() - 60_000 + ++said).toISOString(), cwd: root, type: "user", message: { content: text } })}\n`);
  mkdirSync(dirname(transcript), { recursive: true });
  say("please fix the parser");
  const file = join(root, "p.db");
  const p = project(root, { db: file, projectsDir: join(root, "transcripts") });
  refresh(p, 0);
  refreshSdlc(p);
  assert.equal(count(p.db, "prompts"), 1);
  return { root, file, p, say };
}

// @req DATA-18
test("a store a newer Wit upgrades while it is open is not written again: every read, refresh and change is refused with the one line, and nothing in it moves", () => {
  const { root, file, p, say } = held();
  seen(file, (db) => db.exec(`pragma user_version = ${VERSION + 1}`));
  say("and add a test for it");
  for (const ask of [() => project(root), () => refresh(project(root), 0), () => answer("wit_overview", {}, { root }), () => answer("wit_test_change", {}, { root })])
    assert.throws(ask, new RegExp(`newer Wit .*version ${VERSION + 1}.*update Wit or restart this session`));
  assert.deepEqual(seen(file, (db) => [count(db, "prompts"), count(db, "coach_state"), db.prepare("pragma user_version").get()!.user_version]), [1, 0, VERSION + 1]);
  assert.equal(existsSync(`${file}.broken`), false);
  // Upgraded between the look and the write: the read's own transaction looks again.
  assert.throws(() => refresh(p, 0), /newer Wit/);
  assert.throws(() => ingest(p.db, { root, projectsDir: p.projectsDir }), /newer Wit/);
  assert.deepEqual([count(p.db, "prompts"), p.db.isTransaction], [1, false]);
});

// @req DATA-19
test("a store another process sets aside while it is open is let go of: the project goes on with the one at its path, read again, and a change lands there", () => {
  const { root, file, p } = held();
  // As another process mends it: moved away with its -wal, and a new one made.
  setAside(file, `${file}.broken`);
  const other = openStore(file);
  other.exec("insert into meta (key, value) values ('theirs', 'v')");
  const broken = statSync(`${file}.broken`).ino;
  assert.equal(answer("wit_test_change", {}, { root }), "changed");
  assert.equal(project(root), p, "the same project, on the other store");
  assert.deepEqual([count(other, "coach_state"), count(other, "prompts"), count(other, "meta") > 0], [1, 1, true], "the other process sees the change, and the transcripts read again");
  other.close();
  assert.deepEqual(seen(file, (db) => [count(db, "coach_state"), db.prepare("select value from meta where key = 'theirs'").get()!.value]), [1, "v"]);
  assert.equal(seen(`${file}.broken`, (db) => count(db, "coach_state")), 0);
  assert.equal(statSync(`${file}.broken`).ino, broken, "the file set aside is left as it is");
  const db = p.db;
  answer("wit_overview", {}, { root });
  assert.equal(p.db, db, "and it is let go of once");
});

// @req DATA-19
test("a store deleted while it is open is made anew, and one that can't be opened then leaves the project to be opened by the next question", () => {
  const { root, file, p } = held();
  for (const end of ["", "-wal", "-shm"]) rmSync(file + end, { force: true });
  assert.ok(answer("wit_overview", { range: "all" }, { root }));
  assert.equal(seen(file, (db) => count(db, "prompts")), 1);

  for (const end of ["", "-wal", "-shm"]) rmSync(file + end, { force: true });
  mkdirSync(file);
  assert.throws(() => project(root), /unable to open/);
  rmSync(file, { recursive: true });
  writeFileSync(file, "");
  assert.notEqual(project(root, { db: file, projectsDir: p.projectsDir }), p);
  assert.ok(answer("wit_overview", { range: "all" }, { root }));
  assert.equal(seen(file, (db) => count(db, "prompts")), 1);
});
