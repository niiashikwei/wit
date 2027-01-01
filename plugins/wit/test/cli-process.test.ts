// The CLI as Claude Code and you run it: `node cli.js <command>` as its own process, against a
// throwaway project and home (UI-16, UI-17, UI-22, PRAC-12, BUD-1, SNAP-3, COACH-14, PKG-6, PKG-13,
// PKG-14, IMPR-7). npm test runs the sources; `npm run test:dist` runs the same tests on dist/.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { test } from "node:test";
import { slug } from "../src/core/paths.ts";
import { CLI, launcherLines, PLUGIN, Wit } from "./hooks-helpers.ts";

const PROMPT = "SECRET-PROMPT-TEXT fix the parser test";
const VERSION: string = JSON.parse(readFileSync(join(PLUGIN, ".claude-plugin", "plugin.json"), "utf8")).version;

/** A project with one Claude Code session an hour ago: one prompt and its reply. */
function seeded() {
  const w = new Wit();
  const dir = join(w.env.CLAUDE_CONFIG_DIR!, "projects", slug(w.work));
  mkdirSync(dir, { recursive: true });
  const at = (s: number) => new Date(Date.now() - 3_600_000 + s * 1000).toISOString();
  const b = { sessionId: "c1", cwd: w.work, gitBranch: "main" };
  writeFileSync(
    join(dir, "c1.jsonl"),
    [
      { ...b, type: "user", timestamp: at(0), uuid: "u0", message: { role: "user", content: PROMPT } },
      { ...b, type: "assistant", timestamp: at(5), uuid: "a0", message: { id: "m0", model: "claude-sonnet-4-5", role: "assistant", usage: { input_tokens: 1000, output_tokens: 200 }, content: [{ type: "text", text: "done" }] } },
    ].map((l) => JSON.stringify(l)).join("\n") + "\n",
  );
  // As the commands start it: Node's experimental-SQLite warning off (PKG-14).
  w.env.NODE_OPTIONS = "--disable-warning=ExperimentalWarning";
  const cli = (...args: string[]) => w.run(CLI, [...args, "--project", w.work], { check: false });
  return { w, cli };
}

const env = (w: Wit) => Object.fromEntries(Object.entries(w.env).filter(([k, v]) => v !== undefined && k !== "NODE_OPTIONS")) as Record<string, string>;

/** Exit 0 with nothing on stderr: what a slash command shows Claude is the answer alone. */
const ok = (r: { status: number | null; stdout: string; stderr: string }, what: string) => {
  assert.equal(r.stderr, "", `${what}: stderr`);
  assert.equal(r.status, 0, `${what}: exit`);
  return r.stdout;
};

// @req PKG-13
test("wit --version, the help's first line and the MCP server's reported version are the plugin's version", () => {
  const { w, cli } = seeded();
  assert.equal(ok(cli("--version"), "--version").trim(), VERSION);
  assert.match(ok(cli("help"), "help"), new RegExp(`^wit ${VERSION.replace(/\./g, "\\.")}: `));
  const init = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
  const r = w.run(CLI, ["mcp", "--project", w.work], { stdin: `${init}\n`, check: false });
  assert.equal(JSON.parse(r.stdout.split("\n")[0]!).result.serverInfo.version, VERSION);
});

// @req ROUTE-9 ROUTE-12
test("wit mcp, which starts with each session, brings an installed router's files up to its own and leaves settings.json alone", () => {
  const { w, cli } = seeded();
  const at = (f: string) => join(w.home, "router", f);
  assert.equal(cli("router", "on").status, 0);
  writeFileSync(at("route-prompt.py"), "# an older one\n");
  const settings = join(w.env.CLAUDE_CONFIG_DIR!, "settings.json");
  const entry = JSON.stringify({ hooks: { UserPromptSubmit: [{ hooks: [{ type: "command", command: `python3 "${at("route-prompt.py")}"` }] }] } });
  writeFileSync(settings, entry);
  assert.equal(ok(cli("mcp"), "mcp"), "");
  for (const f of ["route-prompt.py", "rules.json"]) assert.equal(readFileSync(at(f), "utf8"), readFileSync(join(PLUGIN, "router", f), "utf8"), f);
  assert.equal(readFileSync(settings, "utf8"), entry);
});

// @req PKG-14 PKG-6 PKG-15
test("every /wit: command, skill and the MCP server start cli.js through the Node launcher with Node's experimental warning off, and each command run as written answers with nothing on stderr", () => {
  const { w } = seeded();
  const where = [...readdirSync(join(PLUGIN, "commands")).map((f) => join(PLUGIN, "commands", f)), ...readdirSync(join(PLUGIN, "skills")).map((d) => join(PLUGIN, "skills", d, "SKILL.md")), join(PLUGIN, ".mcp.json")].filter(existsSync);
  const lines = where.flatMap((f) => launcherLines(readFileSync(f, "utf8")).filter((l) => l.script === "surfaces/cli.js").map((l) => ({ f: basename(f), flags: l.flags, cmd: l.args })));
  const mcp = JSON.parse(readFileSync(join(PLUGIN, ".mcp.json"), "utf8")).mcpServers.wit.args as string[];
  assert.deepEqual(mcp.slice(0, 3), ["${CLAUDE_PLUGIN_ROOT}/bin/wit-node", "--recheck", "--disable-warning=ExperimentalWarning"], ".mcp.json");
  assert.ok(lines.length >= 10, String(lines.length));
  for (const l of lines) assert.equal(l.flags, "--disable-warning=ExperimentalWarning", `${l.f}: node ${l.flags} cli.js ${l.cmd}`);
  // Serving waits for ever and a scan asks the public registries: every other one runs here, as written.
  const cmds = [...new Set(lines.map((l) => l.cmd))].filter((c) => c && !["serve", "scan"].includes(c));
  assert.ok(cmds.length >= 8, cmds.join(", "));
  // As written: through the launcher, which runs this Node (WIT_NODE), on the CLI the suite tests.
  for (const c of cmds) {
    const r = spawnSync("sh", [join(PLUGIN, "bin", "wit-node"), "--disable-warning=ExperimentalWarning", CLI, ...c.split(" "), ...(c === "audit" ? [w.work] : []), "--project", w.work], { encoding: "utf8", env: { ...env(w), WIT_NODE: process.execPath } });
    ok(r, c);
  }
});

// @req UI-22 COACH-14
test("wit ask prints the overview, the Coach and Discover as one JSON answer; wit prompts gives the Coach its reading", () => {
  const { cli } = seeded();
  const a = JSON.parse(ok(cli("ask", "--range", "7d"), "ask"));
  assert.equal(a.range, "7d");
  // The Coach answers under its tool's name, prompts.
  for (const k of ["overview", "prompts", "discover"]) assert.ok(a[k] && typeof a[k] === "object", k);
  assert.equal(a.overview.kpis.sessions, 1, "the seeded session");
  assert.match(ok(cli("prompts"), "prompts"), /^Calibrating \(1\/10\): a few more prompts and the Coach has a score\./);
});

// @req PRAC-12
test("wit practices lists every practice with its switch; on and off switch one", () => {
  const { cli } = seeded();
  assert.match(ok(cli("practices"), "practices"), /^\[off\] tdd /m);
  ok(cli("practices", "on", "tdd"), "practices on");
  assert.match(ok(cli("practices"), "practices"), /^\[on\] +tdd /m);
  ok(cli("practices", "off", "tdd"), "practices off");
  assert.match(ok(cli("practices"), "practices"), /^\[off\] tdd /m);
});

// @req BUD-1 UI-17
test("wit budget sets dollars over a period and refuses a bad one, keeping the last; targets, compare and discover answer", () => {
  const { cli } = seeded();
  assert.match(ok(cli("budget"), "budget"), /^No budget set: /);
  assert.match(ok(cli("budget", "10", "month"), "budget set"), /^\$0\.00 of \$10\.00 a month spent \(0%\)\./);
  const bad = cli("budget", "nope");
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /^Usage: /);
  assert.match(ok(cli("budget"), "budget"), /of \$10\.00 a month/);
  assert.match(ok(cli("targets"), "targets"), /targets met/);
  assert.match(ok(cli("compare"), "compare"), /^Comparing products needs sessions in two of them in the range\./);
  assert.match(ok(cli("discover"), "discover"), /^Catalog: \d+ listings/);
});

// @req SNAP-3
test("wit export leaves prompt text out unless --with-prompts", () => {
  const { w, cli } = seeded();
  const plain = join(w.home, "plain.html");
  const full = join(w.home, "full.html");
  assert.match(ok(cli("export", "--out", plain), "export"), /without prompt text\./);
  assert.match(ok(cli("export", "--with-prompts", "--out", full), "export --with-prompts"), /with prompt text\./);
  assert.ok(!readFileSync(plain, "utf8").includes("SECRET-PROMPT-TEXT"));
  assert.ok(readFileSync(full, "utf8").includes("SECRET-PROMPT-TEXT"));
});

// @req IMPR-7
test("wit audit audits the folder it is given, by --project or by name, not the one it runs in", () => {
  const { w, cli } = seeded();
  writeFileSync(join(w.work, "CLAUDE.md"), "# rules\n");
  assert.equal(JSON.parse(ok(cli("audit"), "audit --project")).project, basename(w.work));
  assert.equal(JSON.parse(ok(w.run(CLI, ["audit", w.work], { check: false }), "audit <dir>")).project, basename(w.work));
});

