// The router's own masker (Python, router/route-prompt.py) hides what PRIV-4's masker (redact, collect/parse.ts)
// hides: one table of secret shapes, fixtures/secrets.json, runs through both and through the real hook's log
// (ROUTE-9, PRIV-4). router/tests/test_route_prompt.py runs the same table.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { redact } from "../src/collect/parse.ts";
import { PLUGIN, tempDir } from "./hooks-helpers.ts";

const HOOK = join(PLUGIN, "router", "route-prompt.py");
const SHAPES: { text: string; secret: string | null }[] = JSON.parse(readFileSync(join(PLUGIN, "test", "fixtures", "secrets.json"), "utf8"));

// @req PRIV-4
test("a long unbroken paste is masked quickly: a 200,000-character run with a secret after it", () => {
  const run = "a".repeat(200_000);
  const from = process.cpuUsage();
  assert.equal(redact(`${run} ${run}_password=hunter2`, Infinity), `${run} ${run}_password=[masked]`);
  const { user } = process.cpuUsage(from);
  // Milliseconds when the time grows with the length; minutes when it grows with its square.
  assert.ok(user < 10_000_000, `${Math.round(user / 1000)} ms`);
});

/** Runs python3 with a throwaway HOME and data home, so nothing reaches a real log. */
function python(args: string[], input: string) {
  const home = tempDir("wit-mask-");
  mkdirSync(join(home, "wit", "router"), { recursive: true });
  writeFileSync(join(home, "wit", "router", "enabled"), "");
  const r = spawnSync("python3", ["-B", ...args], { input, encoding: "utf8", env: { PATH: process.env.PATH, HOME: home, WIT_HOME: join(home, "wit"), ROUTER_DISABLE_LLM: "1" } });
  assert.equal(r.status, 0, r.stderr);
  return { out: r.stdout, log: join(home, "wit", "router", "route.jsonl") };
}

const LOAD = `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("route_prompt", sys.argv[1])
router = importlib.util.module_from_spec(spec)
spec.loader.exec_module(router)
print(json.dumps([router.mask(t) for t in json.load(sys.stdin)]))`;

// @req ROUTE-9 PRIV-4
test("the router's log masks every secret shape as redact() does", () => {
  const masked: string[] = JSON.parse(python(["-c", LOAD, HOOK], JSON.stringify(SHAPES.map((s) => s.text))).out);
  const wrong = SHAPES.filter((s, i) => masked[i] !== redact(s.text, Infinity)).map((s) => s.text);
  assert.deepEqual(wrong, [], `${wrong.length} of ${SHAPES.length} shapes are masked differently`);
  for (const [i, { text, secret }] of SHAPES.entries()) if (secret) assert.ok(!masked[i]!.includes(secret), text);

  const { log } = python([HOOK], JSON.stringify({ prompt: "!main mysql -u root -phunter2 shop", session_id: "s1" }));
  const line = readFileSync(log, "utf8");
  assert.equal(JSON.parse(line).prompt, "!main mysql -u root -p[masked] shop");
});
