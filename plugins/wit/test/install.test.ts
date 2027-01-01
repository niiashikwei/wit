// Wit as it is installed, not as the repository runs it: the npm package packed and run alone (PKG-16), and the
// plugin folder copied alone below someone else's package.json, as a marketplace install sits in Claude Code's
// plugin cache (PKG-17). Both run the built dist/, whatever `npm test` or `npm run test:dist` runs elsewhere.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { CLI, launcherLines, PLUGIN, REPO, tempDir, Wit } from "./hooks-helpers.ts";

const VERSION: string = JSON.parse(readFileSync(join(PLUGIN, ".claude-plugin", "plugin.json"), "utf8")).version;
const INITIALIZE = `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } })}\n`;

/** A throwaway home and project, with every variable a child process needs as a string. */
function alone() {
  const w = new Wit();
  const env = Object.fromEntries(Object.entries(w.env).filter(([, v]) => v !== undefined)) as Record<string, string>;
  return { w, env };
}

/** The version the MCP server reports in its answer to `initialize`. */
const served = (stdout: string): string => JSON.parse(stdout.split("\n")[0]!).result.serverInfo.version;

// @req PKG-16 PKG-13
test("the npm package runs alone: packed, unpacked into an empty folder and started with an empty home, wit --version prints the plugin's version, wit report answers, wit mcp answers initialize and wit items list lists Wit's own hooks, skills and agents", () => {
  const { w, env } = alone();
  const tmp = tempDir("wit-pack-");
  // What `npx github:niiashikwei/wit` installs is what `npm pack` packs: package.json's `files`. Offline, its cache and logs in the temp folder.
  const packed = spawnSync("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", tmp], { cwd: REPO, encoding: "utf8", env: { ...env, npm_config_cache: join(tmp, "npm-cache"), npm_config_offline: "true", npm_config_update_notifier: "false" } });
  assert.equal(packed.status, 0, packed.error?.message ?? packed.stderr);
  const tarball = join(tmp, JSON.parse(packed.stdout)[0].filename);
  assert.equal(spawnSync("tar", ["-xzf", tarball, "-C", tmp]).status, 0, "the tarball unpacks");
  // As npx starts it: the file package.json's `bin` names, inside the unpacked package and nowhere near this repository.
  const root = join(tmp, "package");
  const cli = join(root, JSON.parse(readFileSync(join(root, "package.json"), "utf8")).bin.wit);
  const wit = (args: string[], stdin = "") => spawnSync(process.execPath, [cli, ...args, "--project", w.work], { cwd: w.work, input: stdin, encoding: "utf8", env });
  const version = wit(["--version"]);
  assert.equal(version.status, 0, version.stderr);
  assert.equal(version.stdout.trim(), VERSION);
  const report = wit(["report"]);
  assert.equal(report.status, 0, report.stderr);
  assert.match(report.stdout, /^Wit: /);
  const mcp = wit(["mcp"], INITIALIZE);
  assert.equal(mcp.status, 0, mcp.stderr);
  assert.equal(served(mcp.stdout), VERSION);
  // Wit's own hooks, skills and agents are read from the package's folder too, and a missing one is skipped without a
  // word: the package lists the same ones as the plugin's folder in this repository.
  const items = wit(["items", "list"]);
  assert.equal(items.status, 0, items.stderr);
  const here = w.run(CLI, ["items", "list", "--project", w.work]).stdout;
  assert.match(here, /^Wit: [1-9]\d* of [1-9]\d* on$/m);
  assert.equal(items.stdout, here);
});

// @req PKG-17 HOOK-6 PKG-14
test("installed alone below a package.json with no type, every hook, command and the MCP server run as written with nothing on stderr", () => {
  const { w, env } = alone();
  // Someone else's package.json above the plugin cache, with no "type": the one Node would take the module type from.
  const above = join(tempDir("wit-install-"), "above");
  const root = join(above, "cache", "wit");
  mkdirSync(root, { recursive: true });
  writeFileSync(join(above, "package.json"), JSON.stringify({ name: "x" }));
  // What an install runs, and only its tracked files: one never added to git is missing here as it would be there.
  // A real copy, not a link: Node finds the package.json above a file's real path.
  const tracked = spawnSync("git", ["ls-files", "-z", "--", "dist", "bin", "hooks", "commands", "skills", "router", "web", ".mcp.json", ".claude-plugin"], { cwd: PLUGIN, encoding: "utf8" });
  assert.equal(tracked.status, 0, tracked.stderr);
  for (const f of tracked.stdout.split("\0").filter(Boolean)) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    copyFileSync(join(PLUGIN, f), join(root, f));
  }
  // As Claude Code runs each line: through sh, with the plugin's folder in CLAUDE_PLUGIN_ROOT; the launcher runs this Node (WIT_NODE).
  const sh = (line: string, stdin = "") => spawnSync("sh", ["-c", line], { cwd: w.work, input: stdin, encoding: "utf8", env: { ...env, CLAUDE_PLUGIN_ROOT: root, WIT_NODE: process.execPath } });
  const quiet = (r: { status: number | null; stderr: string }, what: string) => {
    assert.equal(r.stderr, "", `${what}: stderr`);
    assert.equal(r.status, 0, `${what}: exit`);
  };

  const hooks: string[] = Object.values<{ hooks: { command: string }[] }[]>(JSON.parse(readFileSync(join(root, "hooks", "hooks.json"), "utf8")).hooks).flatMap((groups) => groups.flatMap((g) => g.hooks.map((h) => h.command)));
  assert.equal(hooks.length, 9);
  for (const line of hooks) {
    const r = sh(line, "{}");
    quiet(r, line);
    // Session start answers with one JSON object (its context for the session); every other hook says nothing.
    if (line.endsWith(" session_start")) assert.equal(Object.prototype.toString.call(JSON.parse(r.stdout)), "[object Object]", line);
    else assert.equal(r.stdout, "", `${line}: stdout`);
  }

  // Each command line the /wit:* commands and the skills give Claude, up to its arguments: `cli.js report`, `update.js auto on`, `tuner.js --dry-run`.
  const texts = [...readdirSync(join(root, "commands")).map((f) => join(root, "commands", f)), ...readdirSync(join(root, "skills")).map((d) => join(root, "skills", d, "SKILL.md"))].filter(existsSync).map((f) => readFileSync(f, "utf8"));
  const lines = new Set(texts.flatMap((t) => launcherLines(t).map((l) => l.line)));
  // Serving waits for ever, a scan and an update check ask the network, and applying an update runs `claude`: every other one runs here.
  const runnable = [...lines].filter((l) => !/ (serve|scan|check|apply)$/.test(l));
  assert.ok(runnable.length >= 11, runnable.join("\n"));
  for (const entry of ["surfaces/cli.js", "surfaces/update.js", "hooks/tuner.js"]) assert.ok(runnable.some((l) => l.includes(`/dist/${entry}"`)), entry);
  for (const line of runnable) quiet(sh(`${line}${line.endsWith(" audit") ? ' "$PWD"' : ""}`), line);

  const server = JSON.parse(readFileSync(join(root, ".mcp.json"), "utf8")).mcpServers.wit as { command: string; args: string[] };
  const mcp = sh([server.command, ...server.args.map((a) => `"${a}"`)].join(" "), INITIALIZE);
  quiet(mcp, ".mcp.json");
  assert.equal(served(mcp.stdout), VERSION);
});
