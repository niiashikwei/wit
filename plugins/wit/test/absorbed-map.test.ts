// The absorbed requirements AT-1..30 are each met by tested Wit requirements (PKG-7), and the
// plugin's /wit:* commands cover the absorbed questions (PKG-6).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { absorbed, requirements, testsByRequirement } from "../build/trace.ts";

// @req PKG-7
test("every absorbed requirement AT-1..30 maps, in order, to Wit requirements that each have a test", () => {
  const at = absorbed();
  assert.deepEqual(at.map((a) => a.id), Array.from({ length: 30 }, (_, i) => `AT-${i + 1}`));
  const reqs = requirements();
  const by = testsByRequirement();
  assert.ok(![...reqs.keys()].some((r) => r.startsWith("AT-")), "AT rows are not requirements of their own");
  for (const a of at) {
    assert.ok(a.was.length > 10, `${a.id} says what it was`);
    assert.ok(a.ids.length, `${a.id} is mapped`);
    for (const r of a.ids) {
      assert.ok(reqs.has(r), `${a.id} → ${r} is a requirement`);
      assert.ok(by.has(r), `${a.id} → ${r} has a test`);
    }
  }
});

// @req PKG-7
test("the rows that were once reconstructed now say what that tool asked for, and every deliberate difference gives its reason", () => {
  const at = new Map(absorbed().map((a) => [a.id, a]));
  const maps = (id: string, ...reqs: string[]) => reqs.forEach((r) => assert.ok(at.get(id)!.ids.includes(r), `${id} → ${r}`));
  maps("AT-3", "PRICE-2", "PRICE-3", "PROD-12");
  maps("AT-14", "UI-11", "UI-21");
  assert.match(at.get("AT-14")!.was, /7, 30 or 90 days, in light and dark/);
  maps("AT-26", "QUAL-4", "PKG-4", "PKG-8");
  assert.match(at.get("AT-26")!.was, /test-first[^|]*100% coverage/);
  maps("AT-27", "CMP-5", "CMP-9");
  assert.match(at.get("AT-27")!.was, /per prompt and per commit, never per session/);
  maps("AT-28", "INV-2", "HOOK-6");
  assert.match(at.get("AT-28")!.was, /async SessionStart hook/);
  maps("AT-30", "PKG-11");
  assert.match(at.get("AT-30")!.how, /^Deliberate change/);
  for (const a of at.values()) if (/deliberate|dropped/i.test(a.how)) assert.match(a.how, /because/, `${a.id} gives its reason`);
});

// @req PKG-6 PKG-15
test("the /wit:* commands cover discover, compare, bench, export and coach, each described and calling Wit's own CLI", () => {
  const dir = join(import.meta.dirname, "..", "commands");
  for (const name of ["discover", "compare", "bench", "export", "coach"]) {
    const md = readFileSync(join(dir, `${name}.md`), "utf8");
    assert.match(md, /^---\ndescription: .{20,}\n(argument-hint: .+\n)?---\n/, `${name} frontmatter`);
    assert.ok(md.includes('sh "${CLAUDE_PLUGIN_ROOT}/bin/wit-node" --disable-warning=ExperimentalWarning "${CLAUDE_PLUGIN_ROOT}/dist/surfaces/cli.js"'), `${name} calls the CLI`);
    assert.ok(!/curl|wget|https?:\/\//.test(md), `${name} names no network call of its own`);
  }
  // Anything that spends tokens or reaches the network waits for the person.
  assert.match(readFileSync(join(dir, "bench.md"), "utf8"), /don't run it yourself/);
  assert.match(readFileSync(join(dir, "discover.md"), "utf8"), /only after I say yes/);
});
