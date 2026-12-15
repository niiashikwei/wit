/**
 * The local server's project guard and the project switcher end to end (PRIV-6, UI-15): a project
 * that isn't an existing absolute folder is refused with 400 on a read, the stream and a change; an
 * empty one is the server's own; the switcher lists siblings and recent projects with home as ~,
 * checks a pasted path and moves the page; the folder dialog is a same-origin POST only.
 * Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test req-shell-http
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { projectChoices } from "../../src/collect/workspace.ts";
import { handle } from "../../src/surfaces/mcp.ts";
import { answersFor, openPage, uiTest } from "./fixtures.ts";
import { claudeSession, HOUR, NOW } from "./req-shell-seed.ts";

const test = uiTest("wit-req-http", {
  otherProject: true,
  extra: (_root, tmp) => {
    // A sibling git repository, a plain sibling folder (not a repository), and a recent project under home.
    mkdirSync(join(tmp, "work", "sib", ".git"), { recursive: true });
    mkdirSync(join(tmp, "work", "plain"), { recursive: true });
    const app = join(tmp, "home", "code", "app");
    mkdirSync(app, { recursive: true });
    claudeSession(tmp, app, { id: "app-1", at: NOW - 2 * HOUR, prompts: ["hi"], usage: { input: 10, output: 10, read: 0, write: 0 } });
    // A recent project that no longer exists is left out.
    claudeSession(tmp, join(tmp, "work", "gone"), { id: "gone-1", at: NOW - HOUR, prompts: ["hi"], usage: { input: 10, output: 10, read: 0, write: 0 } });
  },
});

const BAD = { error: "The project must be an existing folder, given as an absolute path." };

// @req PRIV-6
test("a read, the stream and a change are refused with 400 for a relative or missing project; empty or none is the server's own, and another real folder is answered", async ({ S }) => {
  const q = (p: string) => `project=${encodeURIComponent(p)}`;
  for (const p of ["work/proj", "../proj", join(S.tmp, "work", "nope"), join(S.root, "package.json")]) {
    const read = await fetch(`${S.base}api/wit_overview?${q(p)}`);
    assert.equal(read.status, 400, `read ${p}`);
    assert.deepEqual(await read.json(), BAD);
    const stream = await fetch(`${S.base}api/stream?${q(p)}`);
    assert.equal(stream.status, 400, `stream ${p}`);
    assert.deepEqual(await stream.json(), BAD);
    const change = await fetch(`${S.base}api/wit_action_dismiss`, { method: "POST", headers: { "x-wit": "1", "content-type": "application/json" }, body: JSON.stringify({ id: "success-check", project: p }) });
    assert.equal(change.status, 400, `change ${p}`);
    assert.deepEqual(await change.json(), BAD);
    // The page itself is not served for a bad project either.
    assert.equal((await fetch(`${S.base}?${q(p)}`)).status, 400);
  }
  // Empty or missing: the server's own project, the same answer either way.
  const [own] = answersFor(S, [["wit_overview", {}]]) as { sessions: number }[];
  for (const url of [`${S.base}api/wit_overview`, `${S.base}api/wit_overview?project=`]) {
    const r = await fetch(url);
    assert.equal(r.status, 200);
    assert.equal(((await r.json()) as { sessions: number }).sessions, own!.sessions);
  }
  const ctl = new AbortController();
  const hello = await fetch(`${S.base}api/stream?project=`, { signal: ctl.signal });
  assert.equal(hello.status, 200);
  const first = new TextDecoder().decode((await hello.body!.getReader().read()).value);
  ctl.abort();
  assert.equal(first, `event: hello\ndata: ${JSON.stringify({ root: S.root })}\n\n`);
  // Another existing absolute folder is answered for itself.
  const other = join(S.tmp, "work", "other");
  const r = await fetch(`${S.base}api/wit_overview?${q(other)}`);
  assert.equal(r.status, 200);
  assert.equal(((await r.json()) as { sessions: number }).sessions, (answersFor(S, [["wit_overview", { project: other }]])[0] as { sessions: number }).sessions);
});

// @req UI-15
test("the switcher lists this project, its sibling git repositories and recent projects that still exist with home as ~; a pasted path must be a full path to a folder; the folder dialog is a same-origin POST only", async ({ S }) => {
  const home = join(S.tmp, "home");
  const choices = (await (await fetch(`${S.base}api/wit_project_choices`)).json()) as ReturnType<typeof projectChoices>;
  assert.deepEqual(choices.current, { root: S.root, name: "proj", shown: S.root });
  // Siblings: git repositories only, not the plain folder and not this project.
  assert.deepEqual(choices.siblings.map((s) => s.name), ["sib"]);
  // Recent: the ones that still exist, newest first, home as ~; the project itself and the gone one left out.
  const recent = choices.recent.map((p) => [p.name, p.shown]);
  assert.deepEqual([...recent].sort(), [["app", "~/code/app"], ["other", join(S.tmp, "work", "other")]]);
  assert.deepEqual(choices.recent.map((p) => p.lastAt), choices.recent.map((p) => p.lastAt).sort((a, b) => b - a));
  // A pasted path: relative refused, missing refused (home as ~), ~/… and absolute accepted.
  const paste = async (path: string) => ((await (await fetch(`${S.base}api/wit_project_choices?path=${encodeURIComponent(path)}`)).json()) as { pasted: unknown }).pasted;
  assert.deepEqual(await paste("code/app"), { error: "Paste a full path, such as ~/code/app or /Users/you/code/app." });
  assert.deepEqual(await paste("~/code/nope"), { error: "~/code/nope is not a folder on this machine." });
  assert.deepEqual(await paste("~/code/app"), { root: join(home, "code", "app") });
  assert.deepEqual(await paste(` ${join(S.tmp, "work", "sib")} `), { root: join(S.tmp, "work", "sib") });
  // The folder dialog: never a GET, never without Wit's header or from another origin, never for a bad project, never over MCP.
  assert.equal((await fetch(`${S.base}api/wit_pick_folder`)).status, 405);
  assert.equal((await fetch(`${S.base}api/wit_pick_folder`, { method: "POST" })).status, 403);
  assert.equal((await fetch(`${S.base}api/wit_pick_folder`, { method: "POST", headers: { "x-wit": "1", origin: "https://evil.example" } })).status, 403);
  assert.equal((await fetch(`${S.base}api/wit_pick_folder`, { method: "POST", headers: { "x-wit": "1", "content-type": "application/json" }, body: JSON.stringify({ project: "rel" }) })).status, 400);
  // Over MCP it is neither listed nor callable (the handler refuses before anything runs).
  let ran = false;
  const ctx = { call: () => ((ran = true), null) };
  const listed = handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, ctx) as { result: { tools: { name: string }[] } };
  assert.ok(listed.result.tools.some((t) => t.name === "wit_project_choices"));
  assert.ok(!listed.result.tools.some((t) => t.name === "wit_pick_folder"));
  const called = handle({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "wit_pick_folder", arguments: {} } }, ctx) as { error?: { message: string }; result?: { isError: boolean; content: { text: string }[] } };
  assert.match(called.error?.message ?? called.result?.content[0]?.text ?? "", /wit_pick_folder is not offered over MCP/);
  assert.equal(ran, false);

  // In the page: the switcher shows the same lists, says why a pasted path is refused, and moves to a good one.
  const { page, errors } = await openPage(S, "#overview");
  await page.click("#proj-switch");
  await page.waitForSelector("#proj-dlg[open] #proj-path", { state: "attached" });
  const lists = await page.$$eval("#proj-dlg ul.plain", (u) => u.map((l) => [l.getAttribute("aria-labelledby"), [...l.querySelectorAll("li")].map((li) => li.textContent!.replace(/\s+/g, " ").trim())]));
  assert.deepEqual(lists, [["sw-sib", [`sib ${join(S.tmp, "work", "sib")}`]], ["sw-rec", recent.map(([n, shown]) => `${n} ${shown}`)]]);
  assert.equal(await page.$eval("#proj-dlg .meta code", (c) => c.textContent), S.root);
  assert.ok(await page.$("#proj-dlg [data-act=proj-pick]"), "the live page offers the folder dialog");
  await page.fill("#proj-path", "code/app");
  await page.keyboard.press("Enter");
  await page.waitForSelector("#proj-dlg .err", { state: "attached" });
  assert.equal(await page.$eval("#proj-dlg .err", (e) => e.textContent), "Paste a full path, such as ~/code/app or /Users/you/code/app.");
  await page.fill("#proj-path", "~/code/app");
  await page.click("#proj-dlg [data-act=proj-paste]");
  await page.waitForFunction(() => !document.querySelector("#proj-dlg[open]"));
  // The page now reads that project: it is kept, picked in the project list, and its stream says hello for it.
  const app = join(home, "code", "app");
  await page.waitForFunction((root) => (document.getElementById("project") as HTMLSelectElement).value === root, app, { timeout: 20_000 });
  assert.ok([app, JSON.stringify(app)].includes((await page.evaluate(() => localStorage.getItem("wit-project")))!), "kept for the next visit");
  assert.deepEqual(errors, []);
  await page.close();
});
