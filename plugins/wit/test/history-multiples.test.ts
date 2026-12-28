// Small multiples (ARCH-47), 2.15's server half: wit_evolution_page's `multiples` detail, one state per
// minor release inside A..B (by releaseRange), the latest MULTIPLES_MAX with "+k earlier".
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { test } from "node:test";
import { MULTIPLES_MAX, multiplesOf } from "../src/analyze/history/depth.ts";
import { minorReleases } from "../src/analyze/history/range.ts";
import { historyFill } from "../src/collect/filler.ts";
import { historyPath } from "../src/core/history.ts";
import { answer, project } from "../src/surfaces/api.ts";
import { closeHistories } from "../src/surfaces/evolution.ts";
import { buildCached } from "./sim/build/scenario.ts";
import { releases } from "./sim/scenarios/releases.ts";

// @req ARCH-47
test("small multiples: each minor release whose last patch is inside A..B, by releaseRange, oldest first; the latest 12 kept, the rest counted", () => {
  const tags = [{ name: "v2.0.0", pos: 2 }, { name: "v2.10.0", pos: 8 }, { name: "v2.10.1", pos: 11 }, { name: "v2.11.0", pos: 17 }, { name: "v2.11.1", pos: 21 }, { name: "release-5", pos: 22 }];
  assert.deepEqual(minorReleases(tags, 0, 24), [{ name: "v2.0", end: { pos: 2, tag: "v2.0.0" } }, { name: "v2.10", end: { pos: 11, tag: "v2.10.1" } }, { name: "v2.11", end: { pos: 21, tag: "v2.11.1" } }]);
  assert.deepEqual(minorReleases(tags, 11, 21).map((m) => m.name), ["v2.10", "v2.11"], "A's own release is the first state");
  assert.deepEqual(minorReleases(tags, 12, 20), [], "v2.11's last patch is past B");
  assert.equal(MULTIPLES_MAX, 12);
});

// @req ARCH-47
test("the latest MULTIPLES_MAX minor releases are kept, oldest first, and the rest counted as earlier", () => {
  const tags = Array.from({ length: 15 }, (_, i) => ({ name: `v1.${i}.0`, pos: i + 1 }));
  const m = multiplesOf(minorReleases(tags, 0, 20), (end) => ({ pos: end.pos }));
  assert.deepEqual([m.multiples.length, m.multiples[0]!.name, m.multiples.at(-1)!.name, m.earlier], [12, "v1.3", "v1.14", 3]);
  assert.deepEqual(multiplesOf([], () => ({})), { multiples: [], earlier: 0 });
});

// @req ARCH-47
test("wit_evolution_page answers multiples on the releases seed: each minor release's state (the flags held at its last patch), none before History holds the range", async () => {
  const { dir, shas } = buildCached(releases);
  const path = historyPath(dir);
  if (path) for (const e of ["", "-wal", "-shm"]) rmSync(path + e, { force: true });
  project(dir, { db: ":memory:" });
  const ask = (args: Record<string, unknown>) => answer("wit_evolution_page", args, { root: dir, sdlcMinMs: 0 }) as Record<string, any>;
  const cold = ask({ detail: "multiples" });
  assert.deepEqual([cold.ready, cold.multiples, cold.earlier], [false, [], 0], "nothing before History holds the range");
  await historyFill(dir);
  closeHistories();
  const m = ask({ detail: "multiples" });
  assert.deepEqual(m.multiples.map((x: any) => [x.name, x.tag, x.sha]), [["v2.10", "v2.10.1", shas.c11], ["v2.11", "v2.11.1", shas.c21]]);
  const held = (x: any) => x.held.map((f: any) => [...f.subjects].sort().join(",")).sort();
  assert.deepEqual(held(m.multiples[0]), ["src/api/auth.ts,src/api/handler.ts"]);
  assert.deepEqual(held(m.multiples[1]), ["src/api/auth.ts,src/api/handler.ts", "src/billing/invoice.ts,src/billing/tax.ts"]);
  assert.deepEqual(m.earlier, 0);
  // A wider range: every minor release inside it.
  ask({ detail: "multiples", from: shas.c00, to: shas.c21 });
  await historyFill(dir);
  closeHistories();
  const wide = ask({ detail: "multiples", from: shas.c00, to: shas.c21 });
  assert.deepEqual(wide.multiples.map((x: any) => x.name), ["v2.0", "v2.10", "v2.11"]);
  assert.ok(!/\bAda\b/.test(JSON.stringify(m)), "no author");
  closeHistories();
});
