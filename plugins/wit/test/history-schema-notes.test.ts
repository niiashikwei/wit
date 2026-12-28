// The schema replay's notes in History (ARCH-35, ARCH-38): what it couldn't read and where models and migrations
// disagree, kept as entity rows whose spans open and close with the commits that change them, and said in the Data
// section at B and in the Map at the playhead (the db: panel). A real repository, scanned and folded as the filler does.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import type { FileAt } from "../src/analyze/history/advance.ts";
import { rangeEntities } from "../src/analyze/history/answer.ts";
import { entitiesAt, schemaNotesAt } from "../src/analyze/history/entity-read.ts";
import { mapAt } from "../src/analyze/history/map.ts";
import { summarize } from "../src/analyze/history/summary.ts";
import { normalise } from "../src/core/config.ts";
import { openStore } from "../src/core/store.ts";
import { foldAll, prepared } from "./history-helpers.ts";
import { HOUR, Repo } from "./sdlc-helpers.ts";

const T = Date.UTC(2026, 5, 1);
const model = (fields: string) => `from django.db import models\n\nclass Order(models.Model):\n${fields}\n`;
const migration = (deps: string, ops: string) => `from django.db import migrations, models\n\nclass Migration(migrations.Migration):\n    dependencies = [${deps}]\n    operations = [\n${ops}\n    ]\n`;
const alembic = (rev: string, down: string, body: string) => `from alembic import op\nimport sqlalchemy as sa\nrevision = "${rev}"\ndown_revision = ${down}\n\ndef upgrade():\n${body}\n`;
export const DISAGREES = "django:shop's django models and its migrations disagree: only the models have shop_order.note.";
export const PARTLY = "alembic:migrations is partly read: execute in migrations/versions/b.py (line 7) aren't followed, so its tables may differ.";

/** c0 Order's model with a note its migration lacks; c1 an Alembic revision the reader can't follow; c2 the migration adds the note; c3 the revision gone. */
export function schemaNotesRepo() {
  const r = new Repo();
  const c = [
    r.commit("feat: orders", {
      "shop/models.py": model("    total = models.IntegerField()\n    note = models.TextField()"),
      "shop/migrations/0001_initial.py": migration("", '        migrations.CreateModel(name="Order", fields=[("id", models.AutoField(primary_key=True)), ("total", models.IntegerField())]),'),
    }, T),
    r.commit("feat: alembic", {
      "migrations/versions/a.py": alembic("a", "None", '    op.create_table("t", sa.Column("id", sa.Integer))'),
      "migrations/versions/b.py": alembic("b", '"a"', '    op.execute("drop table t")'),
    }, T + HOUR),
    r.commit("feat: note", { "shop/migrations/0002_note.py": migration('("shop", "0001_initial")', '        migrations.AddField("order", "note", models.TextField()),') }, T + 2 * HOUR),
  ];
  r.git("rm", "-q", "migrations/versions/b.py");
  c.push(r.commit("chore: drop the raw revision", {}, T + 3 * HOUR));
  return { r, c };
}

// @req ARCH-35 ARCH-38
test("History keeps the replay's notes as entity rows that open and close with the commits that change them, and the Data section says those at B", async () => {
  const { r, c } = schemaNotesRepo();
  const h = await prepared(r.root);
  const pos = (sha: string) => (h.prepare("select pos from commits_pos where sha = ?").get(sha) as { pos: number }).pos;
  // The schema replay reads a blob's text from git, as the filler does.
  foldAll(h, r.root, pos(c[0]!), pos(c[3]!), false, normalise({}), { text: (f: FileAt) => execFileSync("git", ["cat-file", "blob", f.oid], { cwd: r.root, encoding: "utf8" }) });
  const kinds = (i: number) => entitiesAt(h, pos(c[i]!)).filter((e) => e.kind === "partly" || e.kind === "disagreement").map((e) => e.kind).sort();
  assert.deepEqual([kinds(0), kinds(1), kinds(2), kinds(3)], [["disagreement"], ["disagreement", "partly"], ["partly"], []]);
  const s = { history: h, store: openStore(":memory:"), root: r.root };
  const data = (a: number, b: number) => {
    const entities = rangeEntities(s, { from: pos(c[a]!), to: pos(c[b]!) });
    const input = { range: { from: { sha: c[a]!, tag: null }, to: { sha: c[b]!, tag: null }, rule: null, n: b - a }, findings: [], commits: [], files: { a: [], b: [], changed: [] }, coverage: { lines: { a: null, b: null }, changedCode: null }, entities };
    return summarize(input).sections.find((x) => x.id === "data")!.notes;
  };
  assert.deepEqual(data(0, 1), [PARTLY, DISAGREES], "at B: the partly read namespace, then the disagreement");
  assert.deepEqual(data(1, 2), [PARTLY], "the migration caught up: no disagreement");
  assert.deepEqual(data(2, 3), [], "nothing unread, nothing disagreeing");
  // The Map at the playhead (the db: panel in History) says the notes there.
  assert.deepEqual([0, 1, 2, 3].map((i) => schemaNotesAt(h, pos(c[i]!))), [[DISAGREES], [PARTLY, DISAGREES], [PARTLY], []]);
  const m = mapAt(s, { from: pos(c[0]!), to: pos(c[3]!), at: pos(c[1]!), b0: pos(c[3]!) }, { cap: 100, reading: false });
  assert.deepEqual(m.schemaNotes, [PARTLY, DISAGREES]);
});
