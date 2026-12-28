/**
 * Replay TDD from History's panel (PRAC-31) in headless Chrome, on a small node:test seed: the panel offers Replay for
 * the commit at the playhead; its dialog names the command, the folder and the time limit, says the command may reach
 * the network and has Cancel focused, and Cancel or Esc runs nothing. Run replays the commit for real (two clones,
 * node --test with its JUnit reporter): the panel says it is running, then its verdict, which the stage's status line
 * says too, and "already passed" puts a filled replayed TDD flag on the file the commit changed. A command changed
 * after the dialog showed it is refused (409) and said so; Run puts focus on Stop, a refused Stop is said, and Stop kills
 * the run's whole process group, focus going back to Replay. A project switch stops watching a run, and a page opened
 * while a run is in flight learns of it from the dialog and then watches it.
 *
 * Run: npm run build && npx playwright test code-history-replay.spec
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { slug } from "../../src/core/paths.ts";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { scenario } from "../sim/scenario-types.ts";
import { DAY, NOW } from "../sim/time.ts";
import type { Route } from "@playwright/test";
import { openPage, settle, uiTest, type Page } from "./fixtures.ts";
import { historyAt, SHAS, seedScenario } from "./history.ts";

const unit = (name: string, fn: string, call: string, want: string) =>
  `import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { ${name} } from "../src/${name}.mjs";\ntest("${name}", () => assert.equal(${fn}(${call}), ${want}));\n`;
const seed = scenario({
  name: "replay",
  steps: [
    { id: "c0", at: NOW - 5 * DAY, msg: "feat: add", files: { "src/add.mjs": "export const add = (a, b) => a + b;\n", "README.md": "# replay\n" } },
    { id: "c1", at: NOW - 4 * DAY, msg: "chore: release", files: { "README.md": "# replay, released\n" }, tag: "v1.0.0" },
    // Test first: the test can't find sub.mjs against the parent (red), and passes at the commit (green).
    { id: "c2", at: NOW - 3 * DAY, msg: "feat: sub", files: { "src/sub.mjs": "export const sub = (a, b) => a - b;\n", "test/sub.test.mjs": unit("sub", "sub", "3, 1", "2") } },
    // A test written after the code: it already passes against the parent's add.mjs.
    { id: "c3", at: NOW - 2 * DAY, msg: "refactor: add", files: { "src/add.mjs": "export function add(a, b) {\n  return a + b;\n}\n", "test/add.test.mjs": unit("add", "add", "1, 2", "3") } },
  ],
  expect: {},
});

const test = uiTest("wit-history-replay", { extra: seedScenario(seed) }, "running");
const DESIGNS: string[] = (PARADIGMS as { id: string }[]).map((p) => p.id);
const sha = (id: string) => SHAS.get("replay")![id]!;
const LINK = (id: string, sel = "src/add.mjs") => `#code?focus=src&from=v1.0.0&to=HEAD&at=${sha(id)}&sel=${encodeURIComponent(sel)}`;
const NODE = (file: string) => `node --test --test-reporter=junit --test-reporter-destination=<tmp>/junit.xml ${file}`;

/** History at the link's playhead, with the panel's Replay for its commit drawn. */
async function replayAt(page: Page) {
  await historyAt(page);
  await page.waitForSelector("#hx-panel .rp [data-replay]", { timeout: 30_000 });
  await settle(page);
}
/** Opens the dialog from the panel and waits for the command it reads. */
async function openDialog(page: Page) {
  await page.click("#hx-panel .rp [data-replay]");
  await page.waitForFunction(() => (document.querySelector<HTMLDialogElement>("#replay-dlg")?.open ?? false) && !!document.querySelector("#replay-dlg #rp-argv"), null, { timeout: 30_000 });
}
/** What the dialog shows: its words, the command, folder and limit, whether Run is offered (and its label), what has focus. */
const dialogOf = (page: Page) =>
  page.evaluate(() => {
    const d = document.querySelector<HTMLDialogElement>("#replay-dlg")!;
    const go = d.querySelector<HTMLButtonElement>("#replay-go")!;
    const active = document.activeElement as HTMLButtonElement | null;
    return {
      open: d.open,
      title: d.querySelector("#replay-h")?.textContent ?? null,
      words: d.querySelector("#replay-d")?.textContent ?? null,
      argv: d.querySelector("#rp-argv")?.textContent ?? null,
      folder: d.querySelector("#rp-folder")?.textContent ?? null,
      limit: d.querySelector("#rp-limit")?.textContent ?? null,
      run: go.hidden ? null : go.textContent,
      focus: active && d.contains(active) ? `${active.tagName}:${active.value}` : (active?.getAttribute("data-replay") ? "replay" : active?.id ?? null),
    };
  });
/** The panel's run line once it reads `re`, and the status line then. */
async function runLine(page: Page, re: RegExp) {
  await page.waitForFunction((src: string) => new RegExp(src).test(document.querySelector("#hx-panel .rp .rp-run")?.textContent ?? ""), re.source, { timeout: 90_000 });
  await settle(page);
  return page.evaluate(() => ({ run: document.querySelector("#hx-panel .rp .rp-run")?.textContent ?? "", status: document.querySelector("#hx-status")?.textContent ?? "" }));
}
/** Every POST to a replay write tool the page made. */
function posts(page: Page) {
  const seen: { tool: string; body: Record<string, unknown> }[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (r.method() === "POST" && /^\/api\/wit_replay_/.test(u.pathname)) seen.push({ tool: u.pathname.slice(5), body: JSON.parse(r.postData() ?? "{}") });
  });
  return seen;
}

// @req PRAC-31
test("in every design History's panel offers Replay for the commit at the playhead; its dialog names the command, the folder and the time limit, says the command may reach the network and has Cancel focused; Cancel and Esc run nothing", async ({ S }) => {
  for (const paradigm of DESIGNS) {
    const { page, errors } = await openPage(S, LINK("c3"), { paradigm });
    const sent = posts(page);
    await replayAt(page);
    const btn = await page.$eval("#hx-panel .rp [data-replay]", (b) => ({ text: b.textContent, sha: b.getAttribute("data-replay"), popup: b.getAttribute("aria-haspopup") }));
    assert.ok(sha("c3").startsWith(btn.sha!), `${paradigm}: the playhead's commit`);
    assert.equal(btn.popup, "dialog");
    assert.match(await page.textContent("#hx-panel .rp h4") ?? "", new RegExp(sha("c3").slice(0, 7)), `${paradigm}: the section names the commit`);
    await openDialog(page);
    const d = await dialogOf(page);
    assert.equal(d.title, `Replay ${sha("c3").slice(0, 7)}'s tests?`, paradigm);
    assert.match(d.words ?? "", /Your test command runs as written and may reach the network\./);
    assert.equal(d.argv, NODE("test/add.test.mjs"), "the stack's default over the commit's changed test file");
    assert.equal(d.folder, join(S.env.WIT_HOME!, "replays", slug(S.root)), "the folder the clones go in");
    assert.equal(d.limit, "10 minutes for each of the two runs");
    assert.ok(d.run, "Run is offered");
    assert.equal(d.focus, "BUTTON:cancel", `${paradigm}: Cancel has focus`);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector<HTMLDialogElement>("#replay-dlg")?.open);
    assert.equal((await dialogOf(page)).focus, "replay", `${paradigm}: Esc gives focus back to Replay`);
    await openDialog(page);
    await page.click("#replay-dlg button[value=cancel]");
    await page.waitForFunction(() => !document.querySelector<HTMLDialogElement>("#replay-dlg")?.open);
    await page.waitForTimeout(300);
    assert.deepEqual(sent, [], `${paradigm}: nothing ran`);
    assert.deepEqual(errors, [], paradigm);
    await page.close();
  }
});

// @req PRAC-31
test("Run replays the commit with the argv's hash the dialog showed: the panel says it is running, then the verdict (the status line too); already passed puts a filled replayed TDD flag on the file the commit changed, and a test-first commit is red-then-green", async ({ S }) => {
  const { page, errors } = await openPage(S, LINK("c3"));
  const sent = posts(page);
  await replayAt(page);
  const status = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/wit_replay_status");
  await openDialog(page);
  const shown = (await (await status).json()) as { argvHash: string };
  await page.click("#replay-go");
  const c3 = sha("c3").slice(0, 7);
  const done = await runLine(page, new RegExp(`^Replayed ${c3}`));
  assert.equal(done.run, `Replayed ${c3}: tests already passed without the change (1 test: 0 red against its parent, 1 green at the commit).`);
  assert.equal(done.status, done.run, "the status line says it");
  assert.equal(sent[0]?.tool, "wit_replay_run");
  assert.equal(sent[0]?.body.argvHash, shown.argvHash, "the POST carries the hash of the argv shown");
  assert.ok(sha("c3").startsWith(String(sent[0]?.body.sha)));
  // History's event reads the range again: the replayed source on the file the commit changed.
  await page.waitForFunction(() => [...document.querySelectorAll("#hx-panel .hm-sel .hm-flag")].some((f) => /Test-first broken.*replayed/.test(f.textContent ?? "")), null, { timeout: 30_000 });
  await page.close();

  const p2 = await openPage(S, LINK("c2", "src/sub.mjs"));
  await replayAt(p2.page);
  await openDialog(p2.page);
  assert.equal((await dialogOf(p2.page)).argv, NODE("test/sub.test.mjs"));
  await p2.page.click("#replay-go");
  const c2 = sha("c2").slice(0, 7);
  const red = await runLine(p2.page, new RegExp(`^Replayed ${c2}`));
  assert.equal(red.run, `Replayed ${c2}: red-then-green (1 test: 1 red against its parent, 1 green at the commit).`);
  // Opened again, the dialog names the run kept and offers it again.
  await openDialog(p2.page);
  const again = await dialogOf(p2.page);
  assert.equal(again.run, "Run again");
  assert.match(await p2.page.textContent("#replay-dlg .rp-last") ?? "", /red-then-green/);
  await p2.page.keyboard.press("Escape");
  assert.deepEqual([...errors, ...p2.errors], []);
  await p2.page.close();
});

/** A test command that starts a child (its pid in `pidFile`) and both wait: a stop that kills only the command leaves the child. */
const SLOW = `const { spawn } = require("node:child_process");
const c = spawn(process.execPath, ["-e", "require('node:fs').writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000)", process.argv[2]], { stdio: "ignore" });
setInterval(() => {}, Number(process.argv[3]));
`;

// @req PRAC-31
test("a command changed in .claude/wit.json after the dialog showed it is refused and said so; Run puts focus on Stop; a refused Stop is said; Stop ends a running replay, kills its whole process group and gives focus back to Replay", async ({ S }) => {
  const cfg = join(S.root, ".claude", "wit.json");
  const script = join(S.tmp, "slow.cjs");
  const pidFile = join(S.tmp, "replay-child.pid");
  writeFileSync(script, SLOW);
  const kept = existsSync(cfg) ? readFileSync(cfg, "utf8") : null;
  const put = (n: number) => writeFileSync(cfg, JSON.stringify({ ...(kept ? JSON.parse(kept) : {}), replay: { command: ["node", script, pidFile, String(n)] } }));
  try {
    put(1000);
    const { page, errors } = await openPage(S, LINK("c2", "src/sub.mjs"));
    await replayAt(page);
    await openDialog(page);
    assert.equal((await dialogOf(page)).argv, `node ${script} ${pidFile} 1000`, "wit.json's command, as written");
    // The command changes while the dialog is open: Run is refused.
    put(2000);
    await page.click("#replay-go");
    await page.waitForFunction(() => document.querySelector("#hx-status")?.textContent?.startsWith("Couldn't"), null, { timeout: 20_000 });
    assert.equal(await page.textContent("#hx-status"), "Couldn't start the replay: Refused: the replay command changed: read the dialog again.");
    assert.ok(!existsSync(pidFile), "nothing ran");
    // Read again, it runs; Stop kills the group, the command's child with it.
    await openDialog(page);
    assert.equal((await dialogOf(page)).argv, `node ${script} ${pidFile} 2000`);
    await page.click("#replay-go");
    await runLine(page, /^Replaying /);
    await page.waitForSelector("#hx-panel .rp #rp-stop");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "rp-stop", "Run puts focus on Stop");
    // Focus moved off the panel stays where it went through the watch's redraws.
    await page.focus("#proj-switch");
    for (let i = 0; i < 2; i++) await page.waitForResponse((r) => new URL(r.url()).pathname === "/api/wit_replay_status");
    await settle(page);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "proj-switch", "a redraw leaves focus the user moved elsewhere alone");
    for (let i = 0; i < 300 && !existsSync(pidFile); i++) await page.waitForTimeout(100);
    const pid = Number(readFileSync(pidFile, "utf8"));
    assert.ok(alive(pid), "the command's child is running");
    // A Stop the server refuses is said, and the run goes on.
    const refuse = (r: Route) => r.fulfill({ status: 409, json: { error: "Refused: no replay is running" } });
    await page.route("**/api/wit_replay_cancel*", refuse);
    await page.click("#hx-panel .rp #rp-stop");
    await page.waitForFunction(() => document.querySelector("#hx-status")?.textContent?.startsWith("Couldn't stop"), null, { timeout: 20_000 });
    assert.equal(await page.textContent("#hx-status"), "Couldn't stop the replay: Refused: no replay is running.");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "rp-stop", "focus stays on Stop after a refused Stop");
    assert.ok(alive(pid), "still running");
    await page.unroute("**/api/wit_replay_cancel*", refuse);
    await page.click("#hx-panel .rp #rp-stop");
    const stopped = await runLine(page, /stopped/);
    assert.equal(stopped.run, `The replay of ${sha("c2").slice(0, 7)} was stopped.`);
    assert.equal((await dialogOf(page)).focus, "replay", "focus goes from Stop back to Replay at the end");
    for (let i = 0; i < 100 && alive(pid); i++) await page.waitForTimeout(100);
    assert.ok(!alive(pid), "the command's child is gone with its group");
    assert.deepEqual(errors.filter((e) => !/409/.test(e)), []);
    await page.close();
  } finally {
    if (kept === null) rmSync(cfg, { force: true });
    else writeFileSync(cfg, kept);
    // Never left behind, whatever the test found: a run still going is stopped and waited for, its child killed.
    await stopReplay(S);
    await replayEnded(S, sha("c2")).catch(() => null);
    if (existsSync(pidFile)) try { process.kill(Number(readFileSync(pidFile, "utf8")), "SIGKILL"); } catch {}
    rmSync(pidFile, { force: true });
  }
});

// @req PRAC-31
test("switching project while a replay runs stops watching it: the new project's page offers no Stop and reads the run's status no more", async ({ S }) => {
  const cfg = join(S.root, ".claude", "wit.json");
  const script = join(S.tmp, "slow-switch.cjs");
  const pidFile = join(S.tmp, "replay-switch-child.pid");
  const other = join(S.tmp, "work", "other");
  mkdirSync(other, { recursive: true });
  writeFileSync(script, SLOW);
  const kept = existsSync(cfg) ? readFileSync(cfg, "utf8") : null;
  writeFileSync(cfg, JSON.stringify({ ...(kept ? JSON.parse(kept) : {}), replay: { command: ["node", script, pidFile, "60000"] } }));
  try {
    const { page } = await openPage(S, LINK("c2", "src/sub.mjs"));
    await replayAt(page);
    await openDialog(page);
    await page.click("#replay-go");
    await runLine(page, /^Replaying /);
    await page.waitForSelector("#hx-panel .rp #rp-stop");
    // The switcher offers another project; choosing it switches.
    await page.route("**/api/wit_project_choices*", (r) => r.fulfill({ json: { current: { root: S.root, name: "replay", shown: S.root }, siblings: [], recent: [{ root: other, name: "other", shown: other, sessions: 1, lastAt: 1 }] } }));
    await page.click("#proj-switch");
    await page.waitForSelector(`#proj-dlg[open] [data-act=proj-go][data-root="${other}"]`, { state: "attached" });
    const reads: string[] = [];
    page.on("request", (q) => { if (new URL(q.url()).pathname === "/api/wit_replay_status") reads.push(q.url()); });
    await page.click(`#proj-dlg [data-act=proj-go][data-root="${other}"]`);
    await page.waitForFunction(() => !document.querySelector("#proj-dlg[open]"));
    await page.waitForTimeout(3500);
    assert.deepEqual(reads, [], "no status read after the switch (the watch read every second)");
    assert.equal(await page.locator("#rp-stop").count(), 0, "no Stop for the old project's run");
    await page.close();
    // The run is the old project's: stopped there, it ends and its clones go, leaving nothing for teardown to race.
    await stopReplay(S);
    await replayEnded(S, sha("c2"));
  } finally {
    // Whatever the test found: the run stopped and waited for, its child never left behind.
    await stopReplay(S);
    await replayEnded(S, sha("c2")).catch(() => null);
    if (existsSync(pidFile)) try { process.kill(Number(readFileSync(pidFile, "utf8")), "SIGKILL"); } catch {}
    rmSync(pidFile, { force: true });
    if (kept === null) rmSync(cfg, { force: true });
    else writeFileSync(cfg, kept);
  }
});

// @req PRAC-31
test("a page opened while a replay runs learns of it from the dialog: the dialog says it is running with no Run, and the panel then watches it and offers Stop", async ({ S }) => {
  const cfg = join(S.root, ".claude", "wit.json");
  const script = join(S.tmp, "slow-late.cjs");
  const pidFile = join(S.tmp, "replay-late-child.pid");
  writeFileSync(script, SLOW);
  const kept = existsSync(cfg) ? readFileSync(cfg, "utf8") : null;
  writeFileSync(cfg, JSON.stringify({ ...(kept ? JSON.parse(kept) : {}), replay: { command: ["node", script, pidFile, "60000"] } }));
  try {
    const first = await openPage(S, LINK("c2", "src/sub.mjs"));
    await replayAt(first.page);
    await openDialog(first.page);
    await first.page.click("#replay-go");
    await runLine(first.page, /^Replaying /);
    assert.deepEqual(first.errors, []);
    await first.page.close();
    // A second page knows nothing of the run until its dialog reads the commit's status.
    const { page, errors } = await openPage(S, LINK("c2", "src/sub.mjs"));
    await replayAt(page);
    assert.equal(await page.locator("#rp-stop").count(), 0, "no Stop before the dialog has read the status");
    await page.click("#hx-panel .rp [data-replay]");
    await page.waitForFunction(() => /^Replaying /.test(document.querySelector("#replay-dlg #replay-d")?.textContent ?? ""), null, { timeout: 30_000 });
    const d = await dialogOf(page);
    assert.equal(d.words, `Replaying ${sha("c2").slice(0, 7)}'s tests… Stop it from History's panel.`);
    assert.equal(d.run, null, "a run in flight offers no Run");
    await page.keyboard.press("Escape");
    await page.waitForSelector("#hx-panel .rp #rp-stop", { timeout: 20_000 });
    assert.match(await page.textContent("#hx-panel .rp .rp-run") ?? "", /^Replaying /, "the panel watches the run");
    await page.click("#hx-panel .rp #rp-stop");
    const stopped = await runLine(page, /stopped/);
    assert.equal(stopped.run, `The replay of ${sha("c2").slice(0, 7)} was stopped.`);
    assert.deepEqual(errors, []);
    await page.close();
    // Stopped, it ends and its clones go: a left-behind clone fails this test.
    await replayEnded(S, sha("c2"));
  } finally {
    await stopReplay(S);
    await replayEnded(S, sha("c2")).catch(() => null);
    if (existsSync(pidFile)) try { process.kill(Number(readFileSync(pidFile, "utf8")), "SIGKILL"); } catch {}
    rmSync(pidFile, { force: true });
    if (kept === null) rmSync(cfg, { force: true });
    else writeFileSync(cfg, kept);
  }
});

/** Stops the project's replay, if one runs (wit_replay_cancel; never throws). */
function stopReplay(S: { base: string; root: string }) {
  return fetch(`${S.base}api/wit_replay_cancel`, { method: "POST", headers: { "content-type": "application/json", "x-wit": "1" }, body: JSON.stringify({ project: S.root }) }).catch(() => null);
}

/**
 * Reads wit_replay_status until `ref`'s run has ended and its clones are gone (its folder empty), failing after
 * 30 s: a run cancelled while it clones ends only once the clone is made and removed, and one left going writes
 * into the suite's folder as teardown removes it (ENOTEMPTY).
 */
async function replayEnded(S: { base: string; root: string }, ref: string) {
  const url = `${S.base}api/wit_replay_status?${new URLSearchParams({ sha: ref, project: S.root })}`;
  const until = Date.now() + 30_000;
  for (;;) {
    const st = (await (await fetch(url)).json()) as { folder: string; run: { state: string } | null };
    const clones = existsSync(st.folder) ? readdirSync(st.folder) : [];
    if (st.run?.state !== "running" && clones.length === 0) return;
    if (Date.now() >= until) assert.fail(`the replay of ${ref} is left behind: ${st.run?.state}, clones ${JSON.stringify(clones)}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** Whether a process is alive. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
