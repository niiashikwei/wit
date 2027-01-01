// The suite never reads or writes the real data folders (PRIV-7), seen from outside: whole processes (a test file
// with no preload, a test file under plain node, a hook, the preload itself) started with a decoy folder as the
// account's home, and what they leave in it. The guard itself is asked in data-guard.test.ts.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { SETTINGS } from "./helpers/settings.ts";

const PLUGIN = join(import.meta.dirname, "..");
const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
const scratch = (name: string) => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), `wit-guard-${name}-`)));
  made.push(d);
  return d;
};
/**
 * This environment for a child that starts as no test of this suite: no preload's home, no runner, no coverage,
 * and none of Wit's settings (a store or log folder a developer set, should this file be run without the
 * preload), but what `set` hands it.
 */
const bare = (set: Record<string, string>): NodeJS.ProcessEnv => {
  const env: NodeJS.ProcessEnv = { ...process.env, ...set };
  const own = ["WIT_TEST_HOME", "WIT_HOME", "CLAUDE_CONFIG_DIR", "NODE_TEST_CONTEXT", "TEST_WORKER_INDEX", "NODE_OPTIONS", "NODE_V8_COVERAGE"];
  for (const k of Object.keys(env)) if (!(k in set) && (own.includes(k) || SETTINGS.test(k))) delete env[k];
  return env;
};
const FAKE_ACCOUNT = join(import.meta.dirname, "helpers", "fakeAccount.ts");
/** Every file under a folder, as paths below it. */
const filesIn = (dir: string) => readdirSync(dir, { recursive: true, encoding: "utf8" }).sort();

// @req PRIV-7
test("a test file that uses the practices seed, run without the preload, passes and writes nothing under the account's home", async () => {
  const dir = join(PLUGIN, "test");
  const seeded = readdirSync(dir).filter((f) => f.endsWith(".test.ts") && /from "\.\/helpers\/practicesSeed\.ts"/.test(readFileSync(join(dir, f), "utf8")));
  assert.ok(seeded.length >= 3, seeded.join());
  const runs = seeded.map(async (f) => {
    // The account's home and $HOME are one decoy folder: what a bare `node --test` has, with nothing of the suite's to protect it.
    const account = scratch("seeded");
    const child = spawn(process.execPath, ["--test", "--test-reporter=dot", "--import", FAKE_ACCOUNT, join(dir, f)], { env: bare({ HOME: account, WIT_FAKE_ACCOUNT: account }), stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    for (const s of [child.stdout, child.stderr]) s.on("data", (d) => (out += d));
    const status = await new Promise((done) => child.on("close", done));
    return { f, status, out, left: filesIn(account) };
  });
  for (const r of await Promise.all(runs)) {
    assert.deepEqual(r.left, [], `${r.f} wrote under the account's home`);
    assert.equal(r.status, 0, `${r.f}: ${r.out.slice(-600)}`);
  }
});

// @req PRIV-7
test("a test file started with plain node, with no runner and no preload, is refused the account's folder", () => {
  const account = scratch("direct");
  const file = join(scratch("file"), "direct.test.ts");
  writeFileSync(file, `import { home } from ${JSON.stringify(join(PLUGIN, "src", "hooks", "store.ts"))};\ntry { home(); console.log("reached"); } catch (e) { console.log(/real data folder/.test(String(e)) ? "refused" : String(e)); }\n`);
  const run = (script: string) => spawnSync(process.execPath, ["--no-warnings", "--import", FAKE_ACCOUNT, script], { env: bare({ HOME: account, WIT_FAKE_ACCOUNT: account }), encoding: "utf8", timeout: 20_000 });
  assert.equal(run(file).stdout.trim(), "refused");
  // The same file under a name that is no test's is not a test: the guard is the script's name, nothing in it.
  const plain = join(scratch("file"), "direct.ts");
  writeFileSync(plain, readFileSync(file, "utf8"));
  assert.equal(run(plain).stdout.trim(), "reached");
  assert.deepEqual(filesIn(account), []);
});

// @req PRIV-7
test("a hook started inside a test with the account's own home stays silent and writes nothing: it never fails the session", () => {
  const account = scratch("hook");
  const hook = join(PLUGIN, "src", "hooks", "run.ts");
  for (const [event, input] of [["session_start", { session_id: "s", cwd: account }], ["user_prompt", { session_id: "s", cwd: account, prompt: "fix it" }], ["pre_read", { session_id: "s", tool_input: { file_path: hook } }]] as const) {
    const r = spawnSync(process.execPath, ["--no-warnings", "--import", FAKE_ACCOUNT, hook, event], { env: bare({ HOME: account, WIT_FAKE_ACCOUNT: account, NODE_TEST_CONTEXT: "child-v8" }), input: JSON.stringify(input), encoding: "utf8", timeout: 20_000 });
    assert.deepEqual([r.status, r.stdout, r.stderr], [0, "", ""], event);
  }
  assert.deepEqual(filesIn(account), []);
});

// @req PRIV-7
test("the preload makes its own home unless it inherits one that HOME already points at, and clears the settings Wit reads from the environment", () => {
  const old = { MORPHEUS_HOME: "/x", MORPHEUS_DB: "/x/old.db" }; // @legacy: old variable names
  const settings = { WIT_DB: "/x/wit.db", WIT_LOG_DIR: "/x/logs", WIT_PROJECT: "/x", WIT_PORT: "1", WIT_GUARD: "off", WIT_METRICS: "off", WIT_MODEL_HINT: "on", WIT_UPDATE_CHECK: "off", WIT_AUTO_UPDATE: "on", WIT_CLAUDE_BIN: "/x/claude", ...old, CODEX_HOME: "/x/codex", XDG_DATA_HOME: "/x/share" };
  const knobs = { WIT_TEST_DIST: "1", WIT_UI_WORKERS: "2", WIT_E2E_NOW: "2026-01-01T00:00:00Z", WIT_TDD_SIDE: "a", WIT_PERF_BUDGET_MS: "9", WIT_UPDATE_SNAPSHOT: "1", WIT_NET_LOG: "/x/net.log", WIT_NODE: "/x/node" };
  const under = (set: Record<string, string>): Record<string, string | undefined> => {
    const out = spawnSync(process.execPath, ["--no-warnings", "--import", join(import.meta.dirname, "setup.ts"), "-e", "console.log(JSON.stringify(process.env))"], { env: bare(set), encoding: "utf8", timeout: 20_000 });
    assert.equal(out.status, 0, out.stderr);
    return JSON.parse(out.stdout);
  };
  const pick = (env: Record<string, string | undefined>, keys: object) => Object.fromEntries(Object.keys(keys).map((k) => [k, env[k]]));
  // A marker left in the shell (or by another run) while HOME is the developer's own.
  const mine = scratch("developer");
  const env = under({ WIT_TEST_HOME: "/nonexistent/stale", HOME: mine, ...settings, ...knobs });
  assert.match(env.HOME!, /wit-test-home-/);
  assert.deepEqual(pick(env, { WIT_TEST_HOME: 1, WIT_HOME: 1, CLAUDE_CONFIG_DIR: 1 }), { WIT_TEST_HOME: env.HOME, WIT_HOME: join(env.HOME!, ".claude", "wit"), CLAUDE_CONFIG_DIR: join(env.HOME!, ".claude") });
  assert.deepEqual(pick(env, settings), Object.fromEntries(Object.keys(settings).map((k) => [k, undefined])), "the developer's settings are gone");
  assert.deepEqual(pick(env, knobs), knobs, "the tests' own switches stay");
  assert.equal(env.WIT_HISTORY_FILL, "off");
  assert.ok(!existsSync(env.HOME!), "its home is removed at exit");
  assert.deepEqual(filesIn(mine), []);
  // A child of a test: the home it was handed is HOME, so everything its parent set on purpose stays.
  const handed = { WIT_TEST_HOME: mine, HOME: mine, WIT_HOME: join(mine, "wit"), CLAUDE_CONFIG_DIR: join(mine, "claude"), ...settings };
  assert.deepEqual(pick(under(handed), handed), handed);
  assert.ok(existsSync(mine), "a home it did not make is not its to remove");
});
