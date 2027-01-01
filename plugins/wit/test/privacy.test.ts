// Privacy contract (PRIV-1, PRIV-2, PRIV-3, PRIV-4).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { HOOK, PLUGIN, Wit } from "./hooks-helpers.ts";
import { ingest } from "../src/collect/ingest.ts";
import { openStore } from "../src/core/store.ts";
import { slug } from "../src/core/paths.ts";

const SECRETS = ["secret_customer_file", "acme", "abc123", "deploy", "hunter2", "PROMPT-TEXT", "file body"];

function exerciseEverything(w: Wit) {
  w.env.WIT_GUARD = "nudge";
  w.hook("session_start", { session_id: "sess-PROMPT-TEXT", cwd: w.work, prompt: "PROMPT-TEXT" });
  w.read(w.big);
  w.read(w.big, "s1", { offset: 1, limit: 10 });
  w.post("Read", { file_path: w.big, offset: 1, limit: 10 }, "file body hunter2");
  w.post("Bash", { command: "./deploy_acme_prod.sh --token abc123" }, { stdout: "acme hunter2" });
  w.post("mcp__docs__search", { q: "hunter2" }, { result: "acme" });
  w.post("Agent", { subagent_type: "wit:scout", prompt: "PROMPT-TEXT" }, "acme");
  w.hook("pre_compact", { session_id: "s1", trigger: "auto" });
  w.hook("user_prompt", { session_id: "s1", prompt: "PROMPT-TEXT hunter2" });
}

const files = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((f) => join(dir, f))
    .filter((p) => statSync(p).isFile());

// @req PRIV-1
test("no sensitive strings reach anything in the data folder", () => {
  const w = new Wit();
  exerciseEverything(w);
  for (const path of files(w.home)) {
    const data = readFileSync(path, "utf8");
    for (const s of [...SECRETS, w.work]) assert.ok(!data.includes(s), `${s} leaked into ${path}`);
  }
});

// @req PRIV-1
test("metric fields are allowlisted", () => {
  const w = new Wit();
  exerciseEverything(w);
  const allowed = new Set("e ts s p src ph x partial lines big r d f t b a k tok trigger l".split(" "));
  for (const ev of w.events()) for (const k of Object.keys(ev)) assert.ok(allowed.has(k), JSON.stringify(ev));
});

// @req PRIV-1
test("tool names are recorded but not their inputs", () => {
  const w = new Wit();
  w.post("mcp__docs__search", { q: "hunter2" }, { result: "acme" });
  const ev = w.events()[0]!;
  assert.deepEqual([ev.t, ev.b], ["mcp__docs__search", '{"result": "acme"}'.length]);
  assert.ok(!w.rawMetrics().includes("hunter2"));
});

// @req PRIV-1
test("unknown commands are recorded as other", () => {
  const w = new Wit();
  w.post("Bash", { command: "./deploy_acme_prod.sh" }, "x");
  w.post("Bash", { command: "git status" }, "x");
  w.post("Bash", { command: "/usr/bin/git" }, "x");
  w.post("Bash", { command: "   " }, "x");
  assert.deepEqual(
    w.events().filter((e) => e.t === "Bash").map((e) => e.f),
    ["other", "git status", "git", "other"],
  );
});

// @req PRIV-1
test("hashes are salted per machine", () => {
  const w = new Wit();
  w.read(w.big);
  const ph1 = w.events()[0]!.ph;
  const otherHome = `${w.home}-other`;
  w.run(HOOK, ["pre_read"], { stdin: JSON.stringify({ session_id: "s1", tool_input: { file_path: w.big } }), env: { WIT_HOME: otherHome } });
  const ph2 = JSON.parse(readFileSync(join(otherHome, "metrics.jsonl"), "utf8").split("\n")[0]!).ph;
  assert.notEqual(ph1, ph2);
  assert.equal(ph1.length, 12);
});

// @req PRIV-1
test("the salt file is private", () => {
  const w = new Wit();
  w.read(w.big);
  assert.equal(statSync(join(w.home, ".salt")).mode & 0o777, 0o600);
});

/** Waits, without a fixed sleep, until a file exists; fails with the path after `ms`. */
function untilExists(path: string, ms: number) {
  const tick = new Int32Array(new SharedArrayBuffer(4));
  for (const end = Date.now() + ms; !existsSync(path); Atomics.wait(tick, 0, 0, 50)) assert.ok(Date.now() < end, `${path} never appeared`);
}

// @req PRIV-2
test("WIT_METRICS=off records nothing", () => {
  const w = new Wit();
  w.env.WIT_METRICS = "off";
  exerciseEverything(w);
  assert.equal(w.rawMetrics(), "");
});

// @req PRIV-2
test("WIT_METRICS=off with every practice on, through every hook event: only the files Wit needs to work, none holding what happened", () => {
  const w = new Wit();
  w.env.WIT_METRICS = "off";
  mkdirSync(join(w.home, "practices"), { recursive: true });
  writeFileSync(join(w.home, "practices", "state.json"), JSON.stringify(Object.fromEntries(["tdd", "coverage", "pyramid", "solid", "requirements", "research", "plan"].map((id) => [id, { on: true, since: 1 }]))));
  const userHome = files(w.env.HOME!);
  exerciseEverything(w);
  w.hook("pre_bash", { session_id: "s2", cwd: w.work, tool_name: "Bash", tool_input: { command: "cat build.log" } });
  for (const s of ["s1", "s2", "s3"]) w.hook("user_prompt", { session_id: s, cwd: w.work, prompt: "fix the failing test" });
  w.hook("session_end", { session_id: "s1", cwd: w.work });
  w.hook("snapshot", { session_id: "s1", cwd: w.work });
  // session_end hands off to the tuner in a detached process; its last act is writing tuning.json, so
  // wait for that file (not a fixed time) before judging what was written.
  untilExists(join(w.home, "tuning.json"), 60_000);
  const kept = files(w.home).map((p) => p.slice(w.home.length + 1)).sort();
  // The salt (to hash), the tuned settings, each session's guard state and the practice switches.
  for (const f of kept) assert.match(f, /^(\.salt|tuning\.json|state\/[0-9a-f]{12}\.json|practices\/state\.json)$/, `${f} was written with metrics off`);
  for (const f of kept.filter((f) => f.startsWith("state/"))) assert.equal(JSON.parse(readFileSync(join(w.home, f), "utf8")).saved, 0, `${f} counts savings`);
  const tuning = JSON.parse(readFileSync(join(w.home, "tuning.json"), "utf8"));
  assert.ok(!(tuning.history?.length) && !tuning.saved, "tuning.json keeps no history or savings");
  assert.deepEqual(files(w.env.HOME!), userHome, "nothing in the home folder");
  assert.deepEqual(files(w.work).sort(), [w.big, w.small].sort(), "nothing in the project");
});

// @req PRIV-2 ROUTE-9
test("WIT_METRICS=off with the router on: the hook still routes and writes no log line", () => {
  for (const off of ["off", "OFF"]) {
    const w = new Wit();
    mkdirSync(join(w.home, "router"));
    writeFileSync(join(w.home, "router", "enabled"), "");
    const route = (prompt: string) => {
      const env = { ...w.env, WIT_METRICS: off, ROUTER_DISABLE_LLM: "1" };
      const r = spawnSync("python3", [join(PLUGIN, "router", "route-prompt.py")], { input: JSON.stringify({ prompt, session_id: "s1" }), env, encoding: "utf8" });
      assert.deepEqual([r.status, r.stderr], [0, ""]);
      return JSON.parse(r.stdout).hookSpecificOutput.additionalContext as string;
    };
    assert.match(route("!opus redesign the cache layer"), /deep-reasoner subagent \(opus\)/);
    assert.match(route("where is the retry logic for webhooks handled"), /wit:scout subagent \(haiku\)/);
    assert.deepEqual(files(w.home), [join(w.home, "router", "enabled")]);
  }
});

// @req PRIV-3
test("no network modules are imported by the hooks", () => {
  const NETWORK = /^(node:)?(net|dgram|dns|http|https|http2|tls|inspector|worker_threads|undici)(\/|$)/;
  const SLIM = new Set(["node:fs", "node:path", "node:crypto", "node:child_process"]);
  const dir = join(PLUGIN, "src", "hooks");
  const sources = readdirSync(dir).filter((f) => f.endsWith(".ts"));
  assert.ok(sources.length >= 5);
  for (const f of sources) {
    const src = readFileSync(join(dir, f), "utf8");
    const specs = [...src.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map((m) => m[1]!);
    assert.ok(!/\bfetch\s*\(|WebSocket|XMLHttpRequest/.test(src), `${f} uses a network API`);
    for (const spec of specs) {
      assert.ok(!NETWORK.test(spec), `${f} imports ${spec}`);
      // Hooks load fast: only these built-ins and their own modules, never SQLite or the server.
      assert.ok(SLIM.has(spec) || /^\.\/[\w-]+\.ts$/.test(spec), `${f} imports ${spec}`);
    }
  }
});

// @req PRIV-3
test("the hooks start only the tuner, the toolset snapshot and Claude Code's own `claude plugin` commands, in the sources and the built files", () => {
  for (const [dir, ext] of [["src", ".ts"], ["dist", ".js"]] as const) {
    const at = join(PLUGIN, dir, "hooks");
    const users = readdirSync(at).filter((f) => f.endsWith(ext) && /node:child_process/.test(readFileSync(join(at, f), "utf8"))).sort();
    assert.deepEqual(users, ["handlers", "snapshot", "update"].map((f) => f + ext), `${dir}: who starts processes`);
    const calls = users.flatMap((f) => [...readFileSync(join(at, f), "utf8").matchAll(/\b(spawn|spawnSync|spawnChild|execFile|execFileSync|execSync|exec|fork)\(([^;]*?)[,)]/g)].map((m) => `${f}: ${m[1]}(${m[2]!.trim()}`));
    // Node itself (on the tuner, cli.js snapshot or update.js), or the `claude` binary; nothing else.
    for (const c of calls) assert.match(c, /: (spawn|spawnChild)\(process\.execPath|: spawnSync\(claude|: spawn\(\.\.\.args|: spawn\("(check|apply)"/, c);
    const src = (f: string) => readFileSync(join(at, f + ext), "utf8");
    assert.match(src("handlers"), /tuner\$\{extname\(import\.meta\.filename\)\}|tuner\.js/);
    assert.match(src("snapshot"), /"snapshot", "--project"/);
    assert.match(src("update"), /surfaces["'], [`"']update\$\{extname/);
  }
});

// @req PRIV-3
test("at run time no hook, nor the tuner or snapshot they start, reaches for the network: from source and from dist", () => {
  const w = new Wit();
  const log = join(w.home, "net.log");
  w.env.NODE_OPTIONS = `--import=${join(PLUGIN, "test", "no-network.mjs")}`;
  w.env.WIT_NET_LOG = log;
  w.env.WIT_UPDATE_CHECK = "on"; // the update check runs, detached, through `claude plugin`: never Wit's own request
  const t = Date.now();
  for (const runner of [HOOK, join(PLUGIN, "dist", "hooks", "run.js")]) {
    const ask = (e: string, p: Record<string, unknown>) => w.run(runner, [e], { stdin: JSON.stringify(p) });
    ask("session_start", { session_id: "n1", cwd: w.work });
    ask("pre_read", { session_id: "n1", cwd: w.work, tool_name: "Read", tool_input: { file_path: w.big } });
    ask("pre_bash", { session_id: "n1", cwd: w.work, tool_name: "Bash", tool_input: { command: "cat build.log" } });
    ask("post_tool", { session_id: "n1", cwd: w.work, tool_name: "Bash", tool_input: { command: "ls" }, tool_response: { stdout: "a" } });
    ask("pre_compact", { session_id: "n1", trigger: "auto" });
    ask("user_prompt", { session_id: "n1", cwd: w.work, prompt: "fix the failing test" });
    ask("snapshot", { session_id: "n1", cwd: w.work });
    ask("session_end", { session_id: "n1", cwd: w.work, transcript_path: "" });
  }
  // What they start detached, run here in the open so its every call is seen.
  for (const dir of ["src", "dist"]) {
    const ext = dir === "src" ? ".ts" : ".js";
    w.run(join(PLUGIN, dir, "hooks", `tuner${ext}`), ["--session", "n1", "--transcript", "", "--cwd", w.work], { check: false });
    w.run(join(PLUGIN, dir, "surfaces", `cli${ext}`), ["snapshot", "--project", w.work], { check: false });
  }
  assert.ok(Date.now() - t < 120_000);
  let tried = "";
  try { tried = readFileSync(log, "utf8"); } catch { /* none: nothing tried */ }
  assert.equal(tried, "");
});

// @req PRIV-4 COACH-6
test("full prompts live only in the project's own store: never in metrics, logs or hook output", () => {
  const w = new Wit();
  // The hook sees the prompt and keeps only a marker: no text, a hashed session, the size.
  assert.equal(w.hook("user_prompt", { session_id: "sess-PROMPT-TEXT", prompt: "PROMPT-TEXT with a secret sk-abcdefghijklmnop1234" }), null);
  const ev = w.events().at(-1)!;
  assert.deepEqual(Object.keys(ev).sort(), ["b", "e", "l", "s", "ts"]);
  assert.equal(ev.e, "prompt");
  // The store reads it from the transcript, secrets masked.
  const root = join(w.work, "proj");
  const projects = join(w.work, "projects");
  const dir = join(projects, slug(root));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "s.jsonl"), JSON.stringify({ type: "user", sessionId: "s", cwd: root, timestamp: new Date().toISOString(), message: { role: "user", content: "PROMPT-TEXT with a secret sk-abcdefghijklmnop1234" } }) + "\n");
  const dbFile = join(w.home, "stores", "proj.db");
  const db = openStore(dbFile);
  ingest(db, { root, projectsDir: projects, logDirs: [join(w.home, "logs")] });
  const text = (db.prepare("select text from prompts").get() as { text: string }).text;
  assert.equal(text, "PROMPT-TEXT with a secret [key]");
  db.close();
  const holding = files(w.home).filter((p) => readFileSync(p, "utf8").includes("PROMPT-TEXT"));
  assert.ok(holding.length >= 1);
  for (const p of holding) assert.match(p, /\.db(-wal|-shm)?$/, `${p} holds a prompt`);
  assert.ok(!files(w.home).some((p) => readFileSync(p, "utf8").includes("abcdefghijklmnop1234")), "the secret is masked everywhere");
  assert.ok(!w.rawMetrics().includes("PROMPT-TEXT"));
});
