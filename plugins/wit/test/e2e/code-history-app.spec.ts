/**
 * History in the desktop app's page (UI-32, ARCH-25; PRIV-8 is held by unit tests) in headless Chrome: with no live stream, History is read
 * over MCP through the app-only _page and _frames (the shim refuses what MCP refuses), the summary fills in, every
 * commit's mark reads "AI (<product>)" or "no AI mark" and no author is named, and no Mute is drawn (nothing can be
 * changed there). A link to HEAD names its commit once read; a commit landing after it is found by the 30 s probe of
 * wit_evolution's version, and the panel offers "1 new commit since B: extend?", which the status region says once
 * and which extends the range to the new HEAD; the range never moves on its own.
 *
 * Run: npm run build && npx playwright test code-history-app.spec
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { scenario } from "../sim/scenario-types.ts";
import { DAY, NOW } from "../sim/time.ts";
import { ready, settle, uiTest, watch, type Page } from "./fixtures.ts";
import { asHost } from "./host.ts";
import { historyAt, SHAS, seedScenario } from "./history.ts";

const mod = (name: string, imports: string[] = []) => `${imports.map((p, i) => `import { v as i${i} } from "./${p}";\n`).join("")}export const v = "${name}";\nexport const ${name} = () => v${imports.map((_, i) => ` + i${i}`).join("")};\n`;
const app = scenario({
  name: "app",
  steps: [
    { id: "c0", at: NOW - 5 * DAY, msg: "feat: start", files: { "src/api/a.ts": mod("a", ["b.ts"]), "src/api/b.ts": mod("b"), "src/db/q.ts": mod("q") } },
    { id: "c1", at: NOW - 4 * DAY, msg: "chore: release", files: { "README.md": "# app\n" }, tag: "v1.0.0" },
    { id: "c2", at: NOW - 3 * DAY, msg: "feat: b reads a\n\nCo-Authored-By: Claude <noreply@anthropic.com>", files: { "src/api/b.ts": mod("b", ["a.ts"]) } },
    { id: "c3", at: NOW - 2 * DAY, msg: "feat: q", files: { "src/db/q.ts": mod("q", ["../api/a.ts"]) } },
  ],
  expect: {},
});

const test = uiTest("wit-history-app", { extra: seedScenario(app) }, "running");
const sha = (id: string) => SHAS.get("app")![id]!;

/** A desktop-app page on `hash`, its clock faked (so the probe's 30 s can be run on), History read and its panel drawn. */
async function hostPage(S: { base: string; browser: { newPage: () => Promise<Page> } }, hash: string) {
  const page = await S.browser.newPage();
  const w = watch(page);
  await page.clock.install();
  await asHost(page);
  await page.goto(`${S.base}${hash}`, { waitUntil: "domcontentloaded" });
  await ready(page, "code");
  await historyAt(page);
  await page.waitForSelector("#hx-panel .hm-sel .hm-flag", { timeout: 30_000 });
  await settle(page);
  return { page, ...w };
}
const asked = (page: Page) => page.evaluate(() => (window as any).__inputs as [string, Record<string, unknown>][]);

// @req UI-32 ARCH-9 ARCH-36
test("in the desktop app Code › Map draws the project's files and the API level opens, from the answers MCP gives, with no Mute", async ({ S }) => {
  for (const [hash, shows, text] of [["#code", '#sum-code .hx-map a.hx-cell[data-path="src/api/a.ts"]', "a.ts"], ["#code?focus=api%3A", "#sum-code #cv-pic-h", "Endpoints"]] as const) {
    const page = await S.browser.newPage();
    const w = watch(page);
    await asHost(page);
    await page.goto(S.base + hash, { waitUntil: "domcontentloaded" });
    await ready(page, "code");
    await page.waitForSelector(shows, { state: "attached" });
    assert.equal(await page.$eval(shows, (e) => e.textContent), text, hash);
    assert.equal(await page.locator(".hm-mute").count(), 0, "nothing can be changed here");
    assert.deepEqual(w.errors, [], hash);
    await page.close();
  }
});

// @req UI-32 ARCH-25 PRAC-31
test("in the desktop app History is read over MCP through the app-only _page and _frames, with no stream: the summary fills in, marks are \"AI (<product>)\" or \"no AI mark\" with no author named, no Mute or Replay is drawn, and a link to HEAD names its commit", async ({ S }) => {
  const { page, errors, requests } = await hostPage(S, "#code?focus=src%2Fapi&from=v1.0.0&to=HEAD&sel=src%2Fapi%2Fa.ts");
  const tools = new Set((await asked(page)).map(([t]) => t));
  for (const t of ["wit_evolution_frames", "wit_evolution_page"]) assert.ok(tools.has(t), `${t} over MCP`);
  assert.ok(!requests.some((u) => u.includes("/api/stream")), "no live stream in the desktop app");
  await page.waitForSelector('#hx-panel .hs-secs .hs-sec[data-section="architecture"]');
  const panel = await page.$eval("#hx-panel", (p) => p.textContent!);
  assert.match(panel, /AI \(Claude Code\)/);
  assert.ok(!/\bAda\b|ada@/.test(panel), "no author named");
  for (const m of panel.matchAll(/· (AI \([^)]*\)|no AI mark|[A-Z][a-z]+ [A-Z][a-z]+)/g)) assert.match(m[1]!, /^(AI \(.+\)|no AI mark)$/);
  assert.equal(await page.locator("#hx-panel .hm-mute").count(), 0, "nothing can be changed here: no Mute");
  assert.equal(await page.locator("#hx-panel .rp").count(), 0, "nor Replay (PRAC-31): nothing runs from the desktop app");
  assert.ok(await page.locator("#hx-panel .hm-flag .hm-why").count(), "the flags are listed, with their rule and evidence");
  await page.waitForFunction((b) => location.hash.includes(`to=${b}`), sha("c3").slice(0, 12));
  assert.deepEqual(errors.filter((e) => !/Failed to load resource/.test(e)), []);
  await page.close();
});

// @req UI-32 ARCH-25 UX-26
test("in the desktop app a commit landing after B is found by the 30 s probe: the panel offers \"1 new commit since B: extend?\", the status region says it once, and it extends the range to the new HEAD; until then the range stays where it was", async ({ S }) => {
  const { page, errors } = await hostPage(S, `#code?focus=src%2Fapi&from=v1.0.0&to=${sha("c3").slice(0, 12)}&sel=src%2Fapi%2Fa.ts`);
  const probes = async () => (await asked(page)).filter(([t, i]) => t === "wit_evolution" && i.detail === "version").length;
  await page.clock.fastForward(30_000);
  await page.waitForFunction(() => ((window as any).__inputs as [string, { detail?: string }][]).some(([t, i]) => t === "wit_evolution" && i.detail === "version"));
  await settle(page);
  assert.equal(await page.locator("#tl-extend").count(), 0, "nothing new yet");
  const when = new Date(NOW - 3_600_000).toISOString();
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Wit", "-c", "user.email=wit@example.com", ...args], { cwd: S.root, env: { ...process.env, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } });
  writeFileSync(join(S.root, "src", "landed.ts"), "export const landed = 1;\n");
  git("add", "-A");
  git("commit", "-q", "-m", "feat: land after the range");
  const head = git("rev-parse", "HEAD").toString().trim();
  await S.fill.refs();
  const before = await probes();
  await page.clock.fastForward(30_000);
  await page.waitForFunction((n) => ((window as any).__inputs as [string, { detail?: string }][]).filter(([t, i]) => t === "wit_evolution" && i.detail === "version").length > n, before);
  await page.waitForSelector("#tl-extend", { timeout: 30_000 });
  await settle(page);
  assert.equal(await page.$eval("#tl-extend", (a) => a.textContent), `1 new commit since ${sha("c3").slice(0, 7)}: extend?`);
  assert.equal(await page.$eval("#hx-status", (s) => s.textContent), `1 new commit since ${sha("c3").slice(0, 7)}: extend?`, "said once in the status region");
  assert.ok((await page.evaluate(() => location.hash)).includes(`to=${sha("c3").slice(0, 12)}`), "the range never moves on its own");
  await page.click("#tl-extend");
  await page.waitForFunction((h) => location.hash.includes(`to=${h}`), head.slice(0, 12));
  await historyAt(page);
  await page.waitForFunction(() => !document.querySelector("#tl-extend"));
  assert.deepEqual(errors.filter((e) => !/Failed to load resource/.test(e)), []);
  await page.close();
});

/** Commits to the seed's repository at an hour before NOW: `files` written, then `git commit`; its SHA. */
function land(S: { root: string }, files: Record<string, string>, msg: string) {
  const when = new Date(NOW - 3_600_000).toISOString();
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Wit", "-c", "user.email=wit@example.com", ...args], { cwd: S.root, env: { ...process.env, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } });
  for (const [p, text] of Object.entries(files)) writeFileSync(join(S.root, p), text);
  git("add", "-A");
  git("commit", "-q", "-m", msg);
  return { sha: git("rev-parse", "HEAD").toString().trim(), git };
}
/** Runs the page's clock past the next 30 s probe and waits for it to be asked. */
async function probe(page: Page) {
  const n = (await asked(page)).filter(([t, i]) => t === "wit_evolution" && i.detail === "version").length;
  await page.clock.fastForward(30_000);
  await page.waitForFunction((k) => ((window as any).__inputs as [string, { detail?: string }][]).filter(([t, i]) => t === "wit_evolution" && i.detail === "version").length > k, n);
}

// @req ARCH-25 UI-32
test("in the desktop app a link with from alone names B's commit once read: to=<B's SHA> is written into the link", async ({ S }) => {
  const { page, errors } = await hostPage(S, "#code?focus=src%2Fapi&from=v1.0.0&sel=src%2Fapi%2Fa.ts");
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: S.root }).toString().trim();
  await page.waitForFunction((b) => location.hash.includes(`to=${b}`), head.slice(0, 12), { timeout: 20_000 });
  assert.ok((await page.evaluate(() => location.hash)).includes("from=v1.0.0"), "A kept as written");
  assert.deepEqual(errors.filter((e) => !/Failed to load resource/.test(e)), []);
  await page.close();
});

// @req UI-32
test("in the desktop app, on Now, a commit landing is found by one probe and the teaser is read again: its link moves to the new HEAD", async ({ S }) => {
  const page = await S.browser.newPage();
  const w = watch(page);
  await page.clock.install();
  await asHost(page);
  await page.goto(`${S.base}#code`, { waitUntil: "domcontentloaded" });
  await ready(page, "code");
  await page.waitForSelector("#hx-panel a.tl-teaser", { timeout: 30_000 });
  await settle(page);
  await probe(page);
  await settle(page);
  const before = await page.$eval("#hx-panel a.tl-teaser", (a) => a.getAttribute("href"));
  const { sha } = land(S, { "src/teaser.ts": "export const teaser = 1;\n" }, "feat: land for the teaser");
  await S.fill.refs();
  const teasers = async () => (await asked(page)).filter(([t, i]) => t === "wit_evolution" && i.detail === "teaser").length;
  const read = await teasers();
  await probe(page);
  await page.waitForFunction((n) => ((window as any).__inputs as [string, { detail?: string }][]).filter(([t, i]) => t === "wit_evolution" && i.detail === "teaser").length > n, read, { timeout: 20_000 });
  await page.waitForFunction(([was, h]) => { const href = document.querySelector("#hx-panel a.tl-teaser")?.getAttribute("href") ?? ""; return href !== was && href.includes(h!); }, [before, sha.slice(0, 12)] as const, { timeout: 20_000 });
  assert.deepEqual(w.errors.filter((e) => !/Failed to load resource/.test(e)), []);
  await page.close();
});

// @req UI-32 ARCH-28
test("in the desktop app a tag cut on History's range is on the strip within one probe", async ({ S }) => {
  const { page, errors } = await hostPage(S, `#code?focus=src%2Fapi&from=v1.0.0&to=${sha("c3").slice(0, 12)}&sel=src%2Fapi%2Fa.ts`);
  await probe(page);
  await settle(page);
  assert.equal(await page.locator('#code-stage .tl-tag[data-name="v1.0.1-rc"]').count(), 0);
  execFileSync("git", ["tag", "v1.0.1-rc", sha("c2")], { cwd: S.root });
  await S.fill.refs();
  await probe(page);
  await page.waitForSelector('#code-stage .tl-tag[data-name="v1.0.1-rc"]', { state: "attached", timeout: 20_000 });
  assert.deepEqual(errors.filter((e) => !/Failed to load resource/.test(e)), []);
  await page.close();
});
