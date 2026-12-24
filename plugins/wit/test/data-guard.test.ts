// The suite never reads or writes the real data folders (PRIV-7).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { claudeHome, witHome } from "../src/core/paths.ts";

const real = join(userInfo().homedir, ".claude");
const withEnv = (set: Record<string, string | undefined>, f: () => void) => {
  const was = Object.fromEntries(Object.keys(set).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(set)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  try { f(); } finally { for (const [k, v] of Object.entries(was)) v === undefined ? delete process.env[k] : (process.env[k] = v); }
};

// @req PRIV-7
test("the preload points Wit's and Claude's homes away from the real ones", () => {
  assert.ok(!witHome().startsWith(real), witHome());
  assert.ok(!claudeHome().startsWith(real), claudeHome());
});

// @req PRIV-7
test("under the test runner, pointing Wit's home at the real folder throws", () => {
  withEnv({ WIT_HOME: join(real, "wit") }, () => assert.throws(() => witHome(), /real data folder/));
  withEnv({ WIT_HOME: real }, () => assert.throws(() => witHome(), /real data folder/));
});

// @req PRIV-7
test("under the test runner, pointing Claude's home at the real folder throws", () => {
  withEnv({ CLAUDE_CONFIG_DIR: real }, () => assert.throws(() => claudeHome(), /real data folder/));
});

// @req PRIV-7
test("outside the test runner nothing is checked", () => {
  withEnv({ NODE_TEST_CONTEXT: undefined, WIT_HOME: join(real, "wit"), CLAUDE_CONFIG_DIR: real }, () => {
    assert.equal(witHome(), join(real, "wit"));
    assert.equal(claudeHome(), real);
  });
});

// @req PRIV-7
test("a folder that only shares the prefix is allowed", () => {
  withEnv({ WIT_HOME: `${real}-other/wit` }, () => assert.equal(witHome(), `${real}-other/wit`));
});

// @req PRIV-7
test("with no override the homes follow $HOME, which the preload moved", () => {
  withEnv({ WIT_HOME: undefined, CLAUDE_CONFIG_DIR: undefined }, () => {
    assert.equal(claudeHome(), join(process.env.HOME as string, ".claude"));
    assert.equal(witHome(), join(process.env.HOME as string, ".claude", "wit"));
  });
});

// @req PRIV-7
test("the preload's throwaway home is removed when the test process exits", () => {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of ["WIT_TEST_HOME", "NODE_TEST_CONTEXT", "NODE_OPTIONS", "NODE_V8_COVERAGE"]) delete env[k];
  const out = spawnSync(process.execPath, ["--no-warnings", "--import", join(import.meta.dirname, "setup.ts"), "-e", "console.log(process.env.HOME)"], { env, encoding: "utf8", timeout: 20_000 });
  assert.equal(out.status, 0, out.stderr);
  const home = out.stdout.trim();
  assert.match(home, /wit-test-home-/);
  assert.ok(!existsSync(home), `${home} is gone`);
});
