// The router's switch and files, its API tools, the CLI, and the real hook run beside the replay
// (ROUTE-1–ROUTE-4, ROUTE-6, ROUTE-8–ROUTE-10, ROUTE-12).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { handle } from "../src/surfaces/mcp.ts";
import { replay, type Rules, routerReport } from "../src/analyze/router.ts";
import { main } from "../src/surfaces/cli.ts";
import { project, refresh, TOOLS } from "../src/surfaces/api.ts";
import { isEnabled, readDecisions, readRules, readTuning, routerDir, routerSummary, setRouter, syncRouter, withRouterHook, writeTuning } from "../src/surfaces/router.ts";
import { serveWeb } from "../src/surfaces/server.ts";
import { slug } from "../src/core/paths.ts";
import { PLUGIN } from "./hooks-helpers.ts";

const ENV = ["WIT_HOME", "WIT_DB", "WIT_PROJECT", "CLAUDE_CONFIG_DIR", "WIT_PORT", "CLAUDE_PROJECT_DIR"] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-router-")));
const claude = join(tmp, "claude");
const settingsFile = join(claude, "settings.json");
const NOW = Date.UTC(2026, 11, 8, 12);

before(() => {
  process.env.WIT_HOME = join(tmp, "data");
  process.env.WIT_DB = ":memory:";
  process.env.CLAUDE_CONFIG_DIR = claude;
  for (const k of ["WIT_PROJECT", "WIT_PORT", "CLAUDE_PROJECT_DIR"]) delete process.env[k];
  mkdirSync(claude, { recursive: true });
});
after(() => {
  for (const k of ENV) if (saved[k] === undefined) delete process.env[k];
  else process.env[k] = saved[k];
  rmSync(tmp, { recursive: true, force: true });
});
const reset = () => {
  rmSync(routerDir(), { recursive: true, force: true });
  rmSync(settingsFile, { force: true });
  rmSync(join(process.env.WIT_HOME!, "backups"), { recursive: true, force: true });
};
const settings = () => JSON.parse(readFileSync(settingsFile, "utf8"));
const OLD = { hooks: [{ type: "command", command: "python3 ~/.claude/hooks/route-prompt.py", timeout: 20 }] };
const OTHER = { hooks: [{ type: "command", command: "node other.js" }] };
const routerEntries = (s: any) => s.hooks.UserPromptSubmit.filter((e: any) => /router\/route-prompt\.py/.test(e.hooks[0].command));

// @req ROUTE-9
test("turning the router on installs its hook, backs settings up and replaces an older standalone entry", () => {
  reset();
  const fresh = setRouter(true, NOW);
  assert.deepEqual([fresh.enabled, fresh.settings, fresh.backup], [true, settingsFile, null], "no settings file: nothing to back up");
  assert.ok(isEnabled());
  assert.equal(routerEntries(settings()).length, 1);
  assert.equal(settings().hooks.UserPromptSubmit[0].hooks[0].timeout, 20);
  assert.ok(existsSync(join(routerDir(), "route-prompt.py")) && existsSync(join(routerDir(), "rules.json")));

  const before = { model: "sonnet", hooks: { UserPromptSubmit: [OLD, OTHER], PreToolUse: [OTHER] } };
  writeFileSync(settingsFile, JSON.stringify(before));
  const again = setRouter(true, NOW + 1);
  assert.ok(again.backup && JSON.parse(readFileSync(again.backup, "utf8")).hooks.UserPromptSubmit.length === 2, "the old file, as it was");
  const s = settings();
  assert.equal(s.model, "sonnet");
  assert.deepEqual(s.hooks.PreToolUse, [OTHER]);
  assert.equal(s.hooks.UserPromptSubmit.length, 2, "the old router entry is gone: a prompt is routed once");
  assert.deepEqual(s.hooks.UserPromptSubmit[0], OTHER);
  assert.equal(routerEntries(s).length, 1);

  const text = readFileSync(settingsFile, "utf8");
  const third = setRouter(true, NOW + 2);
  assert.equal(third.backup, null, "already in place: no second backup");
  assert.equal(readFileSync(settingsFile, "utf8"), text);
  assert.equal(readdirSync(join(process.env.WIT_HOME!, "backups")).length, 1);
});

// @req ROUTE-9
test("the hook list is rebuilt whatever shape settings had, and settings that are not JSON are left alone", () => {
  assert.equal(JSON.parse(withRouterHook(null)!).hooks.UserPromptSubmit.length, 1);
  assert.equal(JSON.parse(withRouterHook(JSON.stringify({ hooks: { UserPromptSubmit: "nope" } }))!).hooks.UserPromptSubmit.length, 1);
  assert.equal(JSON.parse(withRouterHook(JSON.stringify({ hooks: { Stop: [] } }))!).hooks.Stop.length, 0);
  assert.equal(JSON.parse(withRouterHook(JSON.stringify({ hooks: { UserPromptSubmit: [{ nothing: true }, { hooks: [{ command: 7 }] }, { hooks: [null] }, null] } }))!).hooks.UserPromptSubmit.length, 5, "entries that are not command hooks are kept");
  assert.equal(withRouterHook("{nope"), null);
  assert.equal(withRouterHook("[1]"), null);
  reset();
  writeFileSync(settingsFile, "{nope");
  assert.throws(() => setRouter(true, NOW), /not valid JSON/);
  assert.equal(readFileSync(settingsFile, "utf8"), "{nope", "left as it was");
  assert.ok(!isEnabled() && !existsSync(join(routerDir(), "route-prompt.py")), "nothing installed");
});

// @req ROUTE-1
test("turning the router off removes the flag and nothing else", () => {
  reset();
  setRouter(true, NOW);
  const off = setRouter(false, NOW);
  assert.deepEqual([off.enabled, off.settings, off.backup], [false, null, null]);
  assert.ok(!isEnabled());
  assert.equal(routerEntries(settings()).length, 1, "the hook stays installed; it does nothing while the flag is absent");
  assert.equal(setRouter(false, NOW).enabled, false, "off twice is fine");
});

// ---------------------------------------------------------------- an install kept up to date, and safe to delete

const scriptAt = () => join(routerDir(), "route-prompt.py");
/** The entry 2.16.0 wrote: python3 on the script, whether or not it is there. */
const unguarded = () => ({ hooks: [{ type: "command", command: `python3 "${scriptAt()}"`, timeout: 20 }] });
const backups = () => (existsSync(join(process.env.WIT_HOME!, "backups")) ? readdirSync(join(process.env.WIT_HOME!, "backups")) : []);
/** A released Wit's router folder, its script and rules saying which. */
function release(name: string) {
  const dir = join(tmp, `release-${name}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "route-prompt.py"), `# ${name}\n`);
  writeFileSync(join(dir, "rules.json"), `{"from": "${name}"}`);
  return dir;
}
const installed = () => ["route-prompt.py", "rules.json"].map((f) => readFileSync(join(routerDir(), f), "utf8"));
const bytesOf = (dir: string) => ["route-prompt.py", "rules.json"].map((f) => readFileSync(join(dir, f), "utf8"));

// @req ROUTE-12
test("with Wit's data home gone, only the router's rules gone, or no prompt given, its hook in settings.json exits 0 and prints nothing", () => {
  for (const on of [true, false]) {
    reset();
    setRouter(true, NOW);
    if (!on) setRouter(false, NOW);
    const command = settings().hooks.UserPromptSubmit[0].hooks[0].command as string;
    const run = (input = JSON.stringify({ prompt: "!opus redesign the cache layer" })) => {
      const r = spawnSync("sh", ["-c", command], { input, env: { ...process.env, ROUTER_DISABLE_LLM: "1" }, encoding: "utf8" });
      return [r.status, r.stdout, r.stderr];
    };
    const [status, out, err] = run();
    assert.deepEqual([status, err], [0, ""]);
    assert.equal(String(out).includes("deep-reasoner"), on, "installed, it routes while on and is silent while off");
    for (const input of ["[]", "null", '{"prompt": 5}']) assert.deepEqual(run(input), [0, "", ""], `not a prompt: ${input}`);
    rmSync(join(routerDir(), "rules.json"));
    assert.deepEqual(run(), [0, "", ""], "no rules");
    const home = process.env.WIT_HOME!;
    renameSync(home, `${home}-gone`);
    assert.deepEqual(run(), [0, "", ""], "no data home");
    rmSync(`${home}-gone`, { recursive: true });
  }
});

// @req ROUTE-9 ROUTE-12
test("turning the router on replaces the 2.16.0 unguarded entry, and leaves the other hooks beside it in place", () => {
  reset();
  const other = { type: "command", command: "node mine.js" };
  const text = JSON.stringify({ hooks: { UserPromptSubmit: [unguarded(), { matcher: "", hooks: [unguarded().hooks[0], other] }] } });
  const list = JSON.parse(withRouterHook(text)!).hooks.UserPromptSubmit;
  assert.deepEqual(list[0], { matcher: "", hooks: [other] });
  assert.equal(list.length, 2);
  assert.match(list[1].hooks[0].command, /^\[ -f ".*route-prompt\.py" \] \|\| exit 0; exec python3 ".*route-prompt\.py"$/);
});

// @req ROUTE-2 ROUTE-9 ROUTE-12
test("an installed router is brought up to the shipped script, rules and hook entry without being switched", () => {
  for (const on of [true, false]) {
    reset();
    mkdirSync(routerDir(), { recursive: true });
    writeFileSync(scriptAt(), "# 2.16.0\n");
    writeFileSync(join(routerDir(), "rules.json"), "{}");
    if (on) writeFileSync(join(routerDir(), "enabled"), "");
    const before = JSON.stringify({ model: "sonnet", hooks: { UserPromptSubmit: [unguarded(), OTHER] } });
    writeFileSync(settingsFile, before);
    const r = syncRouter(NOW);
    assert.deepEqual([r.files, r.settings], [true, settingsFile]);
    assert.deepEqual(installed(), bytesOf(join(PLUGIN, "router")));
    assert.equal(isEnabled(), on, "the switch is as it was");
    assert.equal(routerEntries(settings()).length, 1);
    assert.match(routerEntries(settings())[0].hooks[0].command, /\|\| exit 0; exec python3/);
    assert.deepEqual([settings().model, settings().hooks.UserPromptSubmit[0]], ["sonnet", OTHER]);
    assert.equal(readFileSync(r.backup!, "utf8"), before, "the old settings, as they were");
    const text = readFileSync(settingsFile, "utf8");
    assert.deepEqual(syncRouter(NOW + 1), { files: false, settings: null, backup: null }, "the second start changes nothing");
    assert.equal(readFileSync(settingsFile, "utf8"), text);
    assert.equal(backups().length, 1);
    assert.deepEqual(readdirSync(routerDir()).filter((f) => f.endsWith(".tmp")), []);
  }
});

// @req ROUTE-9 ROUTE-12
test("bringing the router up to date installs nothing that wasn't there", () => {
  reset();
  assert.deepEqual(syncRouter(NOW), { files: false, settings: null, backup: null });
  assert.ok(!existsSync(routerDir()) && !existsSync(settingsFile));

  // Someone else's hooks only, an older standalone router's included: that entry goes only when a person turns Wit's on.
  const others = JSON.stringify({ hooks: { UserPromptSubmit: [OLD, OTHER] } });
  writeFileSync(settingsFile, others);
  syncRouter(NOW);
  assert.equal(readFileSync(settingsFile, "utf8"), others);

  // A script whose hook was taken out of settings by hand: the script is refreshed, the hook stays out.
  mkdirSync(routerDir(), { recursive: true });
  writeFileSync(scriptAt(), "# 2.16.0\n");
  assert.deepEqual(syncRouter(NOW), { files: true, settings: null, backup: null });
  assert.equal(readFileSync(settingsFile, "utf8"), others);

  // The data home deleted, its old entry left behind (it blocks every prompt): the entry is made safe, no script comes back.
  reset();
  writeFileSync(settingsFile, JSON.stringify({ hooks: { UserPromptSubmit: [unguarded()] } }));
  assert.ok(syncRouter(NOW).backup);
  assert.match(settings().hooks.UserPromptSubmit[0].hooks[0].command, /\|\| exit 0;/);
  assert.ok(!existsSync(routerDir()));
});

// @req ROUTE-9 ROUTE-12
test("the settings file is left alone when it isn't valid JSON, or when only the files are asked for", () => {
  for (const [text, entry] of [["{nope", true], [JSON.stringify({ hooks: { UserPromptSubmit: [unguarded()] } }), false]] as const) {
    reset();
    mkdirSync(routerDir(), { recursive: true });
    writeFileSync(scriptAt(), "# 2.16.0\n");
    writeFileSync(settingsFile, text);
    assert.deepEqual(syncRouter(NOW, { entry }), { files: true, settings: null, backup: null });
    assert.equal(readFileSync(settingsFile, "utf8"), text);
    assert.deepEqual(backups(), []);
  }
});

// @req ROUTE-9
test("an older Wit never replaces a newer installed copy, and a newer one replaces an older", () => {
  reset();
  const [old, next] = [release("2.16.1"), release("2.17.0")];
  mkdirSync(routerDir(), { recursive: true });
  writeFileSync(scriptAt(), "# 2.16.0\n");
  assert.equal(syncRouter(NOW, { from: old, version: "2.16.1" }).files, true, "no version beside it: older than any that writes one");
  assert.equal(syncRouter(NOW, { from: next, version: "2.17.0" }).files, true);
  writeFileSync(settingsFile, JSON.stringify({ hooks: { UserPromptSubmit: [unguarded()] } }));
  assert.deepEqual(syncRouter(NOW, { from: old, version: "2.16.1" }), { files: false, settings: null, backup: null }, "nor its hook entry");
  assert.deepEqual(installed(), bytesOf(next));
  // Half an install is no newer copy: the Wit that starts completes it with its own.
  rmSync(join(routerDir(), "rules.json"));
  assert.equal(syncRouter(NOW, { from: old, version: "2.16.1" }).files, true);
  assert.deepEqual(installed(), bytesOf(old));
});

// @req ROUTE-9 ROUTE-12
test("a start leaves one router entry where there were two, and leaves a hand-changed one alone", () => {
  const changed = { hooks: [{ type: "command", command: `ROUTER_TIMEOUT=5 python3 "${scriptAt()}"`, timeout: 20 }] };
  for (const extra of [null, changed]) {
    reset();
    setRouter(true, NOW);
    const [today] = settings().hooks.UserPromptSubmit;
    const twice = JSON.stringify({ hooks: { UserPromptSubmit: [today, OTHER, extra ?? today] } });
    writeFileSync(settingsFile, twice);
    assert.equal(readFileSync(syncRouter(NOW + 1).backup!, "utf8"), twice);
    assert.deepEqual(settings().hooks.UserPromptSubmit, [OTHER, today], "a prompt is routed once");
  }
  const own = JSON.stringify({ hooks: { UserPromptSubmit: [changed, OTHER] } });
  writeFileSync(settingsFile, own);
  assert.deepEqual(syncRouter(NOW + 2), { files: false, settings: null, backup: null });
  assert.equal(readFileSync(settingsFile, "utf8"), own, "the person's own command, kept");
});

// @req ROUTE-12
test("settings.json keeps its permissions and stays the link it was", () => {
  const umask = process.umask(0o022);
  try {
    for (const mode of [0o600, 0o664]) {
      reset();
      const real = join(tmp, "dotfiles-settings.json");
      writeFileSync(real, JSON.stringify({ hooks: { UserPromptSubmit: [unguarded()] } }));
      chmodSync(real, mode);
      symlinkSync(real, settingsFile);
      assert.ok(syncRouter(NOW).backup);
      assert.ok(lstatSync(settingsFile).isSymbolicLink());
      assert.match(readFileSync(real, "utf8"), /\|\| exit 0;/);
      assert.equal(statSync(real).mode & 0o777, mode, mode.toString(8));
    }
  } finally {
    process.umask(umask);
  }
});

// @req ROUTE-12
test("a settings.json link whose target doesn't exist yet stays a link, and the settings are written where it leads", () => {
  reset();
  const dotfiles = join(tmp, "dotfiles");
  mkdirSync(dotfiles, { recursive: true });
  // A link to a link, each written from its own folder, and nothing at the end of them.
  symlinkSync("settings.json", join(dotfiles, "current.json"));
  symlinkSync(join("..", "dotfiles", "current.json"), settingsFile);
  assert.equal(setRouter(true, NOW).backup, null);
  assert.ok(lstatSync(settingsFile).isSymbolicLink());
  assert.ok(lstatSync(join(dotfiles, "current.json")).isSymbolicLink());
  assert.equal(routerEntries(JSON.parse(readFileSync(join(dotfiles, "settings.json"), "utf8"))).length, 1);
  assert.deepEqual(readdirSync(dotfiles).sort(), ["current.json", "settings.json"], "no temporary file left");
  // The folder is a link too, so `..` in the link inside it starts from where the folder really is.
  const packs = join(tmp, "packs");
  mkdirSync(join(packs, "claude"), { recursive: true });
  symlinkSync(join("..", "shared.json"), join(packs, "claude", "settings.json"));
  symlinkSync(join(packs, "claude"), join(tmp, "linked-claude"));
  setRouter(true, NOW, join(tmp, "linked-claude"));
  assert.deepEqual(readdirSync(packs).sort(), ["claude", "shared.json"]);
  // Links that lead back to themselves lead nowhere: refused by the system, and left as they are.
  reset();
  symlinkSync(settingsFile, settingsFile);
  assert.throws(() => setRouter(true, NOW), { code: "ELOOP" });
  assert.ok(lstatSync(settingsFile).isSymbolicLink());
});

// @req ROUTE-12
test("a router that can't be brought up to date stops nothing", () => {
  reset();
  mkdirSync(join(routerDir(), "rules.json"), { recursive: true });
  writeFileSync(scriptAt(), "# 2.16.0\n");
  assert.deepEqual(syncRouter(NOW), { files: false, settings: null, backup: null });
});

// @req ROUTE-12
test("wit serve and wit router bring an installed router up to date and say when they changed settings.json", async () => {
  const root = join(tmp, "start");
  mkdirSync(root, { recursive: true });
  for (const argv of [["serve", "--port", "0"], ["router"], ["router", "off"], ["router", "tune"]]) {
    reset();
    mkdirSync(routerDir(), { recursive: true });
    writeFileSync(scriptAt(), "# 2.16.0\n");
    writeFileSync(settingsFile, JSON.stringify({ hooks: { UserPromptSubmit: [unguarded()] } }));
    for (const said of [true, false]) {
      const status: string[] = [];
      const io = { log: () => {}, error: (l: string) => assert.fail(l), status: (t: string) => void status.push(t), open: () => {}, exit: (c: number) => assert.fail(String(c)) };
      const server = (await main([...argv, "--project", root], io)) as { closeAllConnections(): void; close(f: () => void): void } | undefined;
      if (server) {
        server.closeAllConnections();
        await new Promise<void>((r) => server.close(r));
      }
      assert.equal(status.some((t) => /^Updated the router's hook in .*settings\.json \(backup: .*settings-router-\d+\.json\)\.\n$/.test(t)), said, `${argv.join(" ")}: ${status.join("")}`);
    }
    assert.deepEqual(installed(), bytesOf(join(PLUGIN, "router")), argv.join(" "));
    assert.ok(!isEnabled());
  }
});

// @req ROUTE-6 ROUTE-9
test("tuning, the decision log and the shipped rules are read from Wit's data home", () => {
  reset();
  assert.deepEqual(readDecisions(), []);
  assert.deepEqual(readTuning(), { min_conf: 0.7, examples: [] });
  mkdirSync(routerDir(), { recursive: true });
  writeFileSync(join(routerDir(), "tuning.json"), "{nope");
  assert.deepEqual(readTuning(), { min_conf: 0.7, examples: [] });
  writeFileSync(join(routerDir(), "tuning.json"), JSON.stringify({ min_conf: "high", examples: "many" }));
  assert.deepEqual(readTuning(), { min_conf: 0.7, examples: [] });
  writeTuning({ min_conf: 0.8, examples: [{ prompt: "p", route: "opus", why: "w" }] }, [], NOW);
  assert.deepEqual(readTuning(), { min_conf: 0.8, examples: [{ prompt: "p", route: "opus", why: "w" }] });
  assert.ok(!existsSync(join(routerDir(), "tuning-history.jsonl")), "no notes, no history");
  writeTuning({ min_conf: 0.75, examples: [] }, ["one", "two"], NOW);
  writeTuning({ min_conf: 0.7, examples: [] }, ["three"], NOW + 1000);
  const hist = readFileSync(join(routerDir(), "tuning-history.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l).text);
  assert.deepEqual(hist, ["one", "two", "three"]);
  writeFileSync(join(routerDir(), "route.jsonl"), `${JSON.stringify({ ts: "2026-12-08T10:00:00", source: "llm", route: "main", prompt: "x" })}\n`);
  assert.equal(readDecisions().length, 1);
  assert.equal(readRules().rules[0]!.id, "2a");
});

// @req ROUTE-10
test("the CLI summary says whether the router is on, what it would have saved and how reroutes scored", () => {
  const rules = readRules();
  const empty = routerReport({ tasks: [], decisions: [], rules, tuning: readTuning(), enabled: false, now: NOW });
  assert.match(routerSummary(empty), /^Router off\. 0 prompts, \$0\.00 spent\.\nWould have saved: \$0\.00 router only, \$0\.00 with the session on Sonnet \(\$0\.00 in the last 7 days\)\.\nReally saved: \$0\.00 across 0 reroutes\.$/);
  const scored = { ...empty, enabled: true, quality: { ...empty.quality, avg: 87 }, real: { saved: 1.5, rerouted: 4 } };
  assert.match(routerSummary(scored), /^Router on\./);
  assert.match(routerSummary(scored), /across 4 reroutes, scoring 87\/100\.$/);
});

// @req ROUTE-8
test("reading the router is read-only; switching and tuning it are write tools that never reach MCP", () => {
  const read = TOOLS.find((t) => t.name === "wit_router")!;
  assert.ok(!read.write && read.mcp !== false);
  const list = handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { call: () => null }) as any;
  const names = list.result.tools.map((t: any) => t.name);
  assert.ok(names.includes("wit_router"));
  for (const name of ["wit_router_toggle", "wit_router_tune"]) {
    const t = TOOLS.find((x) => x.name === name)!;
    assert.deepEqual([t.write, t.mcp], [true, false], name);
    assert.ok(!names.includes(name), `${name} listed over MCP`);
    const call = handle({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: { on: true } } }, { call: () => assert.fail("must not run") }) as any;
    assert.equal(call.result.isError, true);
  }
  reset();
  const root = join(tmp, "proj");
  mkdirSync(root, { recursive: true });
  const p = project(root);
  const report = read.run(p, {}, NOW) as ReturnType<typeof routerReport>;
  assert.deepEqual([report.enabled, report.prompts, report.since], [false, 0, null]);
  const toggle = TOOLS.find((t) => t.name === "wit_router_toggle")!;
  assert.equal((toggle.run(p, { on: true }, NOW) as any).enabled, true);
  assert.equal((read.run(p, {}, NOW) as any).enabled, true);
  assert.equal((toggle.run(p, { on: "yes" }, NOW) as any).enabled, false, "only a real true switches it on");
  const tune = TOOLS.find((t) => t.name === "wit_router_tune")!.run(p, {}, NOW) as any;
  assert.deepEqual([tune.min_conf, tune.examples, tune.notes], [0.7, 0, []]);
  assert.ok(existsSync(join(routerDir(), "tuning.json")));
});

// @req ROUTE-8
test("the dashboard switches the router only by a same-origin POST with Wit's header", async () => {
  reset();
  const root = join(tmp, "web");
  mkdirSync(root, { recursive: true });
  const s = await serveWeb({ root, port: 0 });
  const port = (s.address() as { port: number }).port;
  const url = `http://127.0.0.1:${port}/api/wit_router_toggle`;
  const hdr = { "content-type": "application/json", "x-wit": "1" };
  assert.equal((await fetch(url)).status, 405, "a link or an image can't switch it");
  assert.equal((await fetch(url, { method: "POST", body: JSON.stringify({ on: true }) })).status, 403);
  assert.equal((await fetch(url, { method: "POST", headers: { ...hdr, origin: "https://evil.example" }, body: JSON.stringify({ on: true }) })).status, 403);
  assert.ok(!isEnabled());
  const ok = await fetch(url, { method: "POST", headers: { ...hdr, origin: `http://localhost:${port}` }, body: JSON.stringify({ on: true }) });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).enabled, true);
  assert.ok(isEnabled());
  const view = await (await fetch(`http://127.0.0.1:${port}/api/wit_router`)).json();
  assert.equal(view.enabled, true);
  writeFileSync(settingsFile, "{nope");
  const bad = await fetch(url, { method: "POST", headers: hdr, body: JSON.stringify({ on: true }) });
  assert.equal(bad.status, 409, "a refused change is a conflict");
  assert.match((await bad.json()).error, /not valid JSON/);
  s.closeAllConnections();
  await new Promise((r) => s.close(r));
});

// @req ROUTE-6 ROUTE-10
test("wit router prints the summary, switches the router, lets it learn and refuses what it can't do", async () => {
  reset();
  const root = join(tmp, "cli");
  mkdirSync(root, { recursive: true });
  const out: string[] = [];
  const err: string[] = [];
  const codes: number[] = [];
  const io = { log: (l: string) => void out.push(l), error: (l: string) => void err.push(l), status: () => {}, open: () => {}, exit: (c: number) => void codes.push(c) };
  const run = (...argv: string[]) => main([...argv, "--project", root], io);
  await run("router");
  assert.match(out.pop()!, /^Router off\. 0 prompts/);
  await run("router", "status");
  assert.match(out.pop()!, /^Router off\./);
  await run("router", "on");
  assert.match(out.pop()!, new RegExp(`^Router on\\. Hook installed in ${settingsFile.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.$`));
  assert.ok(isEnabled());
  writeFileSync(settingsFile, JSON.stringify({ model: "opus" }));
  await run("router", "on");
  assert.match(out.pop()!, /\(backup: .*settings-router-\d+\.json\)\.$/);
  await run("router", "tune");
  assert.match(out.pop()!, /^Confidence threshold 0\.70, 0 precedents\.$/);
  await run("router", "off");
  assert.equal(out.pop(), "Router off.");
  assert.ok(!isEnabled());
  await run("router", "nonsense");
  assert.deepEqual([err.pop(), codes.pop()], ["Usage: wit router [status | on | off | tune]", 2]);
  writeFileSync(settingsFile, "{nope");
  await run("router", "on");
  assert.match(err.pop()!, /not valid JSON/);
  assert.equal(codes.pop(), 1);
});

// ---------------------------------------------------------------- the real hook

const HOOK = join(PLUGIN, "router", "route-prompt.py");
const rules: Rules = JSON.parse(readFileSync(join(PLUGIN, "router", "rules.json"), "utf8"));
function hook(prompt: string, env: Record<string, string> = {}, enabled = true, transcript?: string) {
  const home = mkdtempSync(join(tmp, "hook-"));
  mkdirSync(join(home, "router"), { recursive: true });
  if (enabled) writeFileSync(join(home, "router", "enabled"), "");
  const clean: Record<string, string | undefined> = { ...process.env, ...env, WIT_HOME: home };
  delete clean.ANTHROPIC_API_KEY;
  const r = spawnSync("python3", [HOOK], { input: JSON.stringify({ prompt, session_id: "s1", transcript_path: transcript }), env: clean, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const log = existsSync(join(home, "router", "route.jsonl")) ? readFileSync(join(home, "router", "route.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
  return { context: r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : null, log };
}
const sessionOn = (model: string) => {
  const f = join(tmp, `t-${model}.jsonl`);
  writeFileSync(f, `${JSON.stringify({ type: "assistant", message: { model, content: [{ type: "text", text: "Earlier answer." }] } })}\n`);
  return f;
};

// @req ROUTE-1
test("the hook does nothing, and logs nothing, until the router is switched on", () => {
  const off = hook("!opus redesign the cache layer", {}, false);
  assert.deepEqual([off.context, off.log], [null, []]);
  const on = hook("!opus redesign the cache layer");
  assert.match(on.context!, /deep-reasoner subagent \(opus\)/);
  assert.equal(on.log[0].source, "override");
});

// @req ROUTE-3
test("Haiku's route is injected only when confident, not main, and not the model the session already runs on", () => {
  const ask = "work out why the nightly job hangs only on Tuesdays";
  const fake = (route: string, confidence: number) => ({ ROUTER_FAKE_LLM: JSON.stringify({ route, confidence, reason: "hard" }) });
  const sure = hook(ask, fake("opus", 0.95), true, sessionOn("claude-sonnet-5-5"));
  assert.match(sure.context!, /^Route: delegate to the deep-reasoner subagent \(opus\) — hard\. If the delegated attempt fails/);
  assert.deepEqual([sure.log[0].source, sure.log[0].route, sure.log[0].main], ["llm", "opus", "sonnet"]);
  assert.equal(hook(ask, fake("opus", 0.4), true, sessionOn("claude-sonnet-5-5")).context, null, "not confident enough");
  assert.equal(hook(ask, fake("main", 0.99), true, sessionOn("claude-sonnet-5-5")).context, null, "main stays main");
  const same = hook(ask, fake("opus", 0.99), true, sessionOn("claude-opus-5-5"));
  assert.deepEqual([same.context, same.log[0].route, same.log[0].llm_route], [null, "main", "opus"], "already on Opus: nothing to change");
});

// @req ROUTE-3
test("when Haiku fails the regex rules decide, and a route to the model already in use is dropped", () => {
  const broken = hook("where is the retry logic for webhooks handled", { ROUTER_FAKE_LLM: "garbage" }, true, sessionOn("claude-opus-5-5"));
  assert.match(broken.context!, /wit:scout subagent \(haiku\)/);
  assert.deepEqual(broken.log.map((l: any) => l.source), ["llm-fail", "rules"]);
  assert.match(broken.log[0].error, /bad classifier output/);
  const same = hook("rotate the production credentials", { ROUTER_DISABLE_LLM: "1" }, true, sessionOn("claude-opus-5-5"));
  assert.equal(same.context, null);
  assert.deepEqual(same.log.map((l: any) => l.source), ["llm-fail", "same-model"]);
});

const words = "word ".repeat(11).trim();
/** Rule 4c's long request, its three lines apart by each break either language knows, and on one line. */
const LINED = [
  `please look at the dashboard\nand tidy the labels\nand then update the footer ${"word ".repeat(25)}`,
  ...["\n", "\r\n", "\r", "\v", "\f", "\x1c", "\x1d", "\x1e", "\u0085", "\u2028", "\u2029", "\x1f", " "].map((sep) => `first ${words}${sep}second ${words}${sep}third ${words}`),
];

// @req ROUTE-2 ROUTE-4
test("the live hook and the replay agree on every prompt that needs no Haiku", () => {
  const prompts = [
    "!sonnet do the thing", "!main", '<scheduled-task name="x">do a long thing', "thanks", "yes do it now please", "ok",
    "yes, build v8 now please", "fix all the remaining defects in the report", "gate 2 approved, carry on", "where is the retry logic for webhooks handled",
    "rotate the production credentials", "why does the build keep failing", "add a walkthrough for new users", "grep for usages of fetchUser",
    "rename getUser to fetchUser in api.ts", "explain how closures work", "rename the thing please",
    ...LINED, "\ufeff!opus design the thing", "\x1f!opus design the thing", "\u0085 !opus design the thing\u2003",
    "fix\u00a0it\u00a0now", "fix\x1cit", "fix\ufeffit it", `also ${"word ".repeat(27)}word\x1dword`, `also ${"word ".repeat(27)}word\ufeffword`,
  ];
  for (const prompt of prompts) {
    const live = hook(prompt, { ROUTER_DISABLE_LLM: "1" }).log.at(-1);
    const again = replay(prompt, rules);
    assert.deepEqual([again.source, again.route], [live.source, live.route], JSON.stringify(prompt));
  }
});

// @req ROUTE-2 ROUTE-4
test("a prompt replays from the store to the route the live hook gave it", () => {
  const root = join(tmp, "stored");
  mkdirSync(root, { recursive: true });
  const prompts = [
    "!sonnet do the thing", "yes do it now please", "yes, build v8 now please", "where is the retry logic for webhooks handled", "rotate the production credentials",
    "rename getUser to fetchUser in api.ts", "explain how closures work", ...LINED,
    `connect with password="one two three"\nthen tidy ${"word ".repeat(12)}\nand stop ${"word ".repeat(12)}`,
    `${"some words about the thing ".repeat(40)} and find the root cause`,
    `${"word ".repeat(12)}\n1. 2.\n${"word ".repeat(18)}`,
  ];
  const folder = join(claude, "projects", slug(root));
  mkdirSync(folder, { recursive: true });
  const at = (i: number) => NOW - 3_600_000 + i * 60_000;
  writeFileSync(join(folder, "c1.jsonl"), prompts.map((content, i) => `${JSON.stringify({ sessionId: "c1", cwd: root, type: "user", timestamp: new Date(at(i)).toISOString(), uuid: `u${i}`, message: { role: "user", content } })}\n`).join(""));
  const p = project(root);
  refresh(p, 0);
  const report = () => TOOLS.find((t) => t.name === "wit_router")!.run(p, {}, NOW) as ReturnType<typeof routerReport>;
  const rows = new Map(report().rows.map((r) => [r.at, r]));
  for (const [i, prompt] of prompts.entries()) {
    const live = hook(prompt, { ROUTER_DISABLE_LLM: "1" }).log.at(-1);
    const row = rows.get(at(i))!;
    assert.deepEqual([row.source, row.route], [live.source, live.route], JSON.stringify(prompt));
    assert.ok(row.text.length <= 160, "the answer still shows an excerpt");
  }
  assert.equal(report().withoutLines, 0);
  // Prompts stored before 2.16.1 have no count, and a forgotten prompt no text: they replay from what is there, and are counted.
  p.db.exec("delete from prompt_lines where at < (select max(at) from prompts); update prompts set text = null where at = (select min(at) from prompts)");
  assert.equal(report().withoutLines, prompts.length - 1);
});
