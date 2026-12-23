// Plugin packaging (PKG-1, PKG-2) and the built hook runner.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { HANDLERS } from "../src/hooks/handlers.ts";
import { DIST_HOOK, PLUGIN, REPO, Wit } from "./hooks-helpers.ts";

const load = (...parts: string[]) => JSON.parse(readFileSync(join(...parts), "utf8"));

function frontmatter(path: string): Record<string, string> {
  const m = readFileSync(path, "utf8").match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(m, `${path} has no frontmatter`);
  return Object.fromEntries(
    m[1]!
      .split("\n")
      .filter((l) => l.includes(":"))
      .map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1)]),
  );
}

const md = (dir: string) => readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => join(dir, f));

// @req PKG-1
test("the manifests are valid and consistent", () => {
  const market = load(REPO, ".claude-plugin", "marketplace.json");
  const plugin = load(PLUGIN, ".claude-plugin", "plugin.json");
  const entry = market.plugins[0];
  assert.equal(entry.name, plugin.name);
  assert.ok(statSync(join(REPO, entry.source)).isDirectory());
  assert.match(plugin.version, /^\d+\.\d+\.\d+$/);
});

// @req PKG-1 PERF-2
test("every hook command runs the slim built runner with a known handler", () => {
  const hooks = load(PLUGIN, "hooks", "hooks.json").hooks;
  let seen = 0;
  for (const groups of Object.values<any[]>(hooks))
    for (const group of groups)
      for (const h of group.hooks) {
        const m = h.command.match(/^node "\$\{CLAUDE_PLUGIN_ROOT\}\/(\S+?)" (\w+)$/);
        assert.ok(m, h.command);
        assert.equal(m[1], "dist/hooks/run.js");
        assert.ok(existsSync(join(PLUGIN, m[1])), m[1]);
        assert.ok(Object.hasOwn(HANDLERS, m[2]), m[2]);
        assert.ok((h.timeout ?? 60) <= 10);
        seen++;
      }
  assert.equal(seen, 9);
});

// @req PKG-1
test("agents have frontmatter and cheaper models", () => {
  const agents = md(join(PLUGIN, "agents"));
  assert.equal(agents.length, 6);
  for (const p of agents) {
    const fm = frontmatter(p);
    assert.ok(fm.name && fm.description, p);
    assert.ok(["haiku", "sonnet"].includes((fm.model ?? "").trim()), p);
  }
  assert.equal(frontmatter(join(PLUGIN, "agents", "scout.md")).model!.trim(), "haiku");
});

// @req PKG-1
test("skills and commands have frontmatter", () => {
  for (const d of readdirSync(join(PLUGIN, "skills"))) {
    const p = join(PLUGIN, "skills", d, "SKILL.md");
    if (!existsSync(p)) continue;
    const fm = frontmatter(p);
    assert.equal(fm.name!.trim(), d);
    assert.ok(fm.description!.length <= 1024);
  }
  for (const p of md(join(PLUGIN, "commands"))) assert.ok("description" in frontmatter(p));
});

// @req PKG-2
test("the MCP server, dashboard and commands point at shipped files", () => {
  const server = load(PLUGIN, ".mcp.json").mcpServers.wit;
  assert.equal(server.command, "node");
  assert.deepEqual([server.args[0], server.args[2]], ["--disable-warning=ExperimentalWarning", "mcp"]);
  assert.ok(existsSync(server.args[1].replace("${CLAUDE_PLUGIN_ROOT}", PLUGIN)));
  assert.ok(existsSync(join(PLUGIN, "web", "dashboard.html")));
  assert.ok(existsSync(join(PLUGIN, "hooks", "wit-time.sh")));
  const tree = (top: string, ext: string) =>
    new Set(
      readdirSync(top, { recursive: true, encoding: "utf8" })
        .filter((f) => f.endsWith(ext))
        .map((f) => relative(top, join(top, f)).slice(0, -ext.length)),
    );
  assert.deepEqual(tree(join(PLUGIN, "dist"), ".js"), tree(join(PLUGIN, "src"), ".ts"), "dist/ has one built file per source, in the same folders");
  for (const name of ["dashboard.md", "process-report.md", "coach.md"])
    assert.ok(readFileSync(join(PLUGIN, "commands", name), "utf8").includes("${CLAUDE_PLUGIN_ROOT}/dist/surfaces/cli.js"));
  assert.ok(readFileSync(join(PLUGIN, "commands", "update.md"), "utf8").includes("${CLAUDE_PLUGIN_ROOT}/dist/surfaces/update.js"));
  assert.ok(readFileSync(join(PLUGIN, "skills", "token-audit", "SKILL.md"), "utf8").includes("${CLAUDE_PLUGIN_ROOT}/dist/surfaces/cli.js audit"));
});

// @req HOOK-1 PKG-2
test("the built runner answers like the sources it's built from", () => {
  const w = new Wit();
  const stdin = JSON.stringify({ session_id: "s1", cwd: w.work });
  const env = { ...w.env } as Record<string, string>;
  const built = spawnSync(process.execPath, [DIST_HOOK, "session_start"], { input: stdin, encoding: "utf8", env });
  assert.equal(built.stderr, "");
  assert.deepEqual(JSON.parse(built.stdout), w.hook("session_start", { session_id: "s1", cwd: w.work }));
});
