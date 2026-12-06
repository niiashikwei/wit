// Privacy contract (PRIV-1, PRIV-2, PRIV-3).
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { HOOK, PLUGIN, Wit } from "./hooks-helpers.ts";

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
  const allowed = new Set("e ts s p src ph x partial lines big r d f t b a k tok trigger".split(" "));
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

// @req PRIV-2
test("WIT_METRICS=off records nothing", () => {
  const w = new Wit();
  w.env.WIT_METRICS = "off";
  exerciseEverything(w);
  assert.equal(w.rawMetrics(), "");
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
