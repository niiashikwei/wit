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

// @req PKG-6
test("the /wit:* commands cover discover, compare, bench, export and coach, each described and calling Wit's own CLI", () => {
  const dir = join(import.meta.dirname, "..", "commands");
  for (const name of ["discover", "compare", "bench", "export", "coach"]) {
    const md = readFileSync(join(dir, `${name}.md`), "utf8");
    assert.match(md, /^---\ndescription: .{20,}\n(argument-hint: .+\n)?---\n/, `${name} frontmatter`);
    assert.ok(md.includes('node "${CLAUDE_PLUGIN_ROOT}/dist/surfaces/cli.js"'), `${name} calls the CLI`);
    assert.ok(!/curl|wget|https?:\/\//.test(md), `${name} names no network call of its own`);
  }
  // Anything that spends tokens or reaches the network waits for the person.
  assert.match(readFileSync(join(dir, "bench.md"), "utf8"), /don't run it yourself/);
  assert.match(readFileSync(join(dir, "discover.md"), "utf8"), /only after I say yes/);
});
