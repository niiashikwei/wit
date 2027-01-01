// The suite never reads or writes the real data folders (PRIV-7): the guard every resolver of Wit's and Claude's homes goes
// through, asked in this process. What whole processes do under it is in data-guard-runs.test.ts.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import { historyPath } from "../src/core/history.ts";
import { claudeHome, dbPath, logDir, witHome } from "../src/core/paths.ts";
import { practicesDir } from "../src/hooks/practices.ts";
import { claudeDir, guarded, home, metricsFile, realPath, stateDir, tuningFile } from "../src/hooks/store.ts";
import { check, stateFile } from "../src/hooks/update.ts";
import { fakeAccount } from "./helpers/fakeAccount.ts";

const PLUGIN = join(import.meta.dirname, "..");
/** The account's own ~/.claude: named, never read. */
const own = join(userInfo().homedir, ".claude");
const made: string[] = [];
after(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
const scratch = (name: string) => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), `wit-guard-${name}-`)));
  made.push(d);
  return d;
};
/** Every test below asks the guard about a decoy account's folder, so nothing here touches the account's own. */
const decoy = scratch("account");
fakeAccount(decoy);
const real = join(decoy, ".claude");

const withEnv = (set: Record<string, string | undefined>, f: () => void) => {
  const was = Object.fromEntries(Object.keys(set).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(set)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  try { f(); } finally { for (const [k, v] of Object.entries(was)) v === undefined ? delete process.env[k] : (process.env[k] = v); }
};
/** Runs `f` as a process with only these signs of a test: node's runner (`ctx`), a Playwright worker (`worker`), the script it was started on. */
const asProcess = (signs: { ctx?: string; worker?: string; script?: string }, f: () => void) => {
  const was = process.argv.splice(1);
  if (signs.script !== undefined) process.argv.push(signs.script);
  try { withEnv({ NODE_TEST_CONTEXT: signs.ctx, TEST_WORKER_INDEX: signs.worker }, f); } finally { process.argv.splice(1, Infinity, ...was); }
};
/** A process that is no test: the installed hook, as Claude Code starts it. */
const asHook = (f: () => void) => asProcess({ script: "/plugins/wit/dist/hooks/run.js" }, f);

// @req PRIV-7
test("the preload points Wit's and Claude's homes away from the real ones", () => {
  assert.ok(!witHome().startsWith(own), witHome());
  assert.ok(!claudeHome().startsWith(own), claudeHome());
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
  asHook(() => withEnv({ WIT_HOME: join(real, "wit"), CLAUDE_CONFIG_DIR: real }, () => {
    assert.equal(witHome(), join(real, "wit"));
    assert.equal(claudeHome(), real);
  }));
});

// @req PRIV-7
test("outside a test the guard looks nothing up: it loads no module and follows no link, whatever is asked for", () => {
  const load = process.getBuiltinModule;
  const fs = realpathSync as { native: (path: string) => string };
  const follow = fs.native;
  const did: string[] = [];
  process.getBuiltinModule = ((id: string) => (did.push(`load ${id}`), load(id))) as typeof process.getBuiltinModule;
  fs.native = (path) => (did.push("follow a link"), follow(path));
  try {
    const db = join(real, "wit", "db", "x.db");
    asHook(() => withEnv({ WIT_HOME: join(real, "wit"), CLAUDE_CONFIG_DIR: real, WIT_DB: db, WIT_LOG_DIR: join(real, "wit", "logs", "x") }, () => {
      assert.deepEqual([home(), claudeDir(), witHome(), claudeHome(), dbPath("/a/b"), logDir("/a/b")], [join(real, "wit"), real, join(real, "wit"), real, db, join(real, "wit", "logs", "x")]);
      assert.equal(historyPath("/a/b"), `${db}.-a-b.history.db`);
    }));
    assert.deepEqual(did, [], "a hook in a real session");
    // In a test it does both: the account's home comes from node:os, and links are followed.
    withEnv({ WIT_HOME: `${real}-other/wit` }, () => home());
    assert.deepEqual([...new Set(did)], ["load node:os", "follow a link"]);
  } finally {
    process.getBuiltinModule = load;
    fs.native = follow;
  }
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

// @req PRIV-7
test("under the test runner, the hooks' own resolvers refuse the real folder too", () => {
  const all = { home, practicesDir, metricsFile, tuningFile, stateDir, stateFile };
  withEnv({ WIT_HOME: join(real, "wit") }, () => {
    for (const [name, f] of Object.entries(all)) assert.throws(f, /real data folder/, name);
  });
  // What a run without the preload sees: no WIT_HOME, and $HOME the account's own.
  withEnv({ WIT_HOME: undefined, HOME: decoy }, () => assert.throws(home, /real data folder/));
  withEnv({ WIT_HOME: `${real}-other/wit` }, () => assert.equal(home(), `${real}-other/wit`, "a folder that only shares the prefix"));
  asHook(() => withEnv({ WIT_HOME: join(real, "wit") }, () => {
    assert.equal(home(), join(real, "wit"), "outside a test nothing is checked");
    assert.equal(practicesDir(), join(real, "wit", "practices"));
  }));
});

// @req PRIV-7
test("under the test runner, the hooks' resolver of Claude's home refuses the real folder, and the update check reads its marketplaces through it", () => {
  withEnv({ CLAUDE_CONFIG_DIR: real }, () => assert.throws(claudeDir, /real data folder/));
  withEnv({ CLAUDE_CONFIG_DIR: undefined, HOME: decoy }, () => assert.throws(claudeDir, /real data folder/));
  withEnv({ CLAUDE_CONFIG_DIR: "", HOME: "/h" }, () => assert.equal(claudeDir(), "/h/.claude", "empty counts as unset"));
  withEnv({ CLAUDE_CONFIG_DIR: "~/c", HOME: "/h" }, () => assert.equal(claudeDir(), "/h/c"));
  asHook(() => withEnv({ CLAUDE_CONFIG_DIR: real }, () => assert.equal(claudeDir(), real, "outside a test nothing is checked")));
  // The check reads known_marketplaces.json before it asks Claude Code to refresh one.
  withEnv({ WIT_HOME: join(scratch("update"), "wit"), CLAUDE_CONFIG_DIR: real, WIT_CLAUDE_BIN: "/nonexistent/claude" }, () => assert.throws(() => check(true), /real data folder/));
});

// @req PRIV-7
test("only the guarded resolvers read WIT_HOME and CLAUDE_CONFIG_DIR: the dashboard's pair and the hooks' pair", () => {
  const sites: string[] = [];
  for (const f of readdirSync(join(PLUGIN, "src"), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts")).sort())
    for (const line of readFileSync(join(PLUGIN, "src", f), "utf8").split("\n")) {
      if (/^\s*(\/\/|\/?\*)/.test(line) || !/\b(WIT_HOME|CLAUDE_CONFIG_DIR)\b|\benv\(\s*["'`]HOME["'`]/.test(line)) continue;
      sites.push(`${f}: ${/^export const (\w+) = \(\) => guarded\(/.exec(line)?.[1] ?? line.trim()}`);
    }
  assert.deepEqual(sites, ["core/paths.ts: claudeHome", "core/paths.ts: witHome", "hooks/store.ts: home", "hooks/store.ts: claudeDir"]);
});

// @req PRIV-7
test("a store, its History and a log folder named by the environment are refused inside the real folder", () => {
  const db = join(real, "wit", "db", "x.db");
  const OLD_DB = "MORPHEUS_DB", OLD_LOG_DIR = "MORPHEUS_LOG_DIR"; // @legacy: old variable names
  withEnv({ WIT_DB: db, [OLD_DB]: undefined }, () => {
    assert.throws(() => dbPath("/a/b"), /real data folder/);
    assert.throws(() => historyPath("/a/b"), /real data folder/, "History's file is written beside the store");
  });
  withEnv({ WIT_DB: undefined, [OLD_DB]: db }, () => assert.throws(() => dbPath("/a/b"), /real data folder/, "under its old name"));
  withEnv({ WIT_DB: ":memory:" }, () => assert.deepEqual([dbPath("/a/b"), historyPath("/a/b")], [":memory:", null]));
  const elsewhere = join(scratch("db"), "x.db");
  withEnv({ WIT_DB: elsewhere }, () => assert.deepEqual([dbPath("/a/b"), historyPath("/a/b")], [elsewhere, `${elsewhere}.-a-b.history.db`]));
  withEnv({ WIT_LOG_DIR: join(real, "wit", "logs", "x"), [OLD_LOG_DIR]: undefined }, () => assert.throws(() => logDir("/a/b"), /real data folder/));
  withEnv({ WIT_LOG_DIR: undefined, [OLD_LOG_DIR]: join(real, "wit", "logs", "x") }, () => assert.throws(() => logDir("/a/b"), /real data folder/, "under its old name"));
  withEnv({ WIT_LOG_DIR: "/elsewhere/logs" }, () => assert.equal(logDir("/a/b"), "/elsewhere/logs"));
});

// @req PRIV-7
test("another spelling of the real folder is refused where the disk ignores case", () => {
  // The decoy account has no .claude yet, so the disk itself can't tell the two spellings are one.
  const shouted = join(decoy, ".CLAUDE", "wit");
  assert.throws(() => guarded(shouted, "darwin"), /real data folder/);
  assert.throws(() => guarded(shouted, "win32"), /real data folder/);
  assert.throws(() => guarded(join(decoy, ".CLAUDE"), "darwin"), /real data folder/, "the folder itself");
  assert.equal(guarded(shouted, "linux"), shouted, "another folder where case counts");
  assert.throws(() => guarded(join(real, "wit"), "linux"), /real data folder/);
});

// @req PRIV-7
test("a link into the real folder is refused, as is the real folder reached by its other name", () => {
  const account = scratch("linked");
  fakeAccount(account);
  try {
    const wit = join(account, ".claude", "wit");
    mkdirSync(wit, { recursive: true });
    const links = scratch("links");
    symlinkSync(wit, join(links, "into"));
    symlinkSync(scratch("outside"), join(links, "out"));
    withEnv({ WIT_HOME: join(links, "into") }, () => assert.throws(() => witHome(), /real data folder/));
    withEnv({ WIT_HOME: join(links, "into") }, () => assert.throws(home, /real data folder/));
    assert.throws(() => guarded(join(links, "into", "db", "not-made-yet.db")), /real data folder/, "below the link, not made yet");
    assert.equal(guarded(join(links, "out", "wit")), join(links, "out", "wit"), "a link to somewhere else");
    assert.equal(guarded(join(links, "nowhere", "yet")), join(links, "nowhere", "yet"), "a folder not made yet");
    // A path spelled inside the real folder is refused whatever it links to.
    symlinkSync(scratch("target"), join(account, ".claude", "linked-out"));
    assert.throws(() => guarded(join(account, ".claude", "linked-out", "x")), /real data folder/);
    // The account's home is itself a link (a home on another volume): the folder behind it is the real one.
    const behind = scratch("behind");
    mkdirSync(join(behind, ".claude"));
    symlinkSync(behind, join(links, "account"));
    fakeAccount(join(links, "account"));
    assert.throws(() => guarded(join(behind, ".claude", "wit")), /real data folder/);
    assert.equal(guarded(join(behind, "other")), join(behind, "other"));
  } finally {
    fakeAccount(decoy);
  }
});

// @req PRIV-7
test("a path's real spelling follows links through the nearest folder that exists, and is the path itself when nothing can be read", () => {
  const dir = scratch("spelling");
  mkdirSync(join(dir, "there"));
  symlinkSync(join(dir, "there"), join(dir, "link"));
  assert.equal(realPath(join(dir, "link")), join(dir, "there"));
  assert.equal(realPath(join(dir, "link", "a", "b")), join(dir, "there", "a", "b"));
  assert.equal(realPath(join(dir, "there", "..", "link")), join(dir, "there"), "a relative step is taken first");
  assert.equal(realPath("guard-spelling"), join(realpathSync(process.cwd()), "guard-spelling"), "a relative path, from the current folder");
  const unreadable = () => {
    throw new Error("EACCES");
  };
  assert.equal(realPath("/no/such/a/../b", unreadable), resolve("/no/such/b"));
});

// @req PRIV-4
test("the dashboard and the hooks agree where Wit's home is: WIT_HOME with a leading ~ as the home folder, and unset when empty", () => {
  const HOME = process.env.HOME as string;
  for (const [set, at] of [[undefined, join(HOME, ".claude", "wit")], ["", join(HOME, ".claude", "wit")], ["~", HOME], ["~/x", join(HOME, "x")], ["/abs/wit", "/abs/wit"], ["~other/x", "~other/x"]] as const)
    withEnv({ WIT_HOME: set }, () => assert.deepEqual([witHome(), home()], [at, at], `WIT_HOME=${JSON.stringify(set)}`));
});

// @req PRIV-4
test("the dashboard and the hooks agree where Claude Code's home is too: CLAUDE_CONFIG_DIR with a leading ~ as the home folder, and unset when empty", () => {
  const HOME = process.env.HOME as string;
  for (const [set, at] of [[undefined, join(HOME, ".claude")], ["", join(HOME, ".claude")], ["~", HOME], ["~/c", join(HOME, "c")], ["/abs/claude", "/abs/claude"], ["~other/c", "~other/c"]] as const)
    withEnv({ CLAUDE_CONFIG_DIR: set }, () => assert.deepEqual([claudeHome(), claudeDir()], [at, at], `CLAUDE_CONFIG_DIR=${JSON.stringify(set)}`));
});

// @req PRIV-4
test("the hook timer logs where the dashboard reads its logs: to it too a WIT_HOME that starts with ~ is the home folder, and an empty one is unset", () => {
  const timer = join(PLUGIN, "hooks", "wit-time.sh");
  const HOME = scratch("timer-home"), project = scratch("timer-project"), cwd = scratch("timer-cwd");
  const OLD_LOG_DIR = "MORPHEUS_LOG_DIR"; // @legacy: old variable name
  for (const set of ["~/x", "~", "", undefined, join(HOME, "abs")]) {
    const env: NodeJS.ProcessEnv = { ...process.env, HOME, CLAUDE_PROJECT_DIR: project, WIT_HOME: set };
    for (const k of ["WIT_LOG_DIR", OLD_LOG_DIR]) delete env[k];
    const r = spawnSync("bash", [timer, "true"], { input: "{}", env, cwd, encoding: "utf8", timeout: 20_000 });
    assert.deepEqual([r.status, r.stdout, r.stderr], [0, "", ""]);
    withEnv({ HOME, WIT_HOME: set, WIT_LOG_DIR: undefined, [OLD_LOG_DIR]: undefined }, () => {
      const log = join(logDir(project), "runs.jsonl");
      assert.ok(existsSync(log), `WIT_HOME=${JSON.stringify(set)}: no ${log}`);
      rmSync(log);
    });
  }
  assert.deepEqual(readdirSync(cwd), [], "nothing in a folder named ~ where the hook ran");
});

// @req PRIV-7
test("a Playwright worker and a test file run on its own are tests too, and nothing else is", () => {
  const at = join(real, "wit");
  const refused = () => {
    assert.throws(home, /real data folder/);
    assert.throws(() => witHome(), /real data folder/);
  };
  const hook = "/plugins/wit/dist/hooks/run.js";
  withEnv({ WIT_HOME: at }, () => {
    asProcess({ ctx: "child-v8", script: hook }, refused);
    asProcess({ worker: "0", script: hook }, refused);
    for (const script of ["/p/test/core.test.ts", "/p/test/e2e/smoke.spec.ts", "core.test.ts"]) asProcess({ script }, refused);
    for (const script of [undefined, hook, "/p/src/surfaces/cli.ts", "/p/test/sim/serve.ts", "/p/latest.ts", "/p/test.ts", "/p/a.test.ts.bak"]) asProcess({ script }, () => assert.deepEqual([home(), witHome()], [at, at], String(script)));
  });
});
