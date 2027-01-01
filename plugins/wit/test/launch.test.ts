// How the host starts Wit on a machine whose PATH puts a Node first that can't run it (PKG-15): a
// project that pins an old Node (an .nvmrc, a shell's automatic `nvm use`) put nvm's x86_64-only
// v14.0.0 first, and an Apple-silicon Mac without Rosetta refused it ("EBADARCH ... posix_spawn"),
// so the MCP server failed to connect and every hook failed. Each test builds a throwaway HOME and
// PATH and starts Wit exactly as the plugin's manifests declare it: .mcp.json's command and args with
// no shell, a hook's command through `sh -c`, the environment only PATH and HOME (plus two switches
// that keep Wit from starting background work or asking the network, which take no part in finding Node).
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { DIST_HOOK, PLUGIN, tempDir } from "./hooks-helpers.ts";

/** The header of a 64-bit Mach-O executable for PowerPC: no Mac today runs it (EBADARCH, "Bad CPU type"); elsewhere it is ENOEXEC. */
const FOREIGN = Buffer.from("cffaedfe" + "12000001" + "00000000" + "02000000" + "00".repeat(16), "hex");
const INIT = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "host", version: "1" } } });
const VERSION: string = JSON.parse(readFileSync(join(PLUGIN, ".claude-plugin", "plugin.json"), "utf8")).version;

const put = (path: string, body: string | Buffer, mode = 0o755) => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, body, { mode });
};

/** A shell script standing in for Node: reports `version` when asked and fails at anything else, as v14 fails at Wit. */
const oldNode = (version: string) =>
  `#!/bin/sh\ncase "$*" in *process.versions.node*) printf '%s' '${version}'; exit 0;; esac\necho "SyntaxError: Unexpected token (Node v${version})" >&2\nexit 1\n`;

type Machine = { root: string; home: string; bin: string; project: string; env: Record<string, string> };

/**
 * A machine whose PATH's first `node` is `first` (a file the OS can't execute, or an old Node) and
 * whose only working Node is nvm's, a link to this Node. PATH holds that folder and one with `sh`.
 */
function machine(first: "foreign" | "old", o: { home?: string; sh?: string } = {}): Machine {
  const root = tempDir("wit-launch-");
  const home = join(root, o.home ?? "home");
  const bin = join(home, ".nvm", "versions", "node", "v14.0.0", "bin");
  put(join(bin, "node"), first === "foreign" ? FOREIGN : oldNode("14.0.0"));
  const sys = join(root, "sys");
  mkdirSync(sys);
  symlinkSync(o.sh ?? "/bin/sh", join(sys, "sh"));
  const good = join(home, ".nvm", "versions", "node", `v${process.versions.node}`, "bin");
  mkdirSync(good, { recursive: true });
  symlinkSync(process.execPath, join(good, "node"));
  const project = join(root, "project");
  mkdirSync(project);
  return { root, home, bin, project, env: { PATH: `${bin}:${sys}`, HOME: home, WIT_UPDATE_CHECK: "off", WIT_HISTORY_FILL: "off" } };
}

const fill = (s: string, root: string) => s.replaceAll("${CLAUDE_PLUGIN_ROOT}", root);

/** Starts the MCP server as .mcp.json declares it (no shell), sends initialize, and returns its first reply or why there was none. */
function mcp(m: Machine, root = PLUGIN): Promise<{ reply?: any; error?: string; stderr: string }> {
  const server = JSON.parse(readFileSync(join(PLUGIN, ".mcp.json"), "utf8")).mcpServers.wit;
  return new Promise((resolve) => {
    let out = "";
    let err = "";
    let settled = false;
    let child: ReturnType<typeof spawn> | undefined;
    const done = (r: { reply?: any; error?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child?.kill();
      resolve({ ...r, stderr: err });
    };
    const timer = setTimeout(() => done({ error: "no reply in 30 s" }), 30_000);
    try {
      child = spawn(fill(server.command, root), server.args.map((a: string) => fill(a, root)), { env: m.env, cwd: m.project, stdio: ["pipe", "pipe", "pipe"] });
    } catch (e) {
      return done({ error: String(e) });
    }
    child.on("error", (e) => done({ error: String(e) }));
    child.stdin!.on("error", () => {});
    child.stderr!.on("data", (d) => (err += d));
    child.stdout!.on("data", (d) => {
      out += d;
      const nl = out.indexOf("\n");
      if (nl >= 0) done({ reply: JSON.parse(out.slice(0, nl)) });
    });
    child.on("close", (code) => done({ error: `exited ${code}: ${err.trim()}` }));
    child.stdin!.write(`${INIT}\n`);
  });
}

/** The SessionStart hook's command from hooks.json, run as the host runs it: through `sh -c`. */
function sessionStart(m: Machine, root = PLUGIN) {
  const hooks = JSON.parse(readFileSync(join(PLUGIN, "hooks", "hooks.json"), "utf8")).hooks;
  const command: string = hooks.SessionStart.flatMap((g: { hooks: { command: string }[] }) => g.hooks).find((h: { command: string }) => / session_start$/.test(h.command)).command;
  return spawnSync("sh", ["-c", fill(command, root)], { env: m.env, cwd: m.project, input: JSON.stringify({ session_id: "s1", cwd: m.project }), encoding: "utf8", timeout: 30_000 });
}

/** What the SessionStart hook prints when this Node runs it directly, on a fresh machine of the same shape. */
function sessionStartDirect() {
  const m = machine("old");
  const r = spawnSync(process.execPath, [DIST_HOOK, "session_start"], { env: m.env, cwd: m.project, input: JSON.stringify({ session_id: "s1", cwd: m.project }), encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

/** The MCP server connects, with a valid initialize result. */
async function connects(m: Machine, root = PLUGIN) {
  const r = await mcp(m, root);
  assert.equal(r.error, undefined, `the MCP server didn't connect: ${r.error}`);
  assert.equal(r.reply.id, 1);
  assert.equal(r.reply.result.serverInfo.version, VERSION, "a valid initialize result");
}

/** The SessionStart hook answers as it does when this Node starts it directly. */
function answers(m: Machine, root = PLUGIN) {
  const h = sessionStart(m, root);
  assert.equal(h.stderr, "", "the hook's stderr");
  assert.equal(h.status, 0, "the hook's exit");
  assert.equal(h.stdout, sessionStartDirect(), "the hook's normal output");
}

/** The MCP server connects and the SessionStart hook answers as it does when started directly. */
async function startsWit(m: Machine, root = PLUGIN) {
  await connects(m, root);
  answers(m, root);
}

// @req PKG-15
test("the MCP server connects when the PATH's first node is a file this machine can't execute (EBADARCH)", async () => {
  await connects(machine("foreign"));
});

// @req PKG-15
test("the hooks run when the PATH's first node is a file this machine can't execute (EBADARCH)", () => {
  answers(machine("foreign"));
});

// @req PKG-15
test("the MCP server connects when the PATH's first node is an old Node (v14.0.0) that can't run Wit", async () => {
  await connects(machine("old"));
});

// @req PKG-15
test("the hooks run when the PATH's first node is an old Node (v14.0.0) that can't run Wit", () => {
  answers(machine("old"));
});

// ---- the launcher on its own: sh bin/wit-node <node args…> <script> <args…>

const LAUNCHER = join(PLUGIN, "bin", "wit-node");
const memoOf = (home: string) => join(home, ".claude", "wit", "node-path");

/**
 * A machine with nothing on it: HOME, a folder with `sh` on the PATH, a project, a log every
 * counting Node appends to, and no system folders to look in (WIT_NODE_DIRS is an empty folder),
 * so this Mac's own Node never answers. `wit: true` makes Wit's data home, where the pick is kept.
 */
function bare(o: { home?: string; sh?: string; wit?: boolean } = {}) {
  const root = tempDir("wit-launch-");
  const home = join(root, o.home ?? "home");
  const sys = join(root, "sys");
  mkdirSync(sys, { recursive: true });
  symlinkSync(o.sh ?? "/bin/sh", join(sys, "sh"));
  mkdirSync(join(root, "none"));
  if (o.wit ?? true) mkdirSync(join(home, ".claude", "wit"), { recursive: true });
  const log = join(root, "runs.log");
  writeFileSync(log, "");
  const script = join(root, "hello.js");
  writeFileSync(script, "process.stdout.write(JSON.stringify(process.argv.slice(2)) + (process.execArgv.length ? ' ' + process.execArgv.join(' ') : '')); process.exitCode = Number(process.env.EXIT ?? 0);\n");
  return { root, home, sys, log, script, env: { PATH: sys, HOME: home, WIT_NODE_DIRS: join(root, "none") } as Record<string, string> };
}
type Bare = ReturnType<typeof bare>;

/**
 * A Node that logs each start as "<name> check" (the launcher asking its version) or "<name> run",
 * then runs this Node. Asked, it answers as Node does, its version (`version`, else this Node's) and
 * its own path as `process.execPath`; `self: false` answers the version alone.
 */
function counting(b: Bare, path: string, name: string, version = process.versions.node, self = true) {
  const ask = `printf '%s' '${version}${self ? ` ${path}` : ""}'; exit 0`;
  put(path, `#!/bin/sh\ncase "$*" in *process.versions.node*) echo '${name} check' >> '${b.log}'; ${ask};; esac\necho '${name} run' >> '${b.log}'\nexec '${process.execPath}' "$@"\n`);
  return path;
}

/** Gives `path` the times of `like`, as the launcher gives its pick's to the file that keeps it. */
const sameTime = (path: string, like: string) => {
  const t = statSync(like);
  utimesSync(path, t.atime, t.mtime);
};
const runs = (b: Bare) => readFileSync(b.log, "utf8").split("\n").filter(Boolean);
const reset = (b: Bare) => writeFileSync(b.log, "");
const nvm = (b: Bare, v: string) => join(b.home, ".nvm", "versions", "node", `v${v}`, "bin", "node");

/** Runs the launcher as the manifests do, with the tiny script that prints its arguments. */
function launch(b: Bare, env: Record<string, string> = {}, args = ["a b", "c"]) {
  return spawnSync("sh", [LAUNCHER, b.script, ...args], { env: { ...b.env, ...env }, encoding: "utf8", timeout: 30_000 });
}

const okRun = (r: ReturnType<typeof launch>, args = ["a b", "c"]) => {
  assert.equal(r.stderr, "", "stderr");
  assert.equal(r.status, 0, "exit");
  assert.equal(r.stdout, JSON.stringify(args));
};

// @req PKG-15
test("with no Node that works, the launcher names each one it tried and why on one stderr line, exits 1 and prints nothing", () => {
  const b = bare();
  const first = join(b.root, "project-bin", "node");
  put(first, FOREIGN);
  put(nvm(b, "14.0.0"), oldNode("14.0.0"));
  put(join(b.root, "odd", "node"), `#!/bin/sh\nprintf 'banana'\n`);
  b.env.PATH = `${join(b.root, "project-bin")}:${b.sys}:${join(b.root, "odd")}`;
  const r = launch(b, { WIT_NODE: join(b.root, "missing", "node") });
  assert.equal(r.stdout, "");
  assert.equal(r.status, 1);
  assert.equal(
    r.stderr,
    `Wit needs Node 23.6 or later; tried: ${join(b.root, "missing", "node")} (WIT_NODE: not found), ${first} (can't run), ${join(b.root, "odd", "node")} (can't run), ${nvm(b, "14.0.0")} (v14.0.0 is too old); set WIT_NODE to a working node\n`,
  );
  assert.ok(!existsSync(memoOf(b.home)), "nothing remembered");
  const none = launch(bare());
  assert.deepEqual([none.stdout, none.status, none.stderr], ["", 1, "Wit needs Node 23.6 or later; tried: no node found; set WIT_NODE to a working node\n"]);
});

// @req PKG-15
test("the launcher remembers the Node it picked: later starts run it with no check, even with an old Node first on the PATH", () => {
  const b = bare();
  const a = counting(b, nvm(b, "24.0.0"), "a");
  okRun(launch(b));
  assert.deepEqual(runs(b), ["a check", "a run"], "the first start checks the one it picks");
  assert.equal(readFileSync(memoOf(b.home), "utf8"), `${a}\n`, "the pick is kept in Wit's data home");
  reset(b);
  okRun(launch(b));
  assert.deepEqual(runs(b), ["a run"], "no check");
  const old = counting(b, join(b.root, "project-bin", "node"), "old", "14.0.0");
  b.env.PATH = `${join(old, "..")}:${b.sys}`;
  reset(b);
  okRun(launch(b));
  assert.deepEqual(runs(b), ["a run"], "the PATH's old Node isn't even started");
  assert.deepEqual(readdirSync(join(b.home, ".claude", "wit")), ["node-path"], "written atomically: no temporary file left");
});

// @req PKG-15
test("node flags, arguments, the exit code and stdin pass through the launcher unchanged", () => {
  const b = bare();
  counting(b, nvm(b, "24.0.0"), "a");
  const r = spawnSync("sh", [LAUNCHER, "--disable-warning=ExperimentalWarning", b.script, "x y", "", "*"], { env: { ...b.env, EXIT: "7" }, encoding: "utf8" });
  assert.deepEqual([r.stdout, r.status, r.stderr], [`${JSON.stringify(["x y", "", "*"])} --disable-warning=ExperimentalWarning`, 7, ""]);
  const echo = join(b.root, "echo.js");
  writeFileSync(echo, "process.stdin.pipe(process.stdout);\n");
  const e = spawnSync("sh", [LAUNCHER, echo], { env: b.env, input: "from stdin\n", encoding: "utf8" });
  assert.deepEqual([e.stdout, e.status], ["from stdin\n", 0]);
});

// @req PKG-15
test("a remembered Node that was deleted or broke is replaced, and one that changed since is checked again", () => {
  const b = bare();
  const a = counting(b, nvm(b, "24.0.0"), "a");
  writeFileSync(memoOf(b.home), join(b.root, "gone", "node") + "\n");
  okRun(launch(b));
  assert.equal(readFileSync(memoOf(b.home), "utf8"), `${a}\n`, "deleted: picked again");
  writeFileSync(memoOf(b.home), a); // edited by hand, with no line end: still the pick
  sameTime(memoOf(b.home), a);
  reset(b);
  okRun(launch(b));
  assert.deepEqual(runs(b), ["a run"]);
  // Broke: the remembered file became one this machine can't run (so it's newer than the pick).
  const x = counting(b, join(b.home, "tools", "node"), "x");
  writeFileSync(memoOf(b.home), `${x}\n`);
  const past = new Date(Date.now() - 60_000);
  utimesSync(memoOf(b.home), past, past);
  writeFileSync(x, FOREIGN);
  reset(b);
  okRun(launch(b));
  assert.deepEqual(runs(b), ["a check", "a run"]);
  assert.equal(readFileSync(memoOf(b.home), "utf8"), `${a}\n`, "broke: picked again");
  // Changed but still good (a Homebrew upgrade in place): checked once, kept, then fast again.
  utimesSync(memoOf(b.home), past, past);
  reset(b);
  okRun(launch(b));
  assert.deepEqual(runs(b), ["a check", "a run"]);
  reset(b);
  okRun(launch(b));
  assert.deepEqual(runs(b), ["a run"]);
});

// @req PKG-15
test("a version manager's shim on the PATH is remembered as the Node it ran, so another project's pin can't bring an old Node back", () => {
  const b = bare();
  const good = counting(b, nvm(b, "24.0.0"), "a");
  put(nvm(b, "14.0.0"), oldNode("14.0.0"));
  // The shim (asdf, mise, nodenv, Volta) runs the Node the folder pins in its .nvmrc.
  const shims = join(b.root, "shims");
  put(join(shims, "node"), `#!/bin/sh\nIFS= read -r v < .nvmrc\nexec '${join(b.home, ".nvm", "versions", "node")}'/v"$v"/bin/node "$@"\n`);
  b.env.PATH = `${shims}:${b.sys}`;
  const projectA = join(b.root, "a");
  const projectB = join(b.root, "b");
  put(join(projectA, ".nvmrc"), "24.0.0\n", 0o644);
  put(join(projectB, ".nvmrc"), "14.0.0\n", 0o644);
  const inside = (cwd: string) => spawnSync("sh", [LAUNCHER, b.script, "a b", "c"], { env: b.env, cwd, encoding: "utf8", timeout: 30_000 });
  okRun(inside(projectA));
  reset(b);
  okRun(inside(projectB));
  assert.deepEqual(runs(b), ["a run"], "the project pinning Node 14 still runs the Node that works");
  assert.equal(readFileSync(memoOf(b.home), "utf8"), `${good}\n`, "the Node the shim ran is remembered, not the shim");
});

// @req PKG-15
test("a link to Node that is pointed at an older Node, or a Node replaced by an older file, never runs unchecked", () => {
  const b = bare();
  const a = counting(b, nvm(b, "24.0.0"), "a");
  put(nvm(b, "14.0.0"), oldNode("14.0.0"));
  // A link on the PATH (nvm's current, a Homebrew or `n` link) to Node 24, later pointed at Node 14.
  const links = join(b.root, "links");
  mkdirSync(links);
  symlinkSync(a, join(links, "node"));
  b.env.PATH = `${links}:${b.sys}`;
  okRun(launch(b));
  assert.equal(readFileSync(memoOf(b.home), "utf8"), `${a}\n`, "the file the link reaches is remembered");
  unlinkSync(join(links, "node"));
  symlinkSync(nvm(b, "14.0.0"), join(links, "node"));
  reset(b);
  okRun(launch(b));
  assert.deepEqual(runs(b), ["a run"]);
  // A Node overwritten in place by an older one whose file keeps its build time (`n 14`, a tarball).
  const local = counting(b, join(b.root, "local", "node"), "local");
  b.env.PATH = `${join(local, "..")}:${b.sys}`;
  okRun(launch(b, { WIT_NODE: local }));
  assert.equal(readFileSync(memoOf(b.home), "utf8").split("\n")[0], local);
  writeFileSync(local, oldNode("14.0.0"));
  const built = new Date(Date.now() - 3_600_000);
  utimesSync(local, built, built);
  reset(b);
  okRun(launch(b));
  assert.deepEqual(runs(b), ["a check", "a run"], "checked again: too old, so the next Node that works runs");
  assert.equal(readFileSync(memoOf(b.home), "utf8"), `${a}\n`);
});

// @req PKG-15
test("a Node that answers its version but not its path is run by the path it was found at", () => {
  const b = bare();
  const a = counting(b, nvm(b, "24.0.0"), "a", "24.0.0", false);
  okRun(launch(b));
  assert.deepEqual(runs(b), ["a check", "a run"]);
  assert.equal(readFileSync(memoOf(b.home), "utf8"), `${a}\n`);
  // Found by a relative path (an empty PATH entry), it depends on the folder it starts in: not remembered.
  const c = bare();
  counting(c, join(c.root, "node"), "here", "24.0.0", false);
  const r = spawnSync("sh", [LAUNCHER, c.script, "a b", "c"], { env: { ...c.env, PATH: `${c.sys}::` }, cwd: c.root, encoding: "utf8", timeout: 30_000 });
  okRun(r);
  assert.deepEqual(runs(c), ["here check", "here run"]);
  assert.ok(!existsSync(memoOf(c.home)), "nothing remembered");
});

// @req PKG-15
test("WIT_NODE wins over the remembered Node and the PATH and becomes the remembered one; one that doesn't work is passed over", () => {
  const b = bare();
  counting(b, nvm(b, "24.0.0"), "a");
  okRun(launch(b));
  const chosen = counting(b, join(b.root, "chosen", "node"), "chosen");
  reset(b);
  okRun(launch(b, { WIT_NODE: chosen }));
  assert.deepEqual(runs(b), ["chosen check", "chosen run"]);
  assert.equal(readFileSync(memoOf(b.home), "utf8"), `${chosen}\n${chosen}\n`, "the pick, then the WIT_NODE that chose it");
  reset(b);
  okRun(launch(b, { WIT_NODE: chosen }));
  assert.deepEqual(runs(b), ["chosen run"], "remembered: no check");
  const old = counting(b, join(b.root, "older", "node"), "older", "20.1.0");
  reset(b);
  okRun(launch(b, { WIT_NODE: old }));
  assert.deepEqual(runs(b), ["older check", "chosen check", "chosen run"], "too old: the remembered one runs");
});

// @req PKG-15
test("a WIT_NODE that doesn't work is checked once, not on every start, until it changes; one that is a link is still chosen with no check", () => {
  const b = bare();
  counting(b, nvm(b, "24.0.0"), "a");
  const missing = join(b.root, "later", "node");
  okRun(launch(b, { WIT_NODE: missing }));
  assert.deepEqual(runs(b), ["a check", "a run"]);
  reset(b);
  okRun(launch(b, { WIT_NODE: missing }));
  assert.deepEqual(runs(b), ["a run"], "not found before and still not there: no check");
  counting(b, missing, "later");
  reset(b);
  okRun(launch(b, { WIT_NODE: missing }));
  assert.deepEqual(runs(b), ["later check", "later run"], "there now: chosen");
  const old = counting(b, join(b.root, "older", "node"), "older", "20.1.0");
  reset(b);
  okRun(launch(b, { WIT_NODE: old }));
  assert.deepEqual(runs(b), ["older check", "later check", "later run"]);
  reset(b);
  okRun(launch(b, { WIT_NODE: old }));
  assert.deepEqual(runs(b), ["later run"], "too old before and unchanged: no check, and the pick isn't written again");
  counting(b, old, "older"); // upgraded in place
  const upgraded = new Date(Date.now() + 3_600_000);
  utimesSync(old, upgraded, upgraded);
  reset(b);
  okRun(launch(b, { WIT_NODE: old }));
  assert.deepEqual(runs(b), ["older check", "older run"], "changed since: checked again and chosen");
  // WIT_NODE as a link (Homebrew's /opt/homebrew/bin/node): the Node it reaches runs, with no check later.
  const link = join(b.root, "brew", "node");
  mkdirSync(join(link, ".."));
  symlinkSync(nvm(b, "24.0.0"), link);
  reset(b);
  okRun(launch(b, { WIT_NODE: link }));
  assert.deepEqual(runs(b), ["a check", "a run"]);
  reset(b);
  okRun(launch(b, { WIT_NODE: link }));
  assert.deepEqual(runs(b), ["a run"]);
});

// @req PKG-15
test("installed Nodes are tried newest first by version number, past ones that can't run, are too old or aren't versions", () => {
  const b = bare();
  put(nvm(b, "100.0.0"), FOREIGN);
  counting(b, nvm(b, "23.6.0"), "v23.6.0", "23.6.0");
  counting(b, nvm(b, "23.5.9"), "v23.5.9", "23.5.9");
  counting(b, nvm(b, "9.0.0"), "v9.0.0", "9.0.0");
  const nine = counting(b, join(b.home, ".nvm", "versions", "node", "9.0.0", "bin", "node"), "9.0.0", "9.0.0"); // the same version twice: the first by name is tried
  counting(b, nvm(b, "2a.7.0"), "v2a.7.0", "2a.7.0");
  counting(b, join(b.home, ".nvm", "versions", "node", "default", "bin", "node"), "default");
  okRun(launch(b));
  assert.deepEqual(runs(b), ["v23.6.0 check", "v23.6.0 run"]);
  rmSync(join(nvm(b, "23.6.0"), "..", ".."), { recursive: true });
  rmSync(memoOf(b.home));
  reset(b);
  const r = launch(b);
  assert.equal(r.status, 1);
  assert.equal(r.stderr, `Wit needs Node 23.6 or later; tried: ${nvm(b, "100.0.0")} (can't run), ${nvm(b, "23.5.9")} (v23.5.9 is too old), ${nine} (v9.0.0 is too old), ${nvm(b, "2a.7.0")} (can't run); set WIT_NODE to a working node\n`);
  assert.deepEqual(runs(b), ["v23.5.9 check", "9.0.0 check", "v2a.7.0 check"], "a folder that isn't a version, or a version already tried, is never started");
});

// @req PKG-15
test("the launcher finds Node on the rest of the PATH and under nvm, fnm, Volta, asdf, mise and the system folders", () => {
  const cases: [string, (b: Bare) => { path: string; env?: Record<string, string> }][] = [
    ["a later PATH entry", (b) => ({ path: join(b.root, "later", "node"), env: { PATH: `${b.sys}:${join(b.root, "later")}` } })],
    ["an empty PATH entry (the current folder)", (b) => ({ path: join(b.root, "node"), env: { PATH: `${b.sys}::` } })],
    ["NVM_DIR", (b) => ({ path: join(b.root, "nvm", "versions", "node", "v24.1.0", "bin", "node"), env: { NVM_DIR: join(b.root, "nvm") } })],
    ["fnm's FNM_DIR", (b) => ({ path: join(b.root, "fnm", "node-versions", "v24.1.0", "installation", "bin", "node"), env: { FNM_DIR: join(b.root, "fnm") } })],
    ["fnm on macOS", (b) => ({ path: join(b.home, "Library", "Application Support", "fnm", "node-versions", "v24.1.0", "installation", "bin", "node") })],
    ["fnm on Linux", (b) => ({ path: join(b.home, ".local", "share", "fnm", "node-versions", "v24.1.0", "installation", "bin", "node") })],
    ["fnm's old folder", (b) => ({ path: join(b.home, ".fnm", "node-versions", "v24.1.0", "installation", "bin", "node") })],
    ["Volta", (b) => ({ path: join(b.home, ".volta", "tools", "image", "node", "24.1.0", "bin", "node") })],
    ["VOLTA_HOME", (b) => ({ path: join(b.root, "volta", "tools", "image", "node", "24.1.0", "bin", "node"), env: { VOLTA_HOME: join(b.root, "volta") } })],
    ["asdf", (b) => ({ path: join(b.home, ".asdf", "installs", "nodejs", "24.1.0", "bin", "node") })],
    ["ASDF_DATA_DIR", (b) => ({ path: join(b.root, "asdf", "installs", "nodejs", "24.1.0", "bin", "node"), env: { ASDF_DATA_DIR: join(b.root, "asdf") } })],
    ["mise", (b) => ({ path: join(b.home, ".local", "share", "mise", "installs", "node", "24.1.0", "bin", "node") })],
    ["MISE_DATA_DIR", (b) => ({ path: join(b.root, "mise", "installs", "node", "24.1.0", "bin", "node"), env: { MISE_DATA_DIR: join(b.root, "mise") } })],
    ["XDG_DATA_HOME", (b) => ({ path: join(b.root, "xdg", "mise", "installs", "node", "24.1.0", "bin", "node"), env: { XDG_DATA_HOME: join(b.root, "xdg") } })],
    ["the system folders (WIT_NODE_DIRS)", (b) => ({ path: join(b.root, "brew", "bin", "node"), env: { WIT_NODE_DIRS: `${join(b.root, "none")}:${join(b.root, "brew", "bin")}` } })],
  ];
  for (const [what, where] of cases) {
    const b = bare();
    const { path, env } = where(b);
    counting(b, path, "it");
    const r = spawnSync("sh", [LAUNCHER, b.script, "a b", "c"], { env: { ...b.env, ...env }, cwd: b.root, encoding: "utf8", timeout: 30_000 });
    assert.equal(r.stderr, "", what);
    assert.equal(r.stdout, JSON.stringify(["a b", "c"]), what);
    assert.deepEqual(runs(b), ["it check", "it run"], what);
    if (what.startsWith("an empty PATH entry")) assert.ok(!existsSync(memoOf(b.home)), "the current folder's Node isn't remembered");
    else assert.equal(readFileSync(memoOf(b.home), "utf8"), `${path}\n`, what);
  }
  const text = readFileSync(LAUNCHER, "utf8");
  assert.ok(text.includes("${WIT_NODE_DIRS:-/opt/homebrew/bin:/usr/local/bin:/usr/bin}"), "Homebrew's folders and /usr/bin by default");
});

// @req PKG-15
test("the launcher keeps its pick only in a data home that exists, and in WIT_HOME when that is set", () => {
  const b = bare({ wit: false });
  counting(b, nvm(b, "24.0.0"), "a");
  okRun(launch(b));
  assert.ok(!existsSync(join(b.home, ".claude")), "makes no folder of its own");
  const elsewhere = join(b.root, "wit home");
  mkdirSync(elsewhere);
  okRun(launch(b, { WIT_HOME: elsewhere }));
  assert.equal(readFileSync(join(elsewhere, "node-path"), "utf8"), `${nvm(b, "24.0.0")}\n`);
  const locked = join(b.root, "locked");
  mkdirSync(locked, { mode: 0o555 });
  okRun(launch(b, { WIT_HOME: locked }));
  assert.deepEqual(readdirSync(locked), [], "a data home it can't write: runs, remembers nothing");
  const odd = join(b.root, "odd home");
  mkdirSync(odd);
  mkdirSync(join(odd, "node-path"), { mode: 0o555 }); // a folder where the pick would go, that it can't write into
  okRun(launch(b, { WIT_HOME: odd }));
  assert.deepEqual(readdirSync(odd), ["node-path"], "a pick it can't put in place: its temporary file is removed");
});

// @req PKG-15 PRIV-4
test("to the launcher too a WIT_HOME that starts with ~ is the home folder, and an empty one is unset: its pick is kept where Wit's data is", () => {
  const b = bare();
  const a = counting(b, nvm(b, "24.0.0"), "a");
  const cwd = join(b.root, "project");
  mkdirSync(cwd);
  mkdirSync(join(b.home, "wit data"));
  const kept = (set: string, dir: string) => {
    const r = spawnSync("sh", [LAUNCHER, b.script, "a b", "c"], { env: { ...b.env, WIT_HOME: set }, cwd, encoding: "utf8", timeout: 30_000 });
    okRun(r);
    assert.equal(readFileSync(join(dir, "node-path"), "utf8"), `${a}\n`, `WIT_HOME=${JSON.stringify(set)}`);
    unlinkSync(join(dir, "node-path"));
  };
  kept("~/wit data", join(b.home, "wit data"));
  kept("~", b.home);
  kept("", join(b.home, ".claude", "wit"));
  assert.deepEqual(readdirSync(cwd), [], "nothing in a folder named ~ where it was started");
  // Only a leading ~ or ~/ is the home folder: ~name is a folder of that name, as written.
  mkdirSync(join(cwd, "~other"));
  kept("~other", join(cwd, "~other"));
});

// @req PKG-15
test("Wit starts with spaces in HOME and in the plugin's folder", async () => {
  const m = machine("foreign", { home: "my home" });
  const root = join(m.root, "plugin root");
  symlinkSync(PLUGIN, root);
  await startsWit(m, root);
});

// @req PKG-15
test("the launcher is POSIX sh: it parses and runs under dash as under this machine's sh", async (t) => {
  const text = readFileSync(LAUNCHER, "utf8");
  assert.ok(text.startsWith("#!/bin/sh\n"));
  for (const bashism of ["[[", "local ", "function ", "<<<", "${!", "$'", " == ", "pipefail", "declare ", "source "]) assert.ok(!text.includes(bashism), bashism);
  assert.equal(spawnSync("/bin/sh", ["-n", LAUNCHER]).status, 0);
  if (!existsSync("/bin/dash")) return t.skip("dash is not installed here");
  assert.equal(spawnSync("/bin/dash", ["-n", LAUNCHER]).status, 0);
  await startsWit(machine("foreign", { sh: "/bin/dash" }));
  await startsWit(machine("old", { sh: "/bin/dash" }));
  const b = bare({ sh: "/bin/dash" });
  const r = launch(b);
  assert.deepEqual([r.stdout, r.status, r.stderr], ["", 1, "Wit needs Node 23.6 or later; tried: no node found; set WIT_NODE to a working node\n"]);
  counting(b, nvm(b, "24.0.0"), "a");
  const kept = launch(b);
  assert.deepEqual([kept.status, kept.stderr, runs(b)], [1, r.stderr, []], "the failure kept");
  okRun(spawnSync("sh", [LAUNCHER, "--recheck", b.script, "a b", "c"], { env: b.env, encoding: "utf8" }));
  reset(b);
  okRun(launch(b));
  assert.deepEqual(runs(b), ["a run"]);
  // A WIT_NODE link that still reaches the remembered Node, and a project-local Node, under dash too.
  const link = join(b.root, "brew", "node");
  mkdirSync(join(link, ".."));
  symlinkSync(nvm(b, "24.0.0"), link);
  okRun(launch(b, { WIT_NODE: link }));
  reset(b);
  okRun(launch(b, { WIT_NODE: link }));
  assert.deepEqual(runs(b), ["a run"]);
  rmSync(memoOf(b.home));
  const project = join(b.root, "proj");
  counting(b, join(project, "bin", "node"), "local");
  okRun(spawnSync("sh", [LAUNCHER, b.script, "a b", "c"], { env: { ...b.env, PATH: `${join(project, "bin")}:${b.sys}` }, cwd: project, encoding: "utf8" }));
  assert.ok(!existsSync(memoOf(b.home)), "the project's own Node isn't remembered");
});

// ---- review 2: the starts that check again, links, project-local Nodes and a cached failure

const failedOf = (home: string) => join(home, ".claude", "wit", "node-failed");
const rejectedOf = (home: string) => join(home, ".claude", "wit", "node-rejected");
/** A start as the MCP server and the SessionStart hook make it: `--recheck` first. */
const recheck = (b: Bare, env: Record<string, string> = {}, o: { cwd?: string } = {}) =>
  spawnSync("sh", [LAUNCHER, "--recheck", b.script, "a b", "c"], { env: { ...b.env, ...env }, cwd: o.cwd, encoding: "utf8", timeout: 30_000 });
/** A Node whose file is unchanged but no longer runs (Rosetta removed, an x86_64 Node after a move to Apple silicon, a broken dylib): it logs the attempt and fails as the OS does. */
const stopped = (b: Bare, path: string, name: string) => {
  put(path, `#!/bin/sh\ncase "$*" in *process.versions.node*) echo '${name} check' >> '${b.log}';; *) echo '${name} run' >> '${b.log}';; esac\necho 'Bad CPU type in executable' >&2\nexit 126\n`);
  return path;
};

// @req PKG-15
test("the MCP server and the SessionStart hook start with --recheck; every other hook keeps the fast path", () => {
  const server = JSON.parse(readFileSync(join(PLUGIN, ".mcp.json"), "utf8")).mcpServers.wit;
  assert.deepEqual(server.args.slice(0, 2), ["${CLAUDE_PLUGIN_ROOT}/bin/wit-node", "--recheck"]);
  const hooks = JSON.parse(readFileSync(join(PLUGIN, "hooks", "hooks.json"), "utf8")).hooks;
  const commands: string[] = Object.values(hooks).flatMap((groups) => (groups as { hooks: { command: string }[] }[]).flatMap((g) => g.hooks.map((h) => h.command)));
  const rechecking = commands.filter((c) => c.includes(" --recheck "));
  assert.deepEqual(rechecking, ['sh "${CLAUDE_PLUGIN_ROOT}/bin/wit-node" --recheck "${CLAUDE_PLUGIN_ROOT}/dist/hooks/run.js" session_start']);
});

// @req PKG-15
test("a remembered Node that no longer runs, its file unchanged, is replaced at the next --recheck start, while a hot hook's start stays fork-free", () => {
  const b = bare();
  const a = counting(b, nvm(b, "24.0.0"), "a");
  const x = stopped(b, join(b.home, "x86", "node"), "x");
  writeFileSync(memoOf(b.home), `${x}\n`);
  sameTime(memoOf(b.home), x);
  const hot = launch(b);
  assert.deepEqual([hot.status, runs(b)], [126, ["x run"]], "a hot start runs the remembered Node with no check, and fails as it does");
  reset(b);
  okRun(recheck(b));
  assert.deepEqual(runs(b), ["x check", "a check", "a run"], "--recheck checks the remembered Node and picks again");
  assert.equal(readFileSync(memoOf(b.home), "utf8"), `${a}\n`);
  reset(b);
  okRun(launch(b));
  assert.deepEqual(runs(b), ["a run"], "fast again");
  reset(b);
  okRun(recheck(b));
  assert.deepEqual(runs(b), ["a check", "a run"], "a remembered Node that works is checked once and kept");
  assert.equal(readFileSync(memoOf(b.home), "utf8"), `${a}\n`);
  // --recheck clears node-rejected: a WIT_NODE found too old is checked again.
  const old = counting(b, join(b.root, "older", "node"), "older", "20.1.0");
  okRun(launch(b, { WIT_NODE: old }));
  assert.ok(existsSync(rejectedOf(b.home)));
  reset(b);
  okRun(launch(b, { WIT_NODE: old }));
  assert.deepEqual(runs(b), ["a run"]);
  reset(b);
  okRun(recheck(b, { WIT_NODE: old }));
  assert.deepEqual(runs(b), ["older check", "a check", "a run"], "checked again at --recheck");
  okRun(recheck(b));
  assert.ok(!existsSync(rejectedOf(b.home)), "cleared, and not written again with no WIT_NODE");
  // Only a leading --recheck is the launcher's: later it is the script's own argument.
  const r = spawnSync("sh", [LAUNCHER, b.script, "--recheck"], { env: b.env, encoding: "utf8" });
  assert.equal(r.stdout, JSON.stringify(["--recheck"]));
});

// @req PKG-15
test("Wit starts as the manifests declare it when the remembered Node no longer runs and its file is unchanged", async () => {
  const m = machine("foreign");
  const data = join(m.home, ".claude", "wit");
  mkdirSync(data, { recursive: true });
  const x86 = join(m.root, "x86", "node");
  put(x86, FOREIGN);
  const remember = () => {
    writeFileSync(join(data, "node-path"), `${x86}\n`);
    sameTime(join(data, "node-path"), x86);
  };
  remember();
  await connects(m);
  remember();
  answers(m);
});

// @req PKG-15
test("a WIT_NODE link pointed at another Node, while the old one is still there, runs the new one", () => {
  const b = bare();
  const a = counting(b, nvm(b, "24.0.0"), "a");
  const c = counting(b, nvm(b, "25.0.0"), "c");
  const link = join(b.root, "brew", "node");
  mkdirSync(join(link, ".."));
  symlinkSync(a, link);
  okRun(launch(b, { WIT_NODE: link }));
  reset(b);
  okRun(launch(b, { WIT_NODE: link }));
  assert.deepEqual(runs(b), ["a run"]);
  unlinkSync(link);
  symlinkSync(c, link); // `brew upgrade` repoints the link, and the old keg stays until cleanup
  reset(b);
  okRun(launch(b, { WIT_NODE: link }));
  assert.deepEqual(runs(b), ["c check", "c run"]);
  assert.equal(readFileSync(memoOf(b.home), "utf8"), `${c}\n${link}\n`);
  reset(b);
  okRun(launch(b, { WIT_NODE: link }));
  assert.deepEqual(runs(b), ["c run"], "then fast again");
});

// @req PKG-15
test("a Node found on a project-local PATH entry runs for that start but is never remembered", () => {
  const b = bare();
  const project = join(b.root, "proj");
  const local = counting(b, join(project, "node_modules", ".bin", "node"), "local");
  const inside = (env: Record<string, string>, cwd: string) => spawnSync("sh", [LAUNCHER, b.script, "a b", "c"], { env: { ...b.env, ...env }, cwd, encoding: "utf8", timeout: 30_000 });
  const path = { PATH: `${join(local, "..")}:${b.sys}` };
  for (const [what, env, cwd] of [
    ["under the folder it starts in", path, project],
    ["under the folder it starts in, given with a trailing /", path, `${project}/`],
    ["under CLAUDE_PROJECT_DIR", { ...path, CLAUDE_PROJECT_DIR: project }, b.root],
    ["a relative entry", { PATH: `node_modules/.bin:${b.sys}` }, project],
  ] as const) {
    reset(b);
    okRun(inside(env, cwd));
    assert.deepEqual(runs(b), ["local check", "local run"], what);
    assert.ok(!existsSync(memoOf(b.home)), `${what}: not remembered`);
  }
  // HOME, a folder above it, or /, is no project: a Node under it is remembered (nvm's, ~/.local/bin).
  const mine = counting(b, join(b.home, ".local", "bin", "node"), "mine");
  for (const [env, cwd] of [[{}, b.home], [{ CLAUDE_PROJECT_DIR: "/" }, "/"], [{ CLAUDE_PROJECT_DIR: b.root }, b.root]] as const) {
    rmSync(memoOf(b.home), { force: true });
    okRun(inside({ PATH: `${join(mine, "..")}:${b.sys}`, ...env }, cwd));
    assert.equal(readFileSync(memoOf(b.home), "utf8"), `${mine}\n`, cwd);
  }
});

// @req PKG-15
test("with no Node that works, the failure is kept for 60 s: hot starts exit 1 with the same message and no check, and --recheck looks again", () => {
  const b = bare();
  counting(b, nvm(b, "14.0.0"), "old", "14.0.0");
  const message = `Wit needs Node 23.6 or later; tried: ${nvm(b, "14.0.0")} (v14.0.0 is too old); set WIT_NODE to a working node\n`;
  const fails = (r: ReturnType<typeof launch>, checks: string[], what: string) => {
    assert.deepEqual([r.stdout, r.status], ["", 1], what);
    assert.deepEqual(runs(b), checks, what);
    reset(b);
    return r.stderr;
  };
  assert.equal(fails(launch(b), ["old check"], "the first start checks"), message);
  assert.equal(fails(launch(b), [], "kept: no check"), message);
  assert.equal(fails(recheck(b), ["old check"], "--recheck looks again"), message);
  assert.match(fails(launch(b, { WIT_NODE: join(b.root, "nope") }), ["old check"], "another WIT_NODE looks again"), /WIT_NODE: not found/);
  fails(launch(b, { PATH: `${b.sys}:${join(b.root, "none")}` }), ["old check"], "another PATH looks again");
  fails(launch(b), ["old check"], "kept for the last one only");
  // Older than 60 s (or written in the future, a clock set back): looked again.
  const age = (s: number) => {
    const [, ...rest] = readFileSync(failedOf(b.home), "utf8").split("\n");
    writeFileSync(failedOf(b.home), [String(Math.floor(Date.now() / 1000) + s), ...rest].join("\n"));
  };
  age(-61);
  fails(launch(b), ["old check"], "expired");
  age(+30);
  fails(launch(b), ["old check"], "from the future");
  writeFileSync(failedOf(b.home), "garbled\n");
  fails(launch(b), ["old check"], "unreadable");
  // A Node installed meanwhile: a --recheck start finds it and the failure is gone.
  const a = counting(b, nvm(b, "24.0.0"), "a");
  okRun(recheck(b));
  assert.ok(!existsSync(failedOf(b.home)));
  assert.equal(readFileSync(memoOf(b.home), "utf8"), `${a}\n`);
  // No data home: nothing kept, every start looks.
  const c = bare({ wit: false });
  counting(c, nvm(c, "14.0.0"), "old", "14.0.0");
  launch(c);
  launch(c);
  assert.deepEqual(runs(c), ["old check", "old check"]);
});

// ---- review 3: a recheck that remembers nothing new, a WIT_NODE linked to a shim, a `date` that fails

// @req PKG-15
test("a --recheck that finds the remembered Node broken and picks the project's own Node forgets the broken one, so hot starts reach the new pick", () => {
  const b = bare();
  const x = stopped(b, join(b.home, "x86", "node"), "x");
  writeFileSync(memoOf(b.home), `${x}\n`);
  sameTime(memoOf(b.home), x);
  const project = join(b.root, "proj");
  counting(b, join(project, "bin", "node"), "local");
  const local = { PATH: `${join(project, "bin")}:${b.sys}` };
  okRun(recheck(b, local, { cwd: project }));
  assert.deepEqual(runs(b), ["x check", "local check", "local run"]);
  assert.ok(!existsSync(memoOf(b.home)), "the broken Node is forgotten");
  reset(b);
  okRun(spawnSync("sh", [LAUNCHER, b.script, "a b", "c"], { env: { ...b.env, ...local }, cwd: project, encoding: "utf8", timeout: 30_000 }));
  assert.deepEqual(runs(b), ["local check", "local run"], "a hot start no longer runs the broken Node");
});

// @req PKG-15
test("a --recheck that finds the remembered Node broken and no Node that works forgets the broken one, so hot starts repeat the kept failure with no check", () => {
  const c = bare();
  const y = stopped(c, join(c.home, "x86", "node"), "y");
  writeFileSync(memoOf(c.home), `${y}\n`);
  sameTime(memoOf(c.home), y);
  const message = `Wit needs Node 23.6 or later; tried: ${y} (can't run); set WIT_NODE to a working node\n`;
  const r = recheck(c);
  assert.deepEqual([r.stdout, r.status, r.stderr, runs(c)], ["", 1, message, ["y check"]]);
  assert.ok(!existsSync(memoOf(c.home)), "the broken Node is forgotten");
  assert.ok(existsSync(failedOf(c.home)), "the failure is kept");
  reset(c);
  const hot = launch(c);
  assert.deepEqual([hot.stdout, hot.status, hot.stderr, runs(c)], ["", 1, message, []], "the kept failure, with no check and no broken Node run");
});

// @req PKG-15
test("a WIT_NODE that is a link to a shim or wrapper script is remembered, with no check on later starts", () => {
  const b = bare();
  const a = counting(b, nvm(b, "24.0.0"), "a");
  // Volta's and mise's shims are links to a program that runs the Node the folder pins.
  const shim = join(b.root, "volta", "volta-shim");
  put(shim, `#!/bin/sh\nexec '${a}' "$@"\n`);
  const link = join(b.root, "volta", "bin", "node");
  mkdirSync(join(link, ".."));
  symlinkSync(shim, link);
  okRun(launch(b, { WIT_NODE: link }));
  assert.deepEqual(runs(b), ["a check", "a run"]);
  const memo = statSync(memoOf(b.home));
  reset(b);
  okRun(launch(b, { WIT_NODE: link }));
  assert.deepEqual(runs(b), ["a run"], "no check on a later start");
  assert.equal(statSync(memoOf(b.home)).ino, memo.ino, "and the pick isn't written again");
  // A wrapper script that isn't a link: the same.
  rmSync(memoOf(b.home));
  okRun(launch(b, { WIT_NODE: shim }));
  reset(b);
  okRun(launch(b, { WIT_NODE: shim }));
  assert.deepEqual(runs(b), ["a run"]);
});

// @req PKG-15
test("a WIT_NODE that reaches its Node through a folder link (Homebrew's opt/node) is checked again once that link points at another Node", () => {
  const b = bare();
  const a = counting(b, nvm(b, "24.0.0"), "a");
  const c = counting(b, nvm(b, "25.0.0"), "c");
  const opt = join(b.root, "brew", "opt", "node");
  mkdirSync(join(opt, ".."), { recursive: true });
  symlinkSync(join(a, "..", ".."), opt);
  const through = join(opt, "bin", "node");
  reset(b);
  okRun(launch(b, { WIT_NODE: through }));
  assert.deepEqual(runs(b), ["a check", "a run"]);
  reset(b);
  okRun(launch(b, { WIT_NODE: through }));
  assert.deepEqual(runs(b), ["a run"]);
  unlinkSync(opt);
  symlinkSync(join(c, "..", ".."), opt); // `brew upgrade`, the old keg still there
  reset(b);
  okRun(launch(b, { WIT_NODE: through }));
  assert.deepEqual(runs(b), ["c check", "c run"], "the folder link points elsewhere: checked again");
});

// @req PKG-15
test("with a `date` that fails or prints no number, no failure is kept and a kept one isn't trusted", () => {
  for (const [what, body] of [
    ["fails", "exit 1"],
    ["prints no number", "echo soon"],
  ] as const) {
    const b = bare();
    counting(b, nvm(b, "14.0.0"), "old", "14.0.0");
    put(join(b.root, "fake", "date"), `#!/bin/sh\n${body}\n`);
    const env = { PATH: `${join(b.root, "fake")}:${b.sys}` };
    const message = `Wit needs Node 23.6 or later; tried: ${nvm(b, "14.0.0")} (v14.0.0 is too old); set WIT_NODE to a working node\n`;
    const r = launch(b, env);
    assert.deepEqual([r.status, r.stderr, runs(b)], [1, message, ["old check"]], what);
    assert.ok(!existsSync(failedOf(b.home)), `${what}: nothing kept`);
    writeFileSync(failedOf(b.home), `${Math.floor(Date.now() / 1000)}\n\n${env.PATH}\nkept message\n`);
    reset(b);
    const again = launch(b, env);
    assert.deepEqual([again.status, again.stderr, runs(b)], [1, message, ["old check"]], `${what}: a kept failure isn't trusted`);
  }
});
