// `wit audit` and `wit tokens` (IMPR-7, COST-1).
import assert from "node:assert/strict";
import { mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { Wit } from "./hooks-helpers.ts";

const areas = (w: Wit) => new Set(w.audit().map((f) => f.area));
const write = (path: string, text: string) => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
};

// @req COST-1
test("the token report says so when there's no data", () => {
  assert.match(new Wit().tokens(), /No metrics yet/);
});

// @req COST-1
test("the token report's fields", () => {
  const w = new Wit();
  w.appendEvents(
    { e: "session", s: "a", in: 100, cr: 300, cc: 100, out: 10, turns: 2 },
    { e: "tool", s: "a", t: "Read", b: 5000 },
    { e: "guard", s: "a", r: "read", d: "deny" },
    { e: "compact", s: "a" },
  );
  w.setTuning({ history: [{ change: "x", reason: "y" }] });
  const rep = JSON.parse(w.tokens());
  assert.equal(rep.sessions, 1);
  assert.equal(rep.cache_hit_rate, 0.6);
  assert.deepEqual(rep.top_tool_outputs_kb, { Read: 5 });
  assert.deepEqual(rep.guard_outcomes, { "read:deny": 1 });
  assert.equal(rep.compactions, 1);
  assert.deepEqual(rep.recent_tuning_changes, [{ change: "x", reason: "y" }]);
});

// @req IMPR-7
test("a clean project has no findings", () => {
  const w = new Wit();
  rmSync(w.big);
  assert.deepEqual(w.audit(), []);
});

// @req IMPR-7
test("an oversized CLAUDE.md counts its imports", () => {
  const w = new Wit();
  w.makeFile("CLAUDE.md", 10, "@docs.md\n");
  w.makeFile("docs.md", 3000, "lots of reference text here\n");
  const f = w.audit().find((x) => x.area === "memory")!;
  assert.match(f.message, /via @imports/);
  assert.equal(f.severity, "high");
});

// @req IMPR-7
test("many MCP servers are a finding", () => {
  const w = new Wit();
  writeFileSync(join(w.work, ".mcp.json"), JSON.stringify({ mcpServers: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((i) => [`s${i}`, {}])) }));
  assert.ok(areas(w).has("mcp"));
});

// @req IMPR-7
test("an agent without a model and a long skill description are findings", () => {
  const w = new Wit();
  write(join(w.work, ".claude", "agents", "a.md"), "---\nname: a\ndescription: d\n---\nbody\n");
  write(join(w.work, ".claude", "skills", "s", "SKILL.md"), `---\nname: s\ndescription: ${"x".repeat(500)}\n---\n`);
  const msgs = w.audit().map((f) => f.message).join(" ");
  assert.match(msgs, /no `model:` set/);
  assert.match(msgs, /description is 500 chars/);
});

// @req IMPR-7
test("generated files are a finding unless denied", () => {
  const w = new Wit();
  w.makeFile("package-lock.json", 10);
  assert.ok(areas(w).has("files"));
  write(join(w.work, ".claude", "settings.json"), JSON.stringify({ permissions: { deny: ["Read(./package-lock.json)", "Read(./secret_customer_file.py)"] } }));
  assert.ok(!areas(w).has("files"));
});

// @req IMPR-7
test("MCP servers from the user config for this project count", () => {
  const w = new Wit();
  const p = { mcpServers: { p1: {}, p2: {}, p3: {} } };
  writeFileSync(
    join(w.env.HOME!, ".claude.json"),
    JSON.stringify({ mcpServers: { g1: {}, g2: {}, g3: {} }, projects: { [realpathSync(w.work)]: p, [resolve(w.work)]: p } }),
  );
  assert.match(w.audit().find((f) => f.area === "mcp")!.message, /6 MCP servers/);
});

// @req IMPR-7
test("inline code blocks and a long skill file are findings", () => {
  const w = new Wit();
  w.makeFile("CLAUDE.md", 6, "```\ncode\n```\n");
  write(join(w.work, ".claude", "skills", "big", "SKILL.md"), "---\nname: big\ndescription: d\n---\n" + "line\n".repeat(600));
  const msgs = w.audit().map((f) => f.message).join(" ");
  assert.match(msgs, /6 code blocks/);
  assert.match(msgs, /SKILL.md: 604 lines/);
});

// @req IMPR-7 HOOK-6
test("malformed configs don't crash the audit", () => {
  const w = new Wit();
  writeFileSync(join(w.work, ".mcp.json"), "{bad");
  writeFileSync(join(w.env.HOME!, ".claude.json"), "{bad");
  assert.ok(Array.isArray(w.audit()));
});

// @req IMPR-7
test("findings are ranked by severity", () => {
  const w = new Wit();
  w.makeFile("CLAUDE.md", 3000, "lots of reference text here\n");
  w.makeFile("package-lock.json", 10);
  const order: Record<string, number> = { high: 0, medium: 1, low: 2, info: 3 };
  const sev = w.audit().map((f) => f.severity);
  assert.deepEqual(sev, [...sev].sort((a, b) => order[a]! - order[b]!));
});
