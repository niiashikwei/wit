/**
 * The local server's project guard and the project switcher end to end (PRIV-6, UI-15): a project
 * that isn't an existing absolute folder is refused with 400 on a read, the stream and a change; an
 * empty one is the server's own; the switcher lists siblings and recent projects with home as ~,
 * checks a pasted path and moves the page; the folder dialog is a same-origin POST only. A write tool
 * is refused as a GET by either spelling of its address (PRIV-10), and a page on another origin
 * cannot show the dashboard in a frame (PRIV-11).
 * Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test req-shell-http
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { projectChoices } from "../../src/collect/workspace.ts";
import { handle } from "../../src/surfaces/mcp.ts";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { VIEWS } from "../../web/src/nav.js";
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
  // A repeated parameter: the one the tool would use (the last that isn't empty) is the one checked.
  for (const repeated of [`${q(S.root)}&${q(join(S.tmp, "work", "nope"))}`, `project=&${q("work/proj")}`]) {
    const read = await fetch(`${S.base}api/wit_overview?${repeated}`);
    assert.equal(read.status, 400, repeated);
    assert.deepEqual(await read.json(), BAD);
    assert.equal((await fetch(`${S.base}api/stream?${repeated}`)).status, 400, `stream ${repeated}`);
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

// @req PRIV-10
test("a write tool is refused as a GET by either spelling of its address, from this origin or another, and nothing is changed", async ({ S }) => {
  const set = async () => JSON.stringify(((await (await fetch(`${S.base}api/wit_budget`)).json()) as { set: unknown }).set);
  const before = await set();
  // Wit's budget only: a tool that, were it to run, writes one file in this server's throwaway data home.
  for (const name of ["wit_budget_set", "budget_set"]) {
    for (const headers of [{}, { origin: "https://evil.example" }] as Record<string, string>[]) {
      const r = await fetch(`${S.base}api/${name}?amount=7&period=day`, { headers });
      assert.equal(r.status, 405, name);
      assert.deepEqual(await r.json(), { error: "POST only" });
      assert.equal(r.headers.get("access-control-allow-origin"), null, "no CORS header");
    }
    // A POST without Wit's header (another site's form), and one with it from another origin.
    assert.equal((await fetch(`${S.base}api/${name}`, { method: "POST", body: "{}" })).status, 403, name);
    assert.equal((await fetch(`${S.base}api/${name}`, { method: "POST", headers: { "x-wit": "1", "content-type": "application/json", origin: "https://evil.example" }, body: JSON.stringify({ amount: 7, period: "day" }) })).status, 403, name);
  }
  assert.equal(await set(), before, "the budget is as it was");
});

// @req PRIV-11
test("a page on another origin cannot show the dashboard in a frame", async ({ S }) => {
  // Another site: its page holds the dashboard in one frame and a page of its own in another.
  const other = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(req.url === "/inner" ? "<!doctype html><title>inner</title><p>its own</p>" : `<!doctype html><title>other site</title><iframe src="/inner"></iframe><iframe src="${S.base}#overview"></iframe>`);
  });
  await new Promise<void>((ok) => other.listen(0, "127.0.0.1", ok));
  const page = await S.browser.newPage();
  try {
    await page.goto(`http://127.0.0.1:${(other.address() as { port: number }).port}/`, { waitUntil: "load" });
    const frames = page.frames().filter((f) => f !== page.mainFrame());
    assert.equal(frames.length, 2);
    // What each frame holds: its own page is there (frames do load), and Wit's document is in neither.
    const held = await Promise.all(frames.map((f) => f.evaluate(() => ({ title: document.title, wit: !!document.querySelector("#proj-switch, #main") })).catch(() => ({ title: "", wit: false }))));
    assert.ok(held.some((h) => h.title === "inner"), JSON.stringify(held));
    assert.deepEqual(held.filter((h) => h.wit || /Wit/.test(h.title)), [], "Wit's page is in no frame");
  } finally {
    await page.close();
    other.closeAllConnections();
    other.close();
  }
  // The headers that say so are checked on every kind of answer in server.test.ts (PRIV-11).
});

// @req UI-15 UI-19
test("the switcher lists this project, its sibling git repositories and recent projects that still exist with home as ~ and their sessions; a pasted path must be a full path to a folder; the folder dialog is a same-origin POST only", async ({ S }) => {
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
  const sessions = (n: number) => `${n} ${n === 1 ? "session" : "sessions"}`;
  assert.deepEqual(lists, [["sw-sib", [`sib ${join(S.tmp, "work", "sib")}`]], ["sw-rec", choices.recent.map((p) => `${p.name} ${p.shown} · ${sessions(p.sessions)}`)]]);
  assert.equal(await page.$eval("#proj-dlg .meta code", (c) => c.textContent), S.root);
  assert.ok(await page.$("#proj-dlg [data-act=proj-pick]"), "the live page offers the folder dialog");
  await page.fill("#proj-path", "code/app");
  await page.keyboard.press("Enter");
  await page.waitForSelector("#proj-dlg .err", { state: "attached" });
  assert.equal(await page.$eval("#proj-dlg .err", (e) => e.textContent), "Paste a full path, such as ~/code/app or /Users/you/code/app.");
  const app = join(home, "code", "app");
  const asked = page.waitForRequest((q) => q.url().includes("/api/wit_overview") && new URL(q.url()).searchParams.get("project") === app, { timeout: 20_000 });
  // The new project's overview is held back, to see what the page shows until it comes.
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  // Overview's briefing too: until it answers, its parts wait as placeholders (PERF-6).
  await page.route((u) => (u.pathname === "/api/wit_overview" || u.pathname === "/api/wit_briefing") && u.searchParams.get("project") === app, async (r) => { await held; await r.continue(); });
  await page.fill("#proj-path", "~/code/app");
  await page.click("#proj-dlg [data-act=proj-paste]");
  await page.waitForFunction(() => !document.querySelector("#proj-dlg[open]"));
  // The page now reads that project and says so: the one control, the title and a toast name it;
  // its answers are asked for; it is kept in the link and for the next visit.
  await asked;
  await page.waitForFunction(() => document.getElementById("toast")?.textContent === "Now showing app.", undefined, { timeout: 20_000 });
  assert.deepEqual(await page.$eval("#proj-switch", (b) => [b.textContent, b.getAttribute("title"), b.getAttribute("aria-label")]), ["Project: app ▾", app, "Project: app. Switch project"]);
  assert.equal(await page.title(), "Overview · app · Wit");
  // The old project's numbers are gone at once: the view shows it is loading until the new ones come (the whole view
  // busy, or, once the new project's first answers are in, the briefing's placeholders, PERF-6).
  assert.ok(await page.$("#sum-overview [aria-busy=true], #sum-overview .brief-wait"), "loading, not the old project's numbers");
  release();
  await page.waitForSelector("#sum-overview .headline", { state: "attached", timeout: 20_000 });
  assert.ok(await page.evaluate((root) => new URLSearchParams(location.hash.split("?")[1]).get("project") === root, app), "in the link");
  assert.ok([app, JSON.stringify(app)].includes((await page.evaluate(() => localStorage.getItem("wit-project")))!), "kept for the next visit");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UI-15 UI-19
test("past 12 projects the switcher's filter narrows them by name as you type; choosing the open project changes nothing", async ({ S }) => {
  const { page, errors } = await openPage(S, "#overview");
  // Thirteen recent projects, the open one among them.
  const recent = [{ root: S.root, name: S.root.split("/").pop()!, shown: S.root, sessions: 3, lastAt: 13 }, ...Array.from({ length: 12 }, (_, i) => ({ root: `/w/p${i}`, name: i % 2 ? `odd${i}` : `even${i}`, shown: `/w/p${i}`, sessions: 1, lastAt: 12 - i }))];
  await page.route("**/api/wit_project_choices*", (r) => r.fulfill({ json: { current: { root: S.root, name: "proj", shown: S.root }, siblings: [], recent } }));
  await page.click("#proj-switch");
  await page.waitForSelector("#proj-dlg[open] #proj-filter", { state: "attached" });
  const shown = () => page.$$eval("#proj-dlg [data-act=proj-go]", (b) => b.filter((x) => !x.closest("li")!.hidden).map((x) => x.textContent));
  assert.equal((await shown()).length, 13);
  await page.fill("#proj-filter", "ODD");
  assert.deepEqual(await shown(), ["odd1", "odd3", "odd5", "odd7", "odd9", "odd11"], "by name, any case");
  await page.fill("#proj-filter", "");
  assert.equal((await shown()).length, 13);
  // The open project: the dialog closes, nothing else happens (no toast, no new read, the link unchanged).
  const hash = await page.evaluate(() => location.hash);
  let read = false;
  page.on("request", (q) => { if (q.url().includes("/api/wit_overview")) read = true; });
  await page.click(`#proj-dlg [data-act=proj-go][data-root="${S.root}"]`);
  await page.waitForFunction(() => !document.querySelector("#proj-dlg[open]"));
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => location.hash), hash);
  assert.equal(await page.$eval("#toast", (t) => (t as HTMLElement).hidden || !/Now showing/.test(t.textContent ?? "")), true);
  assert.equal(read, false);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UI-30
test("the project and range chosen stay as you move through every view by its tab, each view's answers asked for that project, and a reload keeps them", async ({ S }) => {
  const app = join(S.tmp, "home", "code", "app");
  const { page, errors, requests } = await openPage(S, `#overview?project=${encodeURIComponent(app)}&range=30d`);
  await page.waitForFunction(() => document.title.includes("· app ·"), undefined, { timeout: 20_000 });
  const scope = () => page.evaluate(() => {
    const q = new URLSearchParams(location.hash.split("?")[1]);
    return { project: q.get("project"), range: q.get("range"), title: document.title, button: document.getElementById("proj-switch")?.textContent, stored: localStorage.getItem("wit-project") };
  });
  for (const v of (VIEWS as { key: string; label: string }[]).filter((x) => x.key !== "overview")) {
    const before = requests.length;
    await page.click(`#tab-${v.key}`);
    // Once the page has taken the link in, its title names the view (a page with Views, its default View first: "Map · Code",
    // UI-34; "By practice · Practices" and "Next · Improvements", 2.16's UI-35).
    const DEFAULT_VIEW: Record<string, string> = { code: "Map", practices: "By practice", improvements: "Next" };
    const name = DEFAULT_VIEW[v.key] ? `${DEFAULT_VIEW[v.key]} · ${v.label}` : v.label;
    await page.waitForFunction((t) => document.title.startsWith(t), `${name} ·`, { timeout: 20_000 });
    const now = await scope();
    assert.ok([app, JSON.stringify(app)].includes(now.stored!), `${v.key}: kept for the next visit (${now.stored})`);
    assert.deepEqual({ ...now, stored: null }, { project: app, range: "30d", title: `${name} · app · Wit`, button: "Project: app ▾", stored: null }, v.key);
    // Whatever the view asks for now is that project's.
    await page.waitForTimeout(300);
    const asked = requests.slice(before).filter((u) => u.includes("/api/wit_") && !/wit_(definitions|project_choices|live)/.test(u));
    for (const u of asked) assert.equal(new URL(u).searchParams.get("project"), app, `${v.key}: ${u}`);
  }
  await page.reload();
  await page.waitForFunction(() => document.title.includes("· app ·"), undefined, { timeout: 20_000 });
  assert.equal((await scope()).project, app, "a reload keeps it");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UI-30
test("in every design, a view link that doesn't name the project, range or AI product keeps the ones chosen", async ({ S }) => {
  const app = join(S.tmp, "home", "code", "app");
  for (const { id } of PARADIGMS as { id: string }[]) {
    const { page, errors } = await openPage(S, `#overview?range=30d&project=${encodeURIComponent(app)}&product=claude-code&paradigm=${id}`);
    await page.waitForFunction(() => document.title.includes("· app ·"), undefined, { timeout: 20_000 });
    // The design's own link to Cost, bare as every design draws its navigation.
    assert.ok(await page.$('a[href="#cost"]'), `${id} draws a bare link to Cost`);
    await page.$eval('a[href="#cost"]', (a) => (a as HTMLAnchorElement).click());
    await page.waitForFunction(() => document.title.startsWith("Cost ·"), undefined, { timeout: 20_000 });
    const q = await page.evaluate(() => {
      const p = new URLSearchParams(location.hash.split("?")[1]);
      return [p.get("project"), p.get("range"), p.get("product"), document.title];
    });
    assert.deepEqual(q, [app, "30d", "claude-code", "Cost · app · Wit"], id);
    assert.deepEqual(errors, [], id);
    await page.close();
  }
});
