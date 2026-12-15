// The router's switch and files, its API tools, the CLI, and the real hook run beside the replay
// (ROUTE-1–ROUTE-3, ROUTE-6, ROUTE-8–ROUTE-10).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { handle } from "../src/surfaces/mcp.ts";
import { replay, type Rules, routerReport } from "../src/analyze/router.ts";
import { main } from "../src/surfaces/cli.ts";
import { project, TOOLS } from "../src/surfaces/api.ts";
import { isEnabled, readDecisions, readRules, readTuning, routerDir, routerSummary, setRouter, withRouterHook, writeTuning } from "../src/surfaces/router.ts";
import { serveWeb } from "../src/surfaces/server.ts";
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

// @req ROUTE-2 ROUTE-4
test("the live hook and the replay agree on every prompt that needs no Haiku", () => {
  const prompts = [
    "!sonnet do the thing", "!main", '<scheduled-task name="x">do a long thing', "thanks", "yes do it now please", "ok",
    "yes, build v8 now please", "fix all the remaining defects in the report", "gate 2 approved, carry on", "where is the retry logic for webhooks handled",
    "rotate the production credentials", "why does the build keep failing", "add a walkthrough for new users", "grep for usages of fetchUser",
    "rename getUser to fetchUser in api.ts", "explain how closures work", "rename the thing please",
    `please look at the dashboard\nand tidy the labels\nand then update the footer ${"word ".repeat(25)}`,
  ];
  for (const prompt of prompts) {
    const live = hook(prompt, { ROUTER_DISABLE_LLM: "1" });
    assert.equal(live.log.at(-1).route, replay(prompt, rules).route, prompt);
  }
});
