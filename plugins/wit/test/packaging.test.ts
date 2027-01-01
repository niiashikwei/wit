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

// @req PKG-1 PKG-13
test("one version everywhere it lives: the plugin's manifest, package.json, package-lock.json and the CHANGELOG's first section, which is that release with its date", () => {
  const version = load(PLUGIN, ".claude-plugin", "plugin.json").version;
  const lock = load(REPO, "package-lock.json");
  assert.deepEqual([load(REPO, "package.json").version, lock.version, lock.packages[""].version], [version, version, version]);
  const first = readFileSync(join(REPO, "CHANGELOG.md"), "utf8").match(/^## (.+)$/m)?.[1];
  assert.match(first ?? "", new RegExp(`^${version.replace(/\./g, "\\.")} \\(\\d{4}-\\d{2}-\\d{2}\\)$`), "the CHANGELOG opens with this release, dated");
});

// @req UI-35 PKG-1
test("slash commands, skills and the plugin's descriptions name today's tabs, never a removed one", () => {
  // 2.16: Setup is Practices, Discover is Improvements, Flow is Code › Delivery; Quality has been Code › Tests since 2.12.
  const REMOVED = /\b(Discover|Setup|Flow|Quality)\b/;
  const texts: [string, string][] = [
    ...md(join(PLUGIN, "commands")).map((f): [string, string] => [relative(REPO, f), readFileSync(f, "utf8")]),
    ...readdirSync(join(PLUGIN, "skills")).map((d): [string, string] => [`skills/${d}`, readFileSync(join(PLUGIN, "skills", d, "SKILL.md"), "utf8")]),
    ["plugin.json", load(PLUGIN, ".claude-plugin", "plugin.json").description],
    ...load(REPO, ".claude-plugin", "marketplace.json").plugins.map((p: { description: string }): [string, string] => ["marketplace.json", p.description]),
  ];
  for (const [where, text] of texts) assert.doesNotMatch(text, REMOVED, where);
  const dashboard = frontmatter(join(PLUGIN, "commands", "dashboard.md")).description!;
  for (const tab of ["Overview", "Code", "Cost", "Practices", "Coach", "Improvements", "Glossary"]) assert.match(dashboard, new RegExp(`\\b${tab}\\b`), tab);
});

// @req UI-35
test("the server's own words name no removed tab: the glossary, the briefing, improvements' steps, the CLI and every tool's text", () => {
  const REMOVED = /\b(Discover|Setup|Flow|Quality)\b/;
  // What UI-35 leaves as it is: a metric named for what you set up and a target principle (neither names a tab),
  // wit_definitions' old-view aliases and the words that explain them, and wit_discover's description naming its tool.
  const LEFT: [string, RegExp][] = [
    ["core/definitions.ts", /name: "Setup coverage"/],
    ["core/targets.ts", /"Quality"/],
    ["surfaces/api.ts", /as the Quality tab was/],
    ["surfaces/discover.ts", /description: "Discover: /],
  ];
  const src = join(PLUGIN, "src");
  const named = readdirSync(src, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith(".ts"))
    .flatMap((d) => {
      const file = relative(src, join(d.parentPath, d.name));
      return readFileSync(join(d.parentPath, d.name), "utf8")
        .split("\n")
        .map((line, i) => ({ code: line.replace(/\s\/\/\s.*$/, ""), at: `${file}:${i + 1}`, file }))
        .filter(({ code }) => !/^\s*(\/\/|\*|\/\*)/.test(code) && REMOVED.test(code))
        .filter(({ code, file }) => !LEFT.some(([f, ok]) => f === file && ok.test(code)))
        .map(({ at, code }) => `${at} ${code.trim().slice(0, 100)}`);
    });
  assert.deepEqual(named, []);
});

// @req PKG-1 PERF-2 PKG-15
test("every hook command runs the slim built runner with a known handler, through the Node launcher", () => {
  const hooks = load(PLUGIN, "hooks", "hooks.json").hooks;
  let seen = 0;
  for (const groups of Object.values<any[]>(hooks))
    for (const group of groups)
      for (const h of group.hooks) {
        const m = h.command.match(/^sh "\$\{CLAUDE_PLUGIN_ROOT\}\/bin\/wit-node" (?:--recheck )?"\$\{CLAUDE_PLUGIN_ROOT\}\/(\S+?)" (\w+)$/);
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

// @req PKG-2 PKG-15
test("the MCP server, dashboard and commands point at shipped files", () => {
  const server = load(PLUGIN, ".mcp.json").mcpServers.wit;
  assert.equal(server.command, "sh");
  assert.deepEqual([server.args[0], server.args[1], server.args[2], server.args[4]], ["${CLAUDE_PLUGIN_ROOT}/bin/wit-node", "--recheck", "--disable-warning=ExperimentalWarning", "mcp"]);
  assert.ok(statSync(join(PLUGIN, "bin", "wit-node")).mode & 0o111, "the launcher is shipped (and runs as `sh <launcher>` either way)");
  assert.ok(existsSync(server.args[3].replace("${CLAUDE_PLUGIN_ROOT}", PLUGIN)));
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
  assert.ok(readFileSync(join(PLUGIN, "skills", "token-audit", "SKILL.md"), "utf8").includes('${CLAUDE_PLUGIN_ROOT}/dist/surfaces/cli.js" audit'));
  // Nothing the plugin starts names a bare `node`: the PATH's first one may be one Wit can't run (PKG-15).
  // Each as a command line: the MCP server's command and args, hooks.json's commands unescaped, the commands' and skills' text.
  const line = (cmd: string, args: string[]) => [cmd, ...args.map((x) => (x.includes("${") ? `"${x}"` : x))].join(" ");
  const shipped: [string, string][] = [
    [".mcp.json", line(server.command, server.args)],
    ["hooks/hooks.json", readFileSync(join(PLUGIN, "hooks", "hooks.json"), "utf8").replaceAll('\\"', '"')],
    ...[...md(join(PLUGIN, "commands")), ...readdirSync(join(PLUGIN, "skills")).map((d) => join(PLUGIN, "skills", d, "SKILL.md")).filter(existsSync)].map((f): [string, string] => [relative(PLUGIN, f), readFileSync(f, "utf8")]),
  ];
  for (const [f, text] of shipped) {
    assert.doesNotMatch(text, /(^|[\s`"(])node\s+"?\$\{CLAUDE_PLUGIN_ROOT\}/m, `${f} starts a bare node`);
    for (const m of text.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/dist\/[\w/]+\.js/g)) assert.match(text.slice(0, m.index), /sh "\$\{CLAUDE_PLUGIN_ROOT\}\/bin\/wit-node"(?: --[\w=-]+)* "$/, `${f}: ${m[0]} through the launcher`);
  }
});

// @req PKG-15
test("the statusline is set up through the launcher, and the launcher keeps LF line ends on every checkout", () => {
  for (const f of [join(REPO, "README.md"), join(PLUGIN, "src", "surfaces", "statusline.ts")]) {
    const text = readFileSync(f, "utf8");
    assert.doesNotMatch(text, /(^|[\s`"(])node\s+\S*statusline\.js/m, `${relative(REPO, f)} starts the statusline with a bare node`);
    assert.ok(text.includes("sh /path/to/wit/plugins/wit/bin/wit-node /path/to/wit/plugins/wit/dist/surfaces/statusline.js"), `${relative(REPO, f)} starts it through the launcher`);
  }
  // A checkout with core.autocrlf would otherwise end its lines with \r, and sh can't run it.
  assert.match(readFileSync(join(REPO, ".gitattributes"), "utf8"), /^plugins\/wit\/bin\/wit-node text eol=lf$/m);
});

// @req PKG-16
test("every npx command in the README that runs Wit names this repository's package, never a bare name the npm registry would resolve to another project", () => {
  // `npx wit` asks the registry for whatever is published as "wit"; this package is installed from its repository.
  const spec = load(REPO, "package.json").repository.url.replace(/^https:\/\/github\.com\/(.+)\.git$/, "github:$1");
  assert.equal(spec, "github:niiashikwei/wit");
  const lines = readFileSync(join(REPO, "README.md"), "utf8").split("\n");
  const runs = lines.flatMap((line, i) => [...line.matchAll(/\bnpx (?:-\w+ )*([\w@:/-]+)/g)].map((m) => ({ at: `README.md:${i + 1}`, what: m[1]! })));
  assert.ok(runs.filter((r) => r.what === spec).length >= 5, "the README's npx commands are found");
  // The one other npx command runs Playwright, this repository's own dev dependency, in a clone (Development).
  assert.deepEqual(runs.filter((r) => r.what !== spec && r.what !== "playwright"), []);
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
