// The item switches' edges (PRAC-23..PRAC-26): odd settings shapes, plugin scopes, exact ids, where a
// stashed hook goes back, the stash's and history's exact text and the CLI line's columns.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { emptyState } from "../src/improve/actions.ts";
import { type Item, itemsReport, itemsSummary, STASH, toggleItem } from "../src/surfaces/items.ts";

const NOW = Date.UTC(2026, 11, 10, 12);
const tmp = () => realpathSync(mkdtempSync(join(tmpdir(), "wit-items-edges-")));
const put = (file: string, text: string) => {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, text);
};
const js = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
const cmd = (command: string) => ({ type: "command", command });
const read = (f: string) => readFileSync(f, "utf8");

/** An empty project, home folder and Wit plugin folder. */
function bare() {
  const base = tmp();
  return { root: join(base, "proj"), home: join(base, "home", ".claude"), wit: join(base, "wit") };
}
type F = ReturnType<typeof bare>;
const items = (f: F): Item[] => itemsReport(f.root, f.home, f.wit).groups.flatMap((g) => g.kinds.flatMap((k) => k.items));
const named = (f: F, name: string) => items(f).filter((i) => i.name === name);
const one = (f: F, name: string) => {
  const [it, ...more] = named(f, name);
  assert.ok(it && !more.length, `exactly one ${name}`);
  return it!;
};
const ctx = (f: F, state = emptyState()) => ({ root: f.root, home: f.home, now: NOW, state, witRoot: f.wit });
const plugin = (f: F, dir: string, name: string) => {
  const p = join(f.home, "plugins", "cache", "mkt", dir);
  put(join(p, ".claude-plugin", "plugin.json"), JSON.stringify({ name }));
  put(join(p, "skills", "s", "SKILL.md"), "# s\n");
  return p;
};
const sha12 = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 12);

// @req PRAC-24
test("settings that are null, hooks that are null, and deny rules for other tools or not rules at all, leave every item on", () => {
  const f = bare();
  const settings = join(f.root, ".claude", "settings.json");
  put(join(f.root, ".claude", "skills", "tidy", "SKILL.md"), "# tidy\n");
  put(settings, "null");
  assert.equal(one(f, "tidy").on, true, "a settings file holding null reads as none");
  put(settings, js({ hooks: null }));
  assert.equal(one(f, "tidy").on, true, "hooks: null reads as no hooks");
  put(settings, js({ permissions: { deny: ["Bash", "mcp__a-b", "Read(./secret)"] } }));
  assert.equal(one(f, "tidy").on, true, "a bare Bash rule or a rule Wit can't parse doesn't turn a skill off");
  put(settings, js({ permissions: { deny: ["mcp__a-b", "Skill(tidy)"] } }));
  assert.equal(one(f, "tidy").on, false, "an unparsable rule beside the skill's own doesn't hide it");
});

// @req PRAC-23
test("a skill folder and a command file of the same name are one skill, the folder's", () => {
  const f = bare();
  put(join(f.root, ".claude", "skills", "tidy", "SKILL.md"), "# tidy\n");
  put(join(f.root, ".claude", "commands", "tidy.md"), "Tidy.\n");
  put(join(f.root, ".claude", "commands", "solo.md"), "Solo.\n");
  assert.equal(one(f, "tidy").file, join(".claude", "skills", "tidy", "SKILL.md"));
  assert.equal(one(f, "solo").file, join(".claude", "commands", "solo.md"));
  assert.deepEqual(items(f).map((i) => i.name).sort(), ["solo", "tidy"]);
  // Every command file is its own skill, whatever names sort before it.
  for (const c of ["aab", "ab-", "ab"]) put(join(f.root, ".claude", "commands", `${c}.md`), `${c}\n`);
  assert.deepEqual(items(f).map((i) => i.name).sort(), ["aab", "ab", "ab-", "solo", "tidy"]);
});

// @req PRAC-23 PRAC-24
test("a plugin installed for this project (project or local scope, this project's path) is the project's; any other is the home folder's", () => {
  const f = bare();
  const other = join(f.root, "..", "other");
  const entry = (dir: string, scope: string, projectPath: string) => [{ scope, projectPath, installPath: plugin(f, dir, dir) }];
  put(join(f.home, "plugins", "installed_plugins.json"), JSON.stringify({
    version: 2,
    plugins: {
      "pp@mkt": entry("pp", "project", f.root),
      "lp@mkt": entry("lp", "local", f.root),
      "op@mkt": entry("op", "project", other),
      "ol@mkt": entry("ol", "local", other),
      "up@mkt": entry("up", "user", f.root),
    },
  }));
  put(join(f.root, ".claude", "settings.json"), js({ enabledPlugins: {} }));
  const groupOf = (name: string) => one(f, `${name}:s`).group;
  assert.deepEqual(["pp", "lp", "op", "ol", "up"].map(groupOf), ["project", "project", "home", "home", "home"]);
});

// @req PRAC-24
test("enabledPlugins that isn't an object is ignored: it enables nothing for the project", () => {
  const f = bare();
  put(join(f.home, "plugins", "installed_plugins.json"), JSON.stringify({ version: 2, plugins: { "0": [{ scope: "user", installPath: plugin(f, "zero", "zero") }] } }));
  put(join(f.root, ".claude", "settings.json"), js({ enabledPlugins: "x" }));
  assert.equal(one(f, "zero:s").group, "home");
});

// @req PRAC-24
test("a plugin found by its folder (no install list) is off only when enabledPlugins turns off a key of its own name", () => {
  const f = bare();
  plugin(f, "fp", "fp");
  const user = join(f.home, "settings.json");
  put(user, js({ enabledPlugins: { "other@mkt": true, "fp@mkt": false } }));
  const off = one(f, "fp:s");
  assert.deepEqual([off.on, off.group], [false, "home"], "fp@mkt: false turns fp off, whatever comes before it");
  put(user, js({ enabledPlugins: { "mkt@fp": false } }));
  assert.equal(one(f, "fp:s").on, true, "the name is before the @, not after it");
  put(user, js({ enabledPlugins: { undefined: false } }));
  assert.equal(one(f, "fp:s").on, true, "a key that names no plugin turns none off");
});

// @req PRAC-24
test("ids are the kind, the group and the first 12 hex of sha256 of where it is defined, relative to its group's folder; a repeat adds #1", () => {
  const f = bare();
  put(join(f.root, ".claude", "settings.json"), js({ hooks: { Stop: [{ hooks: [cmd("node a.js"), cmd("node a.js")] }] } }));
  put(join(f.root, ".claude", "skills", "tidy", "SKILL.md"), "# tidy\n");
  put(join(f.wit, "skills", "audit", "SKILL.md"), "# audit\n");
  put(join(f.home, "skills", "mine", "SKILL.md"), "# mine\n");
  const hookBase = ".claude/settings.json|Stop||node a.js";
  assert.deepEqual(named(f, "a").map((i) => i.id), [`hook:project:${sha12(hookBase)}`, `hook:project:${sha12(`${hookBase}#1`)}`]);
  assert.equal(one(f, "tidy").id, `skill:project:${sha12(".claude/skills/tidy/SKILL.md|tidy")}`);
  assert.equal(one(f, "wit:audit").id, `skill:wit:${sha12("skills/audit/SKILL.md|wit:audit")}`);
  assert.equal(one(f, "mine").id, `skill:home:${sha12(`${join(f.home, "skills", "mine", "SKILL.md")}|mine`)}`);
});

// @req PRAC-23
test("what off does names the rule for the item's kind: Skill(…) for a skill, Agent(…) for an agent", () => {
  const f = bare();
  put(join(f.root, ".claude", "skills", "tidy", "SKILL.md"), "# tidy\n");
  put(join(f.root, ".claude", "agents", "rev.md"), "---\nname: rev\n---\nReview.\n");
  assert.equal(one(f, "tidy").off, "Off: Wit adds the deny rule `Skill(tidy)` to .claude/settings.json.");
  assert.equal(one(f, "rev").off, "Off: Wit adds the deny rule `Agent(rev)` to .claude/settings.json.");
});

// @req PRAC-25
test("a stashed hook keeps its matcher; the stash is 2-space JSON; switched back after other edits it goes back beside its group-mate", () => {
  const f = bare();
  const settings = join(f.root, ".claude", "settings.json");
  const stash = join(f.root, ".claude", STASH);
  put(settings, js({ hooks: { PreToolUse: [{ matcher: "Bash", hooks: [cmd("node a.js"), cmd("node b.js")] }] } }));
  const a = one(f, "a");
  const off = toggleItem(a.id, false, ctx(f));
  const stashed = one(f, "a");
  assert.deepEqual([stashed.on, stashed.matcher, stashed.id], [false, "Bash", a.id]);
  assert.equal(read(stash), js(JSON.parse(read(stash))), "the stash is written with 2-space indent");
  const s = JSON.parse(read(settings));
  s.other = 1;
  put(settings, js(s));
  const on = toggleItem(a.id, true, ctx(f, off.state));
  assert.equal(on.restored, "edit");
  assert.deepEqual(JSON.parse(read(settings)).hooks.PreToolUse, [{ matcher: "Bash", hooks: [cmd("node a.js"), cmd("node b.js")] }]);
});

// @req PRAC-25
test("a hook alone in its group takes only its own group to the stash, and comes back before the group after it", () => {
  const f = bare();
  const settings = join(f.root, ".claude", "settings.json");
  const stash = join(f.root, ".claude", STASH);
  put(settings, js({ hooks: { Stop: [{ hooks: [cmd("node a.js")] }, { hooks: [cmd("node b.js")] }, { hooks: [cmd("node c.js")] }] } }));
  const a = one(f, "a");
  const c = one(f, "c");
  const offA = toggleItem(a.id, false, ctx(f));
  assert.deepEqual(JSON.parse(read(settings)).hooks.Stop, [{ hooks: [cmd("node b.js")] }, { hooks: [cmd("node c.js")] }]);
  const offC = toggleItem(c.id, false, ctx(f, offA.state));
  // a's record no longer matches the files, so switching it on edits just a back in.
  const on = toggleItem(a.id, true, ctx(f, offC.state));
  assert.equal(on.restored, "edit");
  assert.deepEqual(JSON.parse(read(settings)).hooks.Stop, [{ hooks: [cmd("node a.js")] }, { hooks: [cmd("node b.js")] }]);
  const left = JSON.parse(read(stash));
  assert.deepEqual(left.hooks.map((h: { id: string }) => h.id), [c.id]);
  assert.equal(read(stash), js(left), "the stash left behind is 2-space JSON too");
});

// @req PRAC-25
test("each switch notes its time in seconds, the project, the item, on or off and the files in Wit's history; switching back by bytes says it changed", () => {
  const f = bare();
  put(join(f.root, ".claude", "skills", "tidy", "SKILL.md"), "# tidy\n");
  const tidy = one(f, "tidy");
  const off = toggleItem(tidy.id, false, ctx(f));
  const lines = read(join(process.env.WIT_HOME!, "items", "history.jsonl")).trim().split("\n").map((l) => JSON.parse(l));
  const mine = lines.filter((l) => l.id === tidy.id && l.root === f.root);
  assert.deepEqual(mine, [{ ts: NOW / 1000, root: f.root, id: tidy.id, on: false, files: [join(f.root, ".claude", "settings.json")] }]);
  const back = toggleItem(tidy.id, true, ctx(f, off.state));
  assert.deepEqual([back.restored, back.changed], ["bytes", true]);
});

// @req PRAC-23
test("the list text lines up: the kind padded to 5, the name to 24", () => {
  const item = (kind: string, name: string, on: boolean) => ({ id: `${kind}:project:abc`, kind, name, on, file: "f", locked: null }) as unknown as Item;
  const text = itemsSummary({
    note: "N",
    groups: [{ key: "project", label: "G", readOnly: false, note: "", on: 1, total: 2, kinds: [{ kind: "hook", label: "Hooks", items: [item("hook", "a", true), item("skill", "tidy", false)] }] }],
  });
  assert.equal(text, ["G: 1 of 2 on", `  [on]  hook  a${" ".repeat(23)} hook:project:abc  f`, `  [off] skill tidy${" ".repeat(20)} skill:project:abc  f`, "N"].join("\n"));
});
