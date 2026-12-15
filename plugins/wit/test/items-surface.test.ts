// The agent, skill and hook switches through Wit's surfaces (PRAC-26, PRAC-28): read in
// wit_practices' answer, switched only by the dashboard's same-origin POST or the CLI, never MCP.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { project, TOOLS } from "../src/surfaces/api.ts";
import { main } from "../src/surfaces/cli.ts";
import { handle } from "../src/surfaces/mcp.ts";
import { serveWeb } from "../src/surfaces/server.ts";

const ENV = ["WIT_HOME", "WIT_DB", "CLAUDE_CONFIG_DIR", "WIT_PROJECT", "WIT_PORT", "CLAUDE_PROJECT_DIR"] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-items-surface-")));
const NOW = Date.UTC(2026, 11, 10, 12);
let n = 0;

before(() => {
  process.env.WIT_DB = ":memory:";
  process.env.CLAUDE_CONFIG_DIR = join(tmp, "claude");
  for (const k of ["WIT_PROJECT", "WIT_PORT", "CLAUDE_PROJECT_DIR"]) delete process.env[k];
  mkdirSync(join(tmp, "claude", "skills", "home-skill"), { recursive: true });
  writeFileSync(join(tmp, "claude", "skills", "home-skill", "SKILL.md"), "# home\n");
  writeFileSync(join(tmp, "claude", "settings.json"), JSON.stringify({ permissions: { deny: [] } }));
});
after(() => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  rmSync(tmp, { recursive: true, force: true });
});

/** A project with one skill and one hook, in a fresh data home. */
function proj(name: string) {
  process.env.WIT_HOME = join(tmp, `home${++n}`);
  const root = join(tmp, name);
  mkdirSync(join(root, ".claude", "skills", "lint"), { recursive: true });
  writeFileSync(join(root, ".claude", "skills", "lint", "SKILL.md"), "# lint\n");
  writeFileSync(join(root, ".claude", "settings.json"), `${JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: "bash .claude/hooks/done.sh" }] }] } }, null, 2)}\n`);
  return root;
}
const items = (v: any) => v.items.groups.flatMap((g: any) => g.kinds.flatMap((k: any) => k.items));

// @req PRAC-26
test("the items are part of wit_practices' answer; the switch is a write tool that never reaches MCP", () => {
  const root = proj("api");
  const p = project(root);
  const view = TOOLS.find((t) => t.name === "wit_practices")!.run(p, {}, NOW) as any;
  assert.deepEqual(view.items.groups.map((g: any) => g.key), ["project", "wit", "home"]);
  assert.ok(!("_items" in view.items), "only what the page needs");
  const lint = items(view).find((i: any) => i.name === "lint");
  assert.equal(lint.on, true);
  const t = TOOLS.find((x) => x.name === "wit_item_toggle")!;
  assert.deepEqual([t.write, t.mcp], [true, false]);
  const list = handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { call: () => null }) as any;
  assert.ok(!list.result.tools.some((x: any) => x.name === "wit_item_toggle"));
  const call = handle({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "wit_item_toggle", arguments: { id: lint.id, on: false } } }, { call: () => assert.fail("must not run") }) as any;
  assert.equal(call.result.isError, true);
  const r = t.run(p, { id: lint.id, on: "no", expect: lint.expect }, NOW) as any;
  assert.deepEqual([r.on, r.changed], [false, true], "only a real true switches it on");
  assert.ok(JSON.parse(readFileSync(join(root, ".claude", "settings.json"), "utf8")).permissions.deny.includes("Skill(lint)"));
  assert.equal("state" in r, false, "the answer leaves Wit's bookkeeping out");
  const back = t.run(p, { id: lint.id, on: true }, NOW + 1) as any;
  assert.equal(back.restored, "bytes", "the record was kept between calls");
});

// @req PRAC-26
test("the dashboard switches an item only by a same-origin POST with Wit's header, and refuses a home item", async () => {
  const root = proj("web");
  const file = join(root, ".claude", "settings.json");
  const before = readFileSync(file, "utf8");
  const s = await serveWeb({ root, port: 0 });
  const port = (s.address() as { port: number }).port;
  const view = await (await fetch(`http://127.0.0.1:${port}/api/wit_practices`)).json();
  const hook = items(view).find((i: any) => i.name === "done");
  const home = items(view).find((i: any) => i.name === "home-skill");
  assert.equal(home.readOnly, true);
  const url = `http://127.0.0.1:${port}/api/wit_item_toggle`;
  const hdr = { "content-type": "application/json", "x-wit": "1" };
  const body = JSON.stringify({ id: hook.id, on: false, expect: hook.expect });
  assert.equal((await fetch(url)).status, 405);
  assert.equal((await fetch(url, { method: "POST", body })).status, 403);
  assert.equal(readFileSync(file, "utf8"), before);
  const ok = await fetch(url, { method: "POST", headers: hdr, body });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { id: hook.id, on: false, changed: true, files: [file, join(root, ".claude", "wit-disabled-hooks.json")], restored: "edit", warning: null });
  assert.equal(JSON.parse(readFileSync(file, "utf8")).hooks.Stop, undefined);
  const bad = await fetch(url, { method: "POST", headers: hdr, body: JSON.stringify({ id: home.id, on: false }) });
  assert.equal(bad.status, 409, "a refused change is a conflict, not a server failure");
  assert.match((await bad.json()).error, /home folder/);
  const stale = await fetch(url, { method: "POST", headers: hdr, body: JSON.stringify({ id: hook.id, on: true, expect: hook.expect }) });
  assert.equal(stale.status, 409);
  assert.match((await stale.json()).error, /changed since you saw it/);
  s.closeAllConnections();
  await new Promise((r) => s.close(r));
});

// @req PRAC-28 PRAC-25
test("wit items lists, switches and undoes, and refuses what it can't do", async () => {
  const root = proj("cli");
  const file = join(root, ".claude", "settings.json");
  const before = readFileSync(file, "utf8");
  const out: string[] = [];
  const err: string[] = [];
  const codes: number[] = [];
  const io = { log: (l: string) => void out.push(l), error: (l: string) => void err.push(l), status: () => {}, open: () => {}, exit: (c: number) => void codes.push(c) };
  const run = (...argv: string[]) => main([...argv, "--project", root], io);
  await run("items");
  const list = out.pop()!;
  assert.match(list, /^This project: \d+ of \d+ on/);
  assert.match(list, /\nWit: \d+ of \d+ on/);
  assert.match(list, /This project: 2 of 2 on/);
  const id = /\[on] +skill +lint +(skill:project:[0-9a-f]{12})/.exec(list)![1]!;
  await run("items", "list");
  assert.equal(out.pop(), list);
  await run("items", "off", id);
  assert.equal(out.pop(), `lint off in this project (${file}). Takes effect in your next session. Undo: wit undo item:${id}`);
  await run("items", "off", id);
  assert.equal(out.pop(), "lint is off already.");
  await run("undo", `item:${id}`);
  assert.match(out.pop()!, /Restored .*settings\.json exactly as it was/);
  assert.equal(readFileSync(file, "utf8"), before);
  const start = /\[on] +hook +session_start +(hook:wit:[0-9a-f]{12})/.exec(list)![1]!;
  await run("items", "off", start);
  assert.match(out.pop()!, /^session_start off in this project/);
  assert.match(err.pop()!, /stops collecting/);
  await run("items", "on", start);
  assert.match(out.pop()!, /^session_start on in this project/);
  await run("items", "on");
  assert.deepEqual([err.pop(), codes.pop()], ["Usage: wit items [list | on <id> | off <id>]", 2]);
  await run("items", "nonsense");
  assert.deepEqual([err.pop(), codes.pop()], ["Usage: wit items [list | on <id> | off <id>]", 2]);
  await run("items", "on", "skill:project:000000000000");
  assert.match(err.pop()!, /Unknown item/);
  assert.equal(codes.pop(), 1);
});
