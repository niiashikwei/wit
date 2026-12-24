// The dev replay script (scripts/practices-replay.ts) reads files by their path in the project, as the measures do.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openStore } from "../src/core/store.ts";
import { AT, sc, store } from "./helpers/scenarios.ts";

const SCRIPT = join(import.meta.dirname, "..", "..", "..", "scripts", "practices-replay.ts");

// @req PRAC-7 PROD-9
test("practices-replay counts a task as editing tests by the path in the project, never by a tests folder above it", () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "wit-replay-")));
  try {
    const P = join(top, "tests", "app");
    mkdirSync(P, { recursive: true });
    const dbs = join(top, "db");
    mkdirSync(dbs);
    const db = openStore(join(dbs, "app.db"));
    store(db, "code-only", [{ at: AT, text: "change a" }], sc().in(P).edit(`${P}/src/a.ts`).run().evs);
    store(db, "with-test", [{ at: AT, text: "change b" }], sc().in(P).test(`${P}/test/b.test.ts`).edit(`${P}/src/b.ts`).run().evs);
    db.close();
    const out = execFileSync(process.execPath, ["--disable-warning=ExperimentalWarning", SCRIPT, dbs], { encoding: "utf8" });
    assert.match(out, /2 coding tasks/);
    assert.match(out, /coding tasks that edited tests: 1;/);
  } finally {
    rmSync(top, { recursive: true, force: true });
  }
});
