// The agent, skill and hook switches in the Practices view (PRAC-23..PRAC-27): what is read as on
// or off, from where, and how a switch writes the project's files (backed up, checked, undoable).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { emptyState } from "../src/improve/actions.ts";
import { applyFiles, undoAction } from "../src/surfaces/apply.ts";
import { type Item, itemsReport, itemsSummary, STASH, toggleItem, WIT_ROOT } from "../src/surfaces/items.ts";

const NOW = Date.UTC(2026, 11, 10, 12);
const tmp = () => realpathSync(mkdtempSync(join(tmpdir(), "wit-items-")));
const put = (file: string, text: string) => {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, text);
};
const js = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
const cmd = (command: string) => ({ type: "command", command });

/** A project, a home folder and a Wit plugin, each with hooks, skills and agents. */
function fixture() {
  const base = tmp();
  const root = join(base, "proj");
  const home = join(base, "home", ".claude");
  const wit = join(base, "wit");
  const c = join(root, ".claude");
  put(join(c, "settings.json"), js({
    permissions: { deny: ["Skill(off-skill)", "Task(old-agent)", "Bash(rm *)"] },
    hooks: {
      PreToolUse: [{ matcher: "Bash", hooks: [cmd('bash "$CLAUDE_PROJECT_DIR"/.claude/hooks/guard.sh'), cmd("npx prettier --write")] }],
      Stop: [{ hooks: [cmd("bash .claude/hooks/done.sh")] }],
    },
    enabledPlugins: { "proj@mkt": true },
  }));
  put(join(c, "settings.local.json"), js({ hooks: { PostToolUse: [{ hooks: [cmd("node local.js")] }] }, permissions: { deny: ["Agent(local-off)"] } }));
  for (const s of ["on-skill", "off-skill", "dup", "locked-skill", "wide"]) put(join(c, "skills", s, "SKILL.md"), `# ${s}\n`);
  put(join(c, "commands", "cmd.md"), "Do it.\n");
  put(join(c, "agents", "reviewer.md"), "---\nname: reviewer\n---\nReview.\n");
  put(join(c, "agents", "old-agent.md"), "Old.\n");
  put(join(c, "agents", "local-off.md"), "Local.\n");
  put(join(c, "agents", "notes.txt"), "not an agent\n");
  put(join(home, "settings.json"), js({
    permissions: { deny: ["Skill(home-off)", "Skill(locked-skill)", "Skill(wide *)", 42] },
    hooks: { SessionStart: [{ hooks: [cmd("bash ~/.claude/hooks/hello.sh"), { type: "prompt" }] }] },
    enabledPlugins: { "helper@mkt": false, "wit@mkt": true },
  }));
  for (const s of ["home-skill", "home-off", "dup"]) put(join(home, "skills", s, "SKILL.md"), `# ${s}\n`);
  put(join(home, "agents", "helper.md"), "---\nname: helper\n---\nHelp.\n");
  const plug = (name: string) => {
    const p = join(home, "plugins", "cache", "mkt", name);
    put(join(p, ".claude-plugin", "plugin.json"), JSON.stringify({ name }));
    return p;
  };
  const helper = plug("helper");
  put(join(helper, "skills", "h1", "SKILL.md"), "# h1\n");
  put(join(helper, "agents", "h-agent.md"), "H.\n");
  put(join(helper, "hooks", "hooks.json"), JSON.stringify({ hooks: { Stop: [{ hooks: [cmd("node ${CLAUDE_PLUGIN_ROOT}/stop.js")] }] } }));
  const proj = plug("proj");
  put(join(proj, "skills", "p1", "SKILL.md"), "# p1\n");
  put(join(proj, "hooks", "hooks.json"), JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Edit", hooks: [cmd("node ${CLAUDE_PLUGIN_ROOT}/fmt.js")] }] } }));
  const witCopy = plug("wit");
  put(join(witCopy, "skills", "copy", "SKILL.md"), "# copy\n");
  put(join(home, "plugins", "installed_plugins.json"), JSON.stringify({
    version: 2,
    plugins: {
      "helper@mkt": [{ scope: "user", installPath: helper }],
      "proj@mkt": [{ scope: "project", projectPath: root, installPath: proj }],
      "wit@mkt": [{ scope: "user", installPath: witCopy }],
    },
  }));
  const run = (arg: string) => cmd(`node "\${CLAUDE_PLUGIN_ROOT}/dist/hooks/run.js" ${arg}`);
  put(join(wit, "hooks", "hooks.json"), JSON.stringify({
    hooks: {
      SessionStart: [{ hooks: [run("session_start")] }, { hooks: [run("snapshot")] }],
      PreToolUse: [{ matcher: "Read", hooks: [run("pre_read")] }],
      UserPromptSubmit: [{ hooks: [run("user_prompt")] }],
    },
  }));
  put(join(wit, "skills", "token-audit", "SKILL.md"), "# audit\n");
  put(join(wit, "commands", "token-audit.md"), "Audit.\n");
  put(join(wit, "commands", "coach.md"), "Coach.\n");
  put(join(wit, "agents", "scout.md"), "---\nname: scout\n---\nScout.\n");
  return { root, home, wit };
}

const all = (r: ReturnType<typeof itemsReport>): Item[] => r.groups.flatMap((g) => g.kinds.flatMap((k) => k.items));
const find = (r: ReturnType<typeof itemsReport>, group: string, kind: string, name: string) => {
  const it = all(r).find((i) => i.group === group && i.kind === kind && i.name === name);
  assert.ok(it, `${group} ${kind} ${name}`);
  return it!;
};
const ctx = (f: ReturnType<typeof fixture>, state = emptyState()) => ({ root: f.root, home: f.home, now: NOW, state, witRoot: f.wit });
const read = (f: string) => readFileSync(f, "utf8");

// @req PRAC-23
test("three groups, the project's first and the home folder's read-only, each split into hooks, skills and agents with counts", () => {
  const f = fixture();
  const r = itemsReport(f.root, f.home, f.wit);
  assert.deepEqual(r.groups.map((g) => [g.key, g.label, g.readOnly]), [["project", "This project", false], ["wit", "Wit", false], ["home", "Home directory", true]]);
  for (const g of r.groups) assert.deepEqual(g.kinds.map((k) => [k.kind, k.label]), [["hook", "Hooks"], ["skill", "Skills"], ["agent", "Agents"]]);
  const names = (g: string, k: string) => r.groups.find((x) => x.key === g)!.kinds.find((x) => x.kind === k)!.items.map((i) => i.name);
  assert.deepEqual(names("wit", "hook"), ["session_start", "snapshot", "pre_read", "user_prompt"]);
  assert.deepEqual(names("wit", "skill"), ["wit:coach", "wit:token-audit"], "commands are skills too, one per name");
  assert.deepEqual(names("wit", "agent"), ["wit:scout"]);
  assert.deepEqual(names("project", "hook"), ["guard", "npx", "done", "local", "proj:fmt"]);
  assert.deepEqual(names("project", "skill"), ["cmd", "dup", "locked-skill", "off-skill", "on-skill", "wide", "proj:p1"]);
  assert.deepEqual(names("project", "agent"), ["local-off", "old-agent", "reviewer"]);
  assert.deepEqual(names("home", "hook"), ["hello", "helper:stop"]);
  assert.deepEqual(names("home", "skill"), ["dup", "home-off", "home-skill", "helper:h1"]);
  assert.deepEqual(names("home", "agent"), ["helper", "helper:h-agent"]);
  assert.ok(!all(r).some((i) => i.name === "wit:copy"), "the installed Wit plugin is Wit's group, not a home plugin");
  const proj = r.groups[0]!;
  assert.equal(proj.total, 15);
  assert.equal(proj.on, proj.kinds.flatMap((k) => k.items).filter((i) => i.on).length);
  assert.equal(r.total, r.groups.reduce((n, g) => n + g.total, 0));
  assert.equal(r.on, r.groups.reduce((n, g) => n + g.on, 0));
  assert.ok(all(r).every((i) => i.readOnly === (i.group === "home")));
  assert.match(r.groups[2]!.note, /set in your home folder/i);
  assert.match(r.note, /next session/);
});

// @req PRAC-23 PRAC-24
test("each item says where it comes from: a project path, ~/ for the home folder, wit/ for Wit's own", () => {
  const f = fixture();
  const r = itemsReport(f.root, f.home, f.wit);
  assert.equal(find(r, "project", "hook", "guard").file, ".claude/settings.json");
  assert.equal(find(r, "project", "hook", "local").file, ".claude/settings.local.json");
  assert.equal(find(r, "project", "skill", "on-skill").file, ".claude/skills/on-skill/SKILL.md");
  assert.equal(find(r, "project", "skill", "cmd").file, ".claude/commands/cmd.md");
  assert.equal(find(r, "project", "agent", "reviewer").file, ".claude/agents/reviewer.md");
  assert.equal(find(r, "project", "skill", "proj:p1").file, "plugin proj: skills/p1/SKILL.md");
  assert.equal(find(r, "wit", "hook", "pre_read").file, "wit: hooks/hooks.json");
  assert.equal(find(r, "wit", "skill", "wit:token-audit").file, "wit: skills/token-audit/SKILL.md");
  assert.equal(find(r, "home", "skill", "home-skill").file, join(f.home, "skills", "home-skill", "SKILL.md"), "outside your home folder: the full path");
  const g = find(r, "project", "hook", "guard");
  assert.deepEqual([g.event, g.matcher, g.command], ["PreToolUse", "Bash", 'bash "$CLAUDE_PROJECT_DIR"/.claude/hooks/guard.sh']);
  assert.equal(find(r, "wit", "hook", "pre_read").event, "PreToolUse");
  // Under the real home folder, shown as ~/.
  const prev = process.env.HOME;
  process.env.HOME = join(f.home, "..");
  try {
    assert.equal(find(itemsReport(f.root, f.home, f.wit), "home", "skill", "home-skill").file, "~/.claude/skills/home-skill/SKILL.md");
  } finally {
    process.env.HOME = prev;
  }
});

// @req PRAC-24
test("on or off: deny rules from the project, its local settings and your user settings, the stash, Wit's off list and enabledPlugins", () => {
  const f = fixture();
  put(join(f.root, ".claude", "wit.json"), js({ deploy: "main", disabled_hooks: ["pre_read", 5] }));
  const r = itemsReport(f.root, f.home, f.wit);
  const state = (g: string, k: string, n: string) => {
    const i = find(r, g, k, n);
    return [i.on, i.locked];
  };
  assert.deepEqual(state("project", "skill", "on-skill"), [true, null]);
  assert.deepEqual(state("project", "skill", "off-skill"), [false, null], "an exact rule in the project can be taken back");
  assert.deepEqual(state("project", "agent", "old-agent"), [false, null], "Task(name) is the old name of Agent(name)");
  assert.deepEqual(state("project", "agent", "local-off"), [false, null], "a rule in settings.local.json counts");
  const locked = find(r, "project", "skill", "locked-skill");
  assert.equal(locked.on, false);
  assert.match(locked.locked!, /home folder/);
  const wide = find(r, "project", "skill", "wide");
  assert.equal(wide.on, false);
  assert.match(wide.locked!, /Skill\(wide \*\)/);
  assert.deepEqual(state("home", "skill", "home-off"), [false, null]);
  assert.deepEqual(state("home", "skill", "home-skill"), [true, null]);
  assert.deepEqual(state("home", "hook", "hello"), [true, null]);
  assert.equal(find(r, "home", "skill", "helper:h1").on, false, "a plugin switched off in enabledPlugins");
  assert.equal(find(r, "home", "hook", "helper:stop").on, false);
  assert.equal(find(r, "project", "skill", "proj:p1").on, true);
  const ph = find(r, "project", "hook", "proj:fmt");
  assert.equal(ph.on, true);
  assert.match(ph.locked!, /plugin/, "a plugin's hook is switched with its plugin, not here");
  assert.deepEqual(state("wit", "hook", "pre_read"), [false, null]);
  assert.deepEqual(state("wit", "hook", "session_start"), [true, null]);
  assert.equal(find(r, "wit", "skill", "wit:coach").on, true);
  assert.equal(find(r, "home", "skill", "home-skill").readOnly, true);
});

// @req PRAC-24
test("a bare Skill or Agent rule turns every one off, and an agent's name is its frontmatter name", () => {
  const f = fixture();
  put(join(f.root, ".claude", "settings.local.json"), js({ permissions: { deny: ["Agent", "Skill(wit:token-audit)", "Agent(wit:scout)"] } }));
  put(join(f.root, ".claude", "agents", "named.md"), "---\nname: real-name\n---\n");
  const r = itemsReport(f.root, f.home, f.wit);
  const rev = find(r, "project", "agent", "reviewer");
  assert.equal(rev.on, false);
  assert.match(rev.locked!, /`Agent` in \.claude\/settings\.local\.json/);
  find(r, "project", "agent", "real-name");
  assert.equal(find(r, "wit", "skill", "wit:token-audit").on, false);
  assert.equal(find(r, "wit", "agent", "wit:scout").on, false);
  assert.match(find(r, "wit", "agent", "wit:scout").locked!, /`Agent`/, "a bare rule can't be taken back by Wit");
});

// @req PRAC-24
test("a name in several places: the first one (project before home) is used, and both say where else it is", () => {
  const f = fixture();
  const r = itemsReport(f.root, f.home, f.wit);
  const p = find(r, "project", "skill", "dup");
  const h = find(r, "home", "skill", "dup");
  assert.deepEqual([p.used, p.also], [true, ["home"]]);
  assert.deepEqual([h.used, h.also], [false, ["project"]]);
  assert.equal(find(r, "project", "skill", "on-skill").also.length, 0);
});

// @req PRAC-24
test("Wit's plugin switched off turns all of Wit's items off, and they can't be switched on here", () => {
  const f = fixture();
  put(join(f.root, ".claude", "settings.local.json"), js({ enabledPlugins: { "wit@mkt": false, "helper@mkt": true } }));
  const r = itemsReport(f.root, f.home, f.wit);
  for (const i of r.groups[1]!.kinds.flatMap((k) => k.items)) {
    assert.equal(i.on, false, i.name);
    assert.match(i.locked!, /plugin is off/);
  }
  assert.equal(find(r, "project", "skill", "helper:h1").on, true, "the local settings override the user's, and make it the project's");
});

// @req PRAC-24
test("ids are stable, unique and name the kind and group; the same hook twice gets two ids", () => {
  const f = fixture();
  const s = JSON.parse(read(join(f.root, ".claude", "settings.json")));
  s.hooks.Stop.push({ hooks: [cmd("bash .claude/hooks/done.sh")] });
  put(join(f.root, ".claude", "settings.json"), js(s));
  const a = all(itemsReport(f.root, f.home, f.wit));
  const ids = a.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const i of a) assert.match(i.id, new RegExp(`^${i.kind}:${i.group}:[0-9a-f]{12}$`));
  assert.deepEqual(all(itemsReport(f.root, f.home, f.wit)).map((i) => i.id), ids);
  assert.equal(a.filter((i) => i.name === "done").length, 2);
});

// @req PRAC-24
test("nothing set up reads as empty groups; unreadable settings read as none", () => {
  const base = tmp();
  const r = itemsReport(join(base, "none"), join(base, "nohome"), join(base, "nowit"));
  assert.deepEqual(r.groups.map((g) => g.total), [0, 0, 0]);
  const f = fixture();
  put(join(f.root, ".claude", "settings.json"), "{ not json");
  put(join(f.home, "plugins", "installed_plugins.json"), "{}");
  const r2 = itemsReport(f.root, f.home, f.wit);
  assert.ok(!all(r2).some((i) => i.name === "guard"));
  assert.ok(all(r2).some((i) => i.name === "helper:h1"), "plugins found by folder when the install list is empty");
  // Odd shapes: a settings file that is a list, hooks that aren't lists, a plugin with no name or twice.
  put(join(f.root, ".claude", "settings.local.json"), "[1]");
  put(join(f.home, "settings.json"), js({ hooks: { Stop: "x", PreToolUse: [{ hooks: 3 }, null] } }));
  const anon = join(f.home, "plugins", "cache", "mkt2", "anon");
  put(join(anon, ".claude-plugin", "plugin.json"), "{}");
  put(join(anon, "skills", "a1", "SKILL.md"), "# a1\n");
  const twin = join(f.home, "plugins", "cache", "mkt2", "twin");
  put(join(twin, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "helper" }));
  put(join(twin, "skills", "t1", "SKILL.md"), "# t1\n");
  put(join(f.wit, "hooks", "hooks.json"), JSON.stringify({ hooks: { Stop: [{ hooks: [cmd('bash "${CLAUDE_PLUGIN_ROOT}/hooks/wit-time.sh"')] }] } }));
  const r3 = itemsReport(f.root, f.home, f.wit);
  assert.deepEqual(r3.groups[2]!.kinds[0]!.items.map((i) => i.name), ["helper:stop", "proj:fmt"], "only the plugins' hooks");
  assert.ok(all(r3).some((i) => i.name === "anon:a1"), "a plugin without a name goes by its folder's");
  assert.ok(!all(r3).some((i) => i.name === "helper:t1"), "a second plugin of a name is left out");
  assert.deepEqual(r3.groups[1]!.kinds[0]!.items.map((i) => i.name), ["wit-time"]);
});

// @req PRAC-25
test("a project skill off adds Skill(name) to .claude/settings.json; on puts the exact bytes back, and so does undo", () => {
  const f = fixture();
  const file = join(f.root, ".claude", "settings.json");
  const before = read(file);
  const it = find(itemsReport(f.root, f.home, f.wit), "project", "skill", "on-skill");
  const off = toggleItem(it.id, false, ctx(f), it.expect);
  assert.equal(off.changed, true);
  assert.equal(off.on, false);
  assert.deepEqual(off.files, [file]);
  assert.ok(JSON.parse(read(file)).permissions.deny.includes("Skill(on-skill)"));
  assert.notEqual(read(file), before);
  assert.equal(find(itemsReport(f.root, f.home, f.wit), "project", "skill", "on-skill").on, false);
  const rec = off.state.items[`item:${it.id}`]!;
  assert.equal(rec.status, "applied");
  assert.ok(existsSync(rec.backup!));
  const on = toggleItem(it.id, true, ctx(f, off.state));
  assert.equal(on.restored, "bytes");
  assert.equal(read(file), before, "toggling back restores the exact bytes");
  // And through the undo path.
  const off2 = toggleItem(it.id, false, ctx(f, on.state));
  const u = undoAction(`item:${it.id}`, { root: f.root, home: f.home, now: NOW, state: off2.state });
  assert.equal(u.restored, "bytes");
  assert.equal(read(file), before);
  const hist = read(join(process.env.WIT_HOME!, "items", "history.jsonl")).trim().split("\n").map((l) => JSON.parse(l));
  assert.ok(hist.some((h) => h.id === it.id && h.on === false && h.root === f.root));
});

// @req PRAC-25
test("switched on after other edits, only that rule goes, from the project or its local settings", () => {
  const f = fixture();
  const file = join(f.root, ".claude", "settings.json");
  const r = itemsReport(f.root, f.home, f.wit);
  const rev = find(r, "project", "agent", "reviewer");
  const off = toggleItem(rev.id, false, ctx(f));
  assert.ok(JSON.parse(read(file)).permissions.deny.includes("Agent(reviewer)"));
  const s = JSON.parse(read(file));
  s.model = "sonnet";
  put(file, js(s));
  const on = toggleItem(rev.id, true, ctx(f, off.state));
  assert.equal(on.restored, "edit");
  const after = JSON.parse(read(file));
  assert.equal(after.model, "sonnet");
  assert.ok(!after.permissions.deny.includes("Agent(reviewer)"));
  assert.ok(after.permissions.deny.includes("Bash(rm *)"));
  // Old-name and local rules are taken back too.
  const r2 = itemsReport(f.root, f.home, f.wit);
  toggleItem(find(r2, "project", "agent", "old-agent").id, true, ctx(f));
  assert.ok(!JSON.parse(read(file)).permissions.deny.includes("Task(old-agent)"));
  toggleItem(find(r2, "project", "agent", "local-off").id, true, ctx(f));
  const local = JSON.parse(read(join(f.root, ".claude", "settings.local.json")));
  assert.deepEqual(local.permissions.deny, []);
  // A project with no settings.json gets one.
  const g = fixture();
  const gs = join(g.root, ".claude", "settings.json");
  put(gs, "");
  const sk = find(itemsReport(g.root, g.home, g.wit), "project", "skill", "on-skill");
  toggleItem(sk.id, false, ctx(g));
  assert.deepEqual(JSON.parse(read(gs)).permissions.deny, ["Skill(on-skill)"]);
});

// @req PRAC-25
test("a project hook off moves its exact entry into Wit's stash; on puts it back in the same place", () => {
  const f = fixture();
  const file = join(f.root, ".claude", "settings.json");
  const stash = join(f.root, ".claude", STASH);
  const before = read(file);
  const r = itemsReport(f.root, f.home, f.wit);
  const npx = find(r, "project", "hook", "npx");
  const off = toggleItem(npx.id, false, ctx(f), npx.expect);
  assert.deepEqual(off.files, [file, stash]);
  const s = JSON.parse(read(file));
  assert.deepEqual(s.hooks.PreToolUse[0].hooks.map((h: any) => h.command), ['bash "$CLAUDE_PROJECT_DIR"/.claude/hooks/guard.sh']);
  const st = JSON.parse(read(stash));
  assert.equal(st.hooks.length, 1);
  assert.deepEqual(st.hooks[0].entry, cmd("npx prettier --write"));
  assert.deepEqual([st.hooks[0].groupRest, st.hooks[0].removed], [{ matcher: "Bash" }, false]);
  const r2 = itemsReport(f.root, f.home, f.wit);
  const again = find(r2, "project", "hook", "npx");
  assert.deepEqual([again.id, again.on, again.file], [npx.id, false, ".claude/settings.json"]);
  const on = toggleItem(npx.id, true, ctx(f, off.state));
  assert.equal(on.restored, "bytes");
  assert.equal(read(file), before);
  assert.ok(!existsSync(stash), "the stash Wit made is gone again");
  // Off, then another edit, then on: back at its index in its group.
  const off2 = toggleItem(npx.id, false, ctx(f));
  const s2 = JSON.parse(read(file));
  s2.model = "opus";
  put(file, js(s2));
  const on2 = toggleItem(npx.id, true, ctx(f, off2.state));
  assert.equal(on2.restored, "edit");
  assert.deepEqual(JSON.parse(read(file)).hooks.PreToolUse[0].hooks.map((h: any) => h.command), ['bash "$CLAUDE_PROJECT_DIR"/.claude/hooks/guard.sh', "npx prettier --write"]);
  assert.ok(!existsSync(stash));
});

// @req PRAC-25
test("a hook alone in its group takes the group with it and brings it back; two stashed hooks keep their own places", () => {
  const f = fixture();
  const file = join(f.root, ".claude", "settings.json");
  const stash = join(f.root, ".claude", STASH);
  const r = itemsReport(f.root, f.home, f.wit);
  const done = find(r, "project", "hook", "done");
  const guard = find(r, "project", "hook", "guard");
  const a = toggleItem(done.id, false, ctx(f));
  assert.equal(JSON.parse(read(file)).hooks.Stop, undefined, "an empty event goes");
  const b = toggleItem(guard.id, false, ctx(f, a.state));
  assert.equal(JSON.parse(read(stash)).hooks.length, 2);
  const c = toggleItem(done.id, true, ctx(f, b.state));
  assert.equal(c.restored, "edit");
  assert.deepEqual(JSON.parse(read(file)).hooks.Stop, [{ hooks: [cmd("bash .claude/hooks/done.sh")] }]);
  assert.equal(JSON.parse(read(stash)).hooks.length, 1);
  toggleItem(guard.id, true, ctx(f, c.state));
  assert.deepEqual(JSON.parse(read(file)).hooks.PreToolUse[0].hooks[0], cmd('bash "$CLAUDE_PROJECT_DIR"/.claude/hooks/guard.sh'));
  assert.ok(!existsSync(stash));
  // A local hook goes back to the local settings; a whole event that went comes back.
  const loc = find(itemsReport(f.root, f.home, f.wit), "project", "hook", "local");
  const lf = join(f.root, ".claude", "settings.local.json");
  const lo = toggleItem(loc.id, false, ctx(f));
  assert.deepEqual(JSON.parse(read(lf)).hooks, {});
  put(lf, js({ permissions: { deny: [] } }));
  toggleItem(loc.id, true, ctx(f, lo.state));
  assert.deepEqual(JSON.parse(read(lf)).hooks.PostToolUse, [{ hooks: [cmd("node local.js")] }]);
});

// @req PRAC-25 PRAC-26
test("Wit's own hook off is a line in .claude/wit.json's disabled_hooks; a capture hook warns that collection stops", () => {
  const f = fixture();
  const wj = join(f.root, ".claude", "wit.json");
  const r = itemsReport(f.root, f.home, f.wit);
  const start = find(r, "wit", "hook", "session_start");
  assert.equal(start.capture, true);
  assert.equal(find(r, "wit", "hook", "pre_read").capture, false);
  const off = toggleItem(start.id, false, ctx(f));
  assert.deepEqual(JSON.parse(read(wj)).disabled_hooks, ["session_start"]);
  assert.match(off.warning!, /stops collecting/);
  const off2 = toggleItem(find(r, "wit", "hook", "pre_read").id, false, ctx(f, off.state));
  assert.equal(off2.warning, null);
  assert.deepEqual(JSON.parse(read(wj)).disabled_hooks, ["session_start", "pre_read"]);
  const on = toggleItem(start.id, true, ctx(f, off2.state));
  assert.equal(on.restored, "edit");
  assert.deepEqual(JSON.parse(read(wj)).disabled_hooks, ["pre_read"]);
  toggleItem(find(r, "wit", "hook", "pre_read").id, true, ctx(f, on.state));
  assert.equal(JSON.parse(read(wj)).disabled_hooks, undefined);
  const sk = toggleItem(find(r, "wit", "skill", "wit:coach").id, false, ctx(f));
  assert.ok(JSON.parse(read(join(f.root, ".claude", "settings.json"))).permissions.deny.includes("Skill(wit:coach)"));
  assert.match(sk.warning ?? "", /^$/);
  toggleItem(find(r, "wit", "agent", "wit:scout").id, false, ctx(f, sk.state));
  assert.ok(JSON.parse(read(join(f.root, ".claude", "settings.json"))).permissions.deny.includes("Agent(wit:scout)"));
});

// @req PRAC-26
test("refused: a home folder item, an unknown id, a file changed since it was shown, a locked item, a file that isn't JSON", () => {
  const f = fixture();
  const file = join(f.root, ".claude", "settings.json");
  const r = itemsReport(f.root, f.home, f.wit);
  const homeFile = join(f.home, "settings.json");
  const homeBefore = read(homeFile);
  for (const i of all(r).filter((x) => x.group === "home")) {
    assert.throws(() => toggleItem(i.id, !i.on, ctx(f)), /home folder/);
  }
  assert.equal(read(homeFile), homeBefore, "never written");
  assert.throws(() => toggleItem("skill:project:000000000000", false, ctx(f)), /Unknown/);
  const it = find(r, "project", "skill", "on-skill");
  put(file, read(file).replace("Bash(rm *)", "Bash(rm -rf *)"));
  assert.throws(() => toggleItem(it.id, false, ctx(f), it.expect), /changed since/);
  assert.throws(() => toggleItem(find(r, "project", "skill", "locked-skill").id, true, ctx(f)), /home folder/);
  assert.throws(() => toggleItem(find(r, "project", "hook", "proj:fmt").id, false, ctx(f)), /plugin/);
  const same = toggleItem(it.id, true, ctx(f));
  assert.deepEqual([same.changed, same.files], [false, []], "already on: nothing written");
  put(file, "{ broken");
  const sk = find(itemsReport(f.root, f.home, f.wit), "project", "skill", "on-skill");
  assert.throws(() => toggleItem(sk.id, false, ctx(f)), /not valid JSON/);
  // Turning a locked item off is fine: it is off already.
  const lk = toggleItem(find(r, "project", "skill", "locked-skill").id, false, ctx(f));
  assert.equal(lk.changed, false);
});

// @req PRAC-26
test("a stashed hook whose stash was edited away can't be found; a record whose files moved on is edited, not restored", () => {
  const f = fixture();
  const r = itemsReport(f.root, f.home, f.wit);
  const npx = find(r, "project", "hook", "npx");
  toggleItem(npx.id, false, ctx(f));
  const st = JSON.parse(read(join(f.root, ".claude", STASH)));
  put(join(f.root, ".claude", STASH), js({ hooks: [{ id: "x" }, 7, { ...st.hooks[0], id: "y", groupRest: null }] }));
  assert.throws(() => toggleItem(npx.id, true, ctx(f)), /Unknown/);
  put(join(f.root, ".claude", STASH), "nope");
  assert.ok(!all(itemsReport(f.root, f.home, f.wit)).some((i) => i.id === npx.id));
});

// @req PRAC-23
test("the CLI's list text: one line per item with its group, on or off and id", () => {
  const f = fixture();
  const text = itemsSummary(itemsReport(f.root, f.home, f.wit));
  assert.match(text, /^Wit: \d+ of \d+ on/m);
  assert.match(text, /^This project: \d+ of 15 on/m);
  assert.match(text, /^Home directory \(read-only\): /m);
  assert.match(text, /\[off\] skill +off-skill +skill:project:[0-9a-f]{12} +\.claude\/settings\.json|\[off\] skill +off-skill/);
  assert.match(text, /\[on] +hook +session_start/);
  assert.match(text, /locked: /);
});

// @req PRAC-23 PRAC-24
test("Wit's own plugin folder is found from the running code", () => {
  assert.ok(existsSync(join(WIT_ROOT, "hooks", "hooks.json")));
  const base = tmp();
  const r = itemsReport(join(base, "p"), join(base, "h"));
  const hooks = r.groups[1]!.kinds[0]!.items;
  assert.deepEqual(hooks.map((h) => h.name), ["session_start", "snapshot", "pre_read", "pre_bash", "post_tool", "user_prompt", "subagent_start", "pre_compact", "session_end"]);
  assert.ok(r.groups[1]!.kinds[1]!.items.some((s) => s.name === "wit:token-audit"));
  assert.ok(r.groups[1]!.kinds[2]!.items.some((s) => s.name === "wit:scout"));
});

// @req PRAC-25 PRAC-26
test("a hook whose group was deleted meanwhile comes back in a group of its own, with its matcher", () => {
  const f = fixture();
  const file = join(f.root, ".claude", "settings.json");
  const guard = find(itemsReport(f.root, f.home, f.wit), "project", "hook", "guard");
  const off = toggleItem(guard.id, false, ctx(f));
  const s = JSON.parse(read(file));
  delete s.hooks.PreToolUse;
  put(file, js(s));
  toggleItem(guard.id, true, ctx(f, off.state));
  assert.deepEqual(JSON.parse(read(file)).hooks.PreToolUse, [{ matcher: "Bash", hooks: [cmd('bash "$CLAUDE_PROJECT_DIR"/.claude/hooks/guard.sh')] }]);
});

// @req PRAC-26
test("several-file writes and their undo refuse files outside the project's settings and files edited since", () => {
  const f = fixture();
  const c = { root: f.root, home: f.home, now: NOW, state: emptyState() };
  const homeFile = join(f.home, "settings.json");
  assert.throws(() => applyFiles("item:x", [{ file: homeFile, before: read(homeFile), after: "{}" }], c), /not a file Wit may change/);
  const settings = join(f.root, ".claude", "settings.json");
  assert.throws(() => applyFiles("item:x", [{ file: settings, before: "old", after: "{}" }], c), /changed while/);
  const sk = find(itemsReport(f.root, f.home, f.wit), "project", "skill", "on-skill");
  const before = read(settings);
  const off = toggleItem(sk.id, false, ctx(f));
  put(settings, read(settings).replace("Bash(rm *)", "Bash(rm -r *)"));
  assert.throws(() => undoAction(`item:${sk.id}`, { ...c, state: off.state }), /edited after Wit changed it/);
  undoAction(`item:${sk.id}`, { ...c, state: off.state }, { force: true });
  assert.equal(read(settings), before);
  const rec = off.state.items[`item:${sk.id}`]!;
  writeFileSync(rec.backup!, JSON.stringify({ files: [{ file: homeFile, existed: true, content: "" }] }));
  assert.throws(() => undoAction(`item:${sk.id}`, { ...c, state: off.state }), /not a file Wit may change/);
  writeFileSync(rec.backup!, JSON.stringify({ files: [{ file: settings, existed: true, content: Buffer.from("{}").toString("base64") }] }));
  undoAction(`item:${sk.id}`, { ...c, state: { ...off.state, items: { [`item:${sk.id}`]: { ...rec, wroteFiles: undefined } } } });
  assert.equal(read(settings), "{}", "no record of what Wit wrote: the backup is restored");
});
