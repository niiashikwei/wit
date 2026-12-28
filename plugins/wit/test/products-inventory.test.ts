// What AI products a project uses (INV), the toolset over time and what changed when (TIME), and
// each product's activity (PROD-12).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { test } from "node:test";
import { detectProducts, inventory, PRODUCT_MARKERS } from "../src/collect/inventory.ts";
import { readSnapshots, recordSnapshot, toolset } from "../src/collect/snapshots.ts";
import { apply } from "../src/collect/write.ts";
import { byProduct } from "../src/analyze/products.ts";
import { firstUse, timeline, whatChanged } from "../src/analyze/timeline.ts";
import { openStore } from "../src/core/store.ts";
import { project, refresh } from "../src/surfaces/api.ts";
import { fixture } from "./products-helpers.ts";
import { HOOK, PLUGIN, Wit } from "./hooks-helpers.ts";
import { slug } from "../src/core/paths.ts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 1);
const ago = (d: number) => NOW - d * DAY;
const item = (id: string, version: string | null = null) => ({ id, label: id.split(":")[1]!, scope: "project", version });

// @req INV-1
test("other AI products are detected from their project and home markers, with what their rules cost every session", () => {
  const root = fixture({ ".cursorrules": "a".repeat(40), ".github/copilot-instructions.md": "b".repeat(80), "GEMINI.md": "c" });
  const home = fixture({ ".codex/config.toml": "", ".aider.conf.yml": "" });
  const by = new Map(detectProducts(root, home).map((p) => [p.family, p]));
  assert.deepEqual([...by.keys()].sort(), ["aider", "codex", "copilot", "cursor", "gemini-cli"]);
  assert.equal(by.get("cursor")!.label, "Cursor");
  assert.equal(by.get("cursor")!.standingTokens, 10, "a project rules file is read into every session");
  assert.equal(by.get("copilot")!.standingTokens, 20);
  assert.equal(by.get("codex")!.standingTokens, 0, "a home config alone costs nothing up front");
  assert.deepEqual(detectProducts(fixture({}), fixture({})), []);
  assert.ok(PRODUCT_MARKERS.some((m) => m.family === "claude-code"), "Claude Code is detected the same way");
  assert.ok(Array.isArray(detectProducts(fixture({}))), "the real home by default");
});

// @req INV-1
test("a product is set up in the project when the project has its files, else only in the home folder", () => {
  const root = fixture({ "AGENTS.md": "a".repeat(400), ".claude/settings.json": "{}" });
  const home = fixture({ ".gemini/GEMINI.md": "g".repeat(80), ".codex/AGENTS.md": "c".repeat(40), ".codeium/windsurf/memories/global_rules.md": "w".repeat(120) });
  const by = new Map(detectProducts(root, home).map((p) => [p.family, p]));
  const codex = by.get("codex")!;
  assert.equal(codex.scope, "project");
  assert.equal(codex.standingTokens, 110, "the project's and the home's instructions are both read");
  assert.deepEqual(codex.markers, ["AGENTS.md", "~/.codex", "~/.codex/AGENTS.md"]);
  assert.deepEqual([by.get("gemini-cli")!.scope, by.get("gemini-cli")!.standingTokens], ["user", 20]);
  assert.deepEqual([by.get("windsurf")!.scope, by.get("windsurf")!.standingTokens], ["user", 30]);
  assert.deepEqual([by.get("claude-code")!.scope, by.get("claude-code")!.markers], ["project", [".claude"]]);
});

// @req INV-2
test("the toolset is snapshotted only when it changed, and the snapshots outlive a store rebuild", () => {
  const db = openStore(":memory:");
  const def = { hooks: ["guard"], rules: {}, skills: ["ship"], agents: ["scout"], where: { "skill:ship": "user" as const } };
  const items = toolset(def, [{ family: "codex", label: "Codex CLI", scope: "user", markers: ["~/.codex"], standingTokens: 0 }]);
  assert.deepEqual(items.map((i) => `${i.id} ${i.scope}`), ["agent:scout project", "hook:guard project", "product:codex user", "skill:ship user"]);
  assert.deepEqual(toolset({ hooks: [], rules: {}, skills: ["x"], agents: [] }, []).map((i) => i.scope), ["project"]);
  assert.equal(recordSnapshot(db, ago(3), items), true);
  assert.equal(recordSnapshot(db, ago(2), items), false, "unchanged");
  assert.equal(recordSnapshot(db, ago(1), items.slice(1)), true);
  assert.deepEqual(readSnapshots(db).map((s) => [s.at, s.items.length]), [[ago(3), 4], [ago(1), 3]]);
  const root = fixture({ ".claude/skills/ship/SKILL.md": "x" });
  const file = join(fixture({}), "s.db");
  const store = openStore(file);
  recordSnapshot(store, 1, items);
  store.exec("pragma user_version = 1");
  store.close();
  assert.equal(readSnapshots(openStore(file)).length, 1, "kept through a rebuild");
  assert.ok(inventory(root).skills.includes("ship"));
});

// @req INV-2
test("the dashboard snapshots the toolset when it opens a project and when it re-reads the setup", () => {
  const root = fixture({ ".claude/skills/one/SKILL.md": "x" });
  const p = project(root, { db: ":memory:", projectsDir: fixture({}) });
  assert.ok(readSnapshots(p.db).at(-1)!.items.some((i) => i.id === "skill:one"));
  mkdirSync(join(root, ".claude/skills/two"), { recursive: true });
  writeFileSync(join(root, ".claude/skills/two/SKILL.md"), "y");
  p.defAt = 0;
  refresh(p, 0);
  assert.ok(readSnapshots(p.db).at(-1)!.items.some((i) => i.id === "skill:two"));
});

// @req INV-2 HOOK-6
test("an async SessionStart hook records the toolset in the background: never waits, a sub-folder counts as its repository, unchanged adds nothing", async () => {
  const w = new Wit();
  const root = fixture({ ".claude/skills/one/SKILL.md": "x", "src/a.ts": "" });
  execFileSync("git", ["init", "-q"], { cwd: root });
  // The store is named after the repository's real path (git resolves /var to /private/var on macOS).
  const db = join(w.home, "db", `${slug(realpathSync(root))}.db`);
  const snapshots = () => {
    if (!existsSync(db)) return [];
    const store = new DatabaseSync(db, { readOnly: true });
    try {
      return (store.prepare("select items from inventory_snapshots order by at").all() as { items: string }[]).map((r) => JSON.parse(r.items).map((i: { id: string }) => i.id));
    } catch {
      return []; // the background job hasn't made its tables yet
    } finally {
      store.close();
    }
  };
  // Waits for the detached job by its result, up to a minute (a loaded test run can take seconds).
  const until = async (n: number) => {
    for (const end = Date.now() + 60_000; snapshots().length < n; await new Promise((r) => setTimeout(r, 20))) {
      assert.ok(Date.now() < end, `no snapshot ${n} after a minute`);
    }
    return snapshots();
  };
  // The hook returns at once: the work is a detached child.
  const r = w.run(HOOK, ["snapshot"], { stdin: JSON.stringify({ session_id: "s", cwd: join(root, "src") }) });
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, "", ""]);
  assert.ok((await until(1))[0].includes("skill:one"), "the main checkout's setup, from a sub-folder");
  w.hook("snapshot", { session_id: "s", cwd: root });
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(snapshots().length, 1, "unchanged: nothing added");
  mkdirSync(join(root, ".claude", "skills", "two"), { recursive: true });
  writeFileSync(join(root, ".claude", "skills", "two", "SKILL.md"), "y");
  w.hook("snapshot", { session_id: "s", cwd: root });
  assert.ok((await until(2))[1].includes("skill:two"));
  // No folder, or one that isn't there: nothing to record, and nothing said.
  assert.equal(w.hook("snapshot", { session_id: "s" }), null);
  assert.equal(w.hook("snapshot", { session_id: "s", cwd: join(root, "gone") }), null);
  const hooks = JSON.parse(readFileSync(join(PLUGIN, "hooks", "hooks.json"), "utf8")).hooks.SessionStart.flatMap((g: { hooks: unknown[] }) => g.hooks);
  assert.deepEqual(hooks.find((h: { command: string }) => / snapshot$/.test(h.command)), { type: "command", command: 'sh "${CLAUDE_PLUGIN_ROOT}/bin/wit-node" "${CLAUDE_PLUGIN_ROOT}/dist/hooks/run.js" snapshot', timeout: 5, async: true });
});

// @req TIME-1
test("the timeline shows what was added, updated and removed between snapshots, and first uses, newest first", () => {
  const events = timeline({
    snapshots: [{ at: ago(20), items: [item("skill:a", "1"), item("agent:x")] }, { at: ago(10), items: [item("skill:a", "2"), item("product:codex")] }, { at: ago(8), items: [item("skill:a", null), item("product:codex", "1")] }],
    firstUse: [{ at: ago(9), id: "product:codex", label: "Codex CLI" }, { at: ago(9) + 1000, id: "product:codex", label: "Codex CLI" }],
    tuning: [],
    practices: {},
  });
  assert.deepEqual(events.map((e) => `${Math.round((NOW - e.at) / DAY)}d ${e.kind} ${e.id} ${e.detail ?? ""}`.trim()), [
    "8d updated product:codex ? → 1",
    "8d updated skill:a 2 → ?",
    "9d first-use product:codex",
    "10d added product:codex",
    "10d removed agent:x",
    "10d updated skill:a 1 → 2",
  ]);
  assert.deepEqual(timeline({ snapshots: [{ at: 1, items: [item("skill:a")] }], firstUse: [], tuning: [], practices: {} }), [], "the first snapshot is where history starts");
});

// @req TIME-1
test("first use is read from the store: skills, agents, MCP servers and each product", () => {
  const db = openStore(":memory:");
  const run = (id: string, kind: "skill" | "agent" | "tool", name: string, at: number) => ({ id, kind, name, detail: null, session: "s", branch: null, cwd: null, startedAt: at, durationMs: null, outcome: "ok" as const, toolUseId: null, trigger: null, output: null });
  apply(db, { runs: [run("1", "skill", "ship", ago(5)), run("2", "skill", "ship", ago(4)), run("3", "agent", "scout", ago(3)), run("4", "tool", "mcp__github__list", ago(2)), run("5", "tool", "Read", ago(1))], results: [], prompts: [], usage: [], lastText: null, at: ago(1) });
  apply(db, { runs: [], results: [], prompts: [], usage: [{ session: "c", messageId: "m", model: "gpt-5", branch: null, tokensIn: 1, tokensOut: 1, tokensCached: 0, work: 0, orchestration: 0, text: 0 }], lastText: null, at: ago(6) }, undefined, undefined, "codex");
  apply(db, { runs: [], results: [], prompts: [], usage: [{ session: "w", messageId: "m", model: null, branch: null, tokensIn: 1, tokensOut: 1, tokensCached: 0, work: 0, orchestration: 0, text: 0 }], lastText: null, at: ago(7) }, undefined, undefined, "someday");
  assert.deepEqual(firstUse(db).map((f) => `${f.id} ${f.label} ${Math.round((NOW - f.at) / DAY)}`).sort(), ["agent:scout scout 3", "mcp:github github 2", "product:codex Codex CLI 6", "product:someday someday 7", "skill:ship ship 5"]);
});

// @req TIME-2
test("the tuner's changes and the practices switched on join the same timeline", () => {
  const events = timeline({
    snapshots: [],
    firstUse: [],
    tuning: [{ ts: ago(2) / 1000, change: "guard.mode: warn -> nudge", reason: "big reads" }, { ts: ago(1) / 1000, change: "bash.hint: off -> on" }],
    practices: { tdd: { on: true, since: ago(3) }, research: { on: true, since: ago(3) }, plan: { on: true, since: 0 } },
  });
  assert.deepEqual(events.map((e) => [e.kind, e.id, e.label, e.detail]), [
    ["tuned", "tune:bash.hint", "bash.hint: off -> on", null],
    ["tuned", "tune:guard.mode", "guard.mode: warn -> nudge", "big reads"],
    ["practice-on", "practice:research", "research", null],
    ["practice-on", "practice:tdd", "tdd", null],
  ]);
  const was = process.env.WIT_HOME;
  process.env.WIT_HOME = fixture({ "tuning.json": JSON.stringify({ history: [{ ts: 100, change: "x: 1 -> 2", reason: "r" }] }), "practices/state.json": JSON.stringify({ tdd: { on: true, since: 5000 } }) });
  try {
    const db = openStore(":memory:");
    assert.deepEqual(whatChanged(db).map((e) => e.kind), ["tuned", "practice-on"]);
    process.env.WIT_HOME = fixture({ "tuning.json": JSON.stringify({ history: "bad" }) });
    assert.deepEqual(whatChanged(db), []);
  } finally {
    if (was === undefined) delete process.env.WIT_HOME;
    else process.env.WIT_HOME = was;
  }
});

// @req PROD-12
test("each product's sessions, prompts, replies, tokens and cost in a range, the costliest first", () => {
  const db = openStore(":memory:");
  const use = (product: string, session: string, at: number, model: string | null, tokensIn: number) =>
    apply(db, { runs: [], results: [], prompts: [], usage: [{ session, messageId: `${session}${at}`, model, branch: null, tokensIn, tokensOut: 0, tokensCached: 0, work: 0, orchestration: 0, text: 0 }], lastText: null, at }, undefined, undefined, product);
  use("claude-code", "s1", ago(1), "claude-sonnet-4", 1_000_000);
  use("claude-code", "s2", ago(2), "claude-sonnet-4", 1_000_000);
  use("claude-code", "s2", ago(30), "claude-sonnet-4", 1_000_000);
  use("codex", "c1", ago(1), "gpt-5.6", 1_000_000);
  use("aider", "a1", ago(1), "deepseek-chat", 4000);
  apply(db, { runs: [{ id: "k", kind: "tool", name: "chat", detail: null, session: "p1", branch: null, cwd: null, startedAt: ago(1), durationMs: null, outcome: "ok", toolUseId: null, trigger: null, output: null }], results: [], prompts: [{ session: "p1", at: ago(1), text: "add" }, { session: "p1", at: ago(1) + 1, text: "more" }], usage: [], lastText: null, at: ago(1) }, undefined, undefined, "copilot");
  const row = (r: ReturnType<typeof byProduct>[number]) => [r.family, r.label, r.sessions, r.prompts, r.replies, r.tokens, r.cost, r.approx, r.unpriced];
  assert.deepEqual(byProduct(db, ago(7), NOW).map(row), [
    ["claude-code", "Claude Code", 2, 0, 2, 2_000_000, 6, false, 0],
    ["codex", "Codex CLI", 1, 0, 1, 1_000_000, 1.75, true, 0],
    ["aider", "Aider", 1, 0, 1, 4000, null, false, 4000],
    ["copilot", "GitHub Copilot", 1, 2, 0, null, null, false, 0],
  ]);
  apply(db, { runs: [], results: [], prompts: [{ session: "z", at: ago(1), text: "hi" }], usage: [], lastText: null, at: ago(1) }, undefined, undefined, "someday");
  assert.equal(byProduct(db, ago(7), NOW).find((r) => r.family === ("someday" as never))!.label, "someday");
  assert.deepEqual(byProduct(db, ago(100), ago(50)), []);
});
