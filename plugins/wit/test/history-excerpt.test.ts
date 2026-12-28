// The prompt excerpt (ARCH-44): a commit's panel, in wit_evolution_page and the state detail only,
// carries one `excerpt`, the masked first 160 characters of the prompt that started its
// highest-confidence task_commits task, read from the store at query time and never kept in
// history.db; a Coach reset that forgets prompts takes it away and moves inputs_version.
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { excerptOf } from "../src/analyze/history/answer.ts";
import { resetPrompts } from "../src/analyze/coach.ts";
import { historyFill } from "../src/collect/filler.ts";
import { historyPath } from "../src/core/history.ts";
import { openStore } from "../src/core/store.ts";
import { answer, project } from "../src/surfaces/api.ts";
import { closeHistories } from "../src/surfaces/evolution.ts";
import { buildCached } from "./sim/build/scenario.ts";
import { releases } from "./sim/scenarios/releases.ts";

const LONG = `refactor the billing module so tax reads invoices ${"and keep going ".repeat(20)}`;

// @req ARCH-44
test("a commit's excerpt is its highest-confidence task's prompt, cut to 160 characters; none when no task is linked or the prompt has no text", () => {
  const db = openStore(":memory:");
  const prompt = db.prepare("insert into prompts (session, at, text) values (?, ?, ?)");
  const link = db.prepare("insert into task_commits (task, sha, confidence, rule) values (?, ?, ?, 'edits')");
  prompt.run("s:1", 100, "the weaker link");
  prompt.run("s:1", 200, LONG);
  prompt.run("t", 300, null);
  link.run("s:1:100", "a".repeat(40), 0.4);
  link.run("s:1:200", "a".repeat(40), 0.9);
  link.run("t:300", "b".repeat(40), 1);
  const a = excerptOf(db)("a".repeat(40))!;
  assert.equal(a.length, 160);
  assert.ok(a.endsWith("…") && LONG.startsWith(a.slice(0, -1)), "a session id with a colon, and the stronger link");
  assert.equal(excerptOf(db)("b".repeat(40)), null, "a prompt kept without its text");
  assert.equal(excerptOf(db)("c".repeat(40)), null, "no task linked");
});

// @req ARCH-44 PRIV-8
test("on the releases seed: the page and the state detail name the commit at `at` with its excerpt; the compact answer, the frames and history.db never hold it; a Coach reset takes it away and moves inputs_version", async () => {
  const { dir, shas } = buildCached(releases);
  const path = historyPath(dir);
  if (path) for (const e of ["", "-wal", "-shm"]) rmSync(path + e, { force: true });
  const p = project(dir, { db: ":memory:" });
  const ask = (name: string, args: Record<string, unknown> = {}) => answer(name, args, { root: dir, sdlcMinMs: 0 }) as Record<string, any>;
  ask("wit_evolution");
  await historyFill(dir);
  closeHistories();
  const text = "make tax read invoices and test the invoice path";
  p.db.prepare("insert into prompts (session, at, text) values ('sess', 1000, ?)").run(text);
  p.db.prepare("insert into task_commits (task, sha, confidence, rule) values ('sess:1000', ?, 0.8, 'seeded')").run(shas.c14!);
  const page = ask("wit_evolution_page", { at: shas.c14 });
  assert.deepEqual([page.commit.sha, page.commit.subject, page.commit.excerpt], [shas.c14, "fix: src/billing/invoice.ts", text]);
  assert.equal(page.commit.attribution.mark, "ai", "marked by the session its task links");
  const state = ask("wit_evolution", { detail: "state", at: shas.c14 });
  assert.deepEqual(state.commit, page.commit);
  assert.equal(ask("wit_evolution_page", { at: shas.c13 }).commit.excerpt, null, "a commit no task is linked to");
  assert.equal(ask("wit_evolution_page").commit.sha, shas.c21, "at defaults to the range's end");
  for (const a of [ask("wit_evolution"), ask("wit_evolution", { at: shas.c14 }), ask("wit_evolution_frames"), ask("wit_evolution_page", { detail: "markdown", at: shas.c14 })]) assert.ok(!JSON.stringify(a).includes(text), "only the page and the state detail");
  // history.db holds no prompt text.
  const hdb = new DatabaseSync(historyPath(dir)!, { readOnly: true });
  const tables = (hdb.prepare("select name from sqlite_master where type = 'table'").all() as { name: string }[]).map((t) => t.name);
  for (const t of tables) assert.ok(!JSON.stringify(hdb.prepare(`select * from "${t}"`).all()).includes("invoice path"), `history.db's ${t}`);
  hdb.close();
  // COACH-7: a reset that forgets prompts takes the excerpt away, and the kept answer is read again.
  const before = page.inputs_version;
  resetPrompts(p.db, Date.now());
  const after = ask("wit_evolution_page", { at: shas.c14 });
  assert.notEqual(after.inputs_version, before);
  assert.equal(after.commit.excerpt, null);
  closeHistories();
});
