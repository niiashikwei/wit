/**
 * Mute and Unmute in History's panel (ARCH-31, UX-24, UX-26) in headless Chrome, on a small seed whose cycle an AI
 * product's commit made: Enter on a flag's Mute writes it, History's own event reads the range again, and the same
 * button, still focused, is Unmute (aria-pressed true); the stage's status line says what happened and how to undo it;
 * the cell's glyph is slashed and its fill drops, the legend gains Muted · n, the summary counts "(1 muted)". Space on
 * the button unmutes it and never starts Play. Opening a file whose flag's earlier history isn't read asks History to
 * read it. In every design.
 *
 * Run: npm run build && npx playwright test code-history-mute.spec
 */
import assert from "node:assert/strict";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { scenario } from "../sim/scenario-types.ts";
import { DAY, NOW } from "../sim/time.ts";
import { openPage, settle, uiTest, type Page } from "./fixtures.ts";
import { historyAt, SHAS, seedScenario } from "./history.ts";

const mod = (name: string, imports: string[] = []) => `${imports.map((p, i) => `import { v as i${i} } from "./${p}";\n`).join("")}export const v = "${name}";\nexport const ${name} = () => v${imports.map((_, i) => ` + i${i}`).join("")};\n`;
const cycle = scenario({
  name: "mute",
  steps: [
    { id: "c0", at: NOW - 5 * DAY, msg: "feat: start", files: { "src/api/a.ts": mod("a", ["b.ts"]), "src/api/b.ts": mod("b"), "src/db/q.ts": mod("q") } },
    { id: "c1", at: NOW - 4 * DAY, msg: "chore: release", files: { "README.md": "# mute\n" }, tag: "v1.0.0" },
    { id: "c2", at: NOW - 3 * DAY, msg: "feat: b reads a\n\nCo-Authored-By: Claude <noreply@anthropic.com>", files: { "src/api/b.ts": mod("b", ["a.ts"]) } },
    { id: "c3", at: NOW - 2 * DAY, msg: "feat: q", files: { "src/db/q.ts": mod("q", ["../api/a.ts"]) } },
  ],
  expect: {},
});

const test = uiTest("wit-history-mute", { extra: seedScenario(cycle) }, "running");
const DESIGNS: string[] = (PARADIGMS as { id: string }[]).map((p) => p.id);
const sha = (id: string) => SHAS.get("mute")![id]!;
const LINK = () => `#code?focus=src%2Fapi&from=v1.0.0&to=HEAD&at=${sha("c3")}&sel=src%2Fapi%2Fa.ts`;

/** The Map at the playhead read and the selected file's flags in the panel. */
async function panelAt(page: Page) {
  await historyAt(page);
  await page.waitForSelector("#hx-panel .hm-sel .hm-flag", { timeout: 30_000 });
  await settle(page);
}
/** What Mute changes: the button, focus, the status line, a's fill and glyph, the legend's Muted row and the summary's Architecture count. */
const shown = (page: Page) =>
  page.evaluate(() => {
    const b = document.querySelector<HTMLButtonElement & { mark?: number }>("#hx-panel .hm-flag .hm-mute");
    const a = document.querySelector('#hx-tree a.hx-cell[data-path="src/api/a.ts"]');
    return {
      pressed: b?.getAttribute("aria-pressed") ?? null,
      label: b?.textContent ?? null,
      focused: document.activeElement === b && b?.mark === 1,
      status: document.querySelector("#hx-status")?.textContent ?? "",
      fill: [...(a?.classList ?? [])].find((c) => /^hx-s\d$/.test(c)) ?? null,
      slashed: !!a?.querySelector(".sc-g-cycles.sc-muted .sc-slash"),
      muted: document.querySelector('.hx-legend [data-family="muted"] .hx-n')?.textContent ?? null,
      arch: document.querySelector('#hx-panel .hs-sec[data-section="architecture"] .hs-c')?.textContent ?? "",
      playing: document.querySelector("#code-stage")?.getAttribute("data-playing") ?? null,
    };
  });

// @req ARCH-31 UX-24 UX-26
test("Enter on Mute mutes the flag: History's event reads it again and the same button, still focused, is Unmute; the status line says how to undo it, the glyph is slashed, the fill drops, the legend counts Muted and the summary \"(1 muted)\"; Space unmutes and never plays, in every design", async ({ S }) => {
  for (const paradigm of DESIGNS) {
    const { page, errors } = await openPage(S, LINK(), { paradigm });
    await panelAt(page);
    const before = await shown(page);
    assert.equal(before.pressed, "false", paradigm);
    assert.equal(before.label, "Mute");
    assert.notEqual(before.fill, "hx-s0", "the cycle colours a.ts");
    assert.equal(before.muted, null, "no Muted row yet");
    assert.doesNotMatch(before.arch, /muted/);
    // Enter on the focused button (marked, so the test knows it is the same element after the redraw).
    await page.evaluate(() => { const b = document.querySelector<HTMLButtonElement & { mark?: number }>("#hx-panel .hm-flag .hm-mute")!; b.mark = 1; b.focus(); });
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelector("#hx-panel .hm-flag .hm-mute")?.getAttribute("aria-pressed") === "true", null, { timeout: 20_000 });
    await page.waitForFunction(() => !!document.querySelector('.hx-legend [data-family="muted"]'), null, { timeout: 20_000 });
    await settle(page);
    const on = await shown(page);
    assert.equal(on.label, "Unmute", paradigm);
    assert.ok(on.focused, `${paradigm}: focus stays on the same button`);
    assert.equal(on.status, "Muted Import cycles in src/api/a.ts; Undo with this button.");
    assert.equal(on.fill, "hx-s0", "a's only flag at the playhead is muted: it leaves the fill");
    assert.ok(on.slashed, "its glyph is slashed");
    assert.equal(on.muted, "2", "a and b, the cycle's files");
    assert.match(on.arch, /\(1 muted\)/, "muted flags still count");
    // Space on the same button unmutes; Play never starts.
    await page.keyboard.press("Space");
    await page.waitForFunction(() => document.querySelector("#hx-panel .hm-flag .hm-mute")?.getAttribute("aria-pressed") === "false", null, { timeout: 20_000 });
    await page.waitForFunction(() => !document.querySelector('.hx-legend [data-family="muted"]'), null, { timeout: 20_000 });
    await settle(page);
    const off = await shown(page);
    assert.ok(off.focused, `${paradigm}: focus kept on Mute`);
    assert.equal(off.label, "Mute");
    assert.equal(off.status, "Unmuted Import cycles in src/api/a.ts.");
    assert.equal(off.fill, before.fill);
    assert.notEqual(off.playing, "true", "Space on Mute doesn't play");
    assert.deepEqual(errors, [], paradigm);
    await page.close();
  }
});

// @req ARCH-26
test("opening a file whose flag's blame stops at the range's start, with the history before it not read yet, asks History to read it (flag=<fid>), once", async ({ S }) => {
  const { page } = await openPage(S, "#code");
  const asked: string[] = [];
  page.on("request", (r) => { const u = new URL(r.url()); if (u.pathname === "/api/wit_evolution" && u.searchParams.get("flag")) asked.push(u.searchParams.get("flag")!); });
  // The map answer as if History hadn't read before the range: a's cycle bounded, short of the horizon.
  await page.route((u) => u.pathname === "/api/wit_evolution_page" && u.searchParams.get("detail") === "map", async (r) => {
    const res = await r.fetch();
    const d = await res.json();
    for (const f of d.map?.flags ?? []) if (f.family === "cycles") Object.assign(f, { blame: "bounded", horizon: false, progress: { k: 20, reading: false } });
    return r.fulfill({ response: res, json: d });
  });
  await page.goto(`${S.base}${LINK()}`);
  await panelAt(page);
  await page.waitForFunction(() => document.querySelector("#hx-panel .hm-flag")?.textContent?.includes("the earlier history isn't read yet"));
  await page.waitForTimeout(500);
  const fid = await page.$eval("#hx-panel .hm-flag .hm-mute", (b) => b.getAttribute("data-mute"));
  assert.deepEqual(asked, [fid], "one request for the bounded flag");
});

// @req ARCH-26
test("a request for earlier history that fails is asked again (the loader's ladder); that it is not asked again once it lands is history-asker.test.ts's", async ({ S }) => {
  const { page } = await openPage(S, "#code");
  const asked: string[] = [];
  let failed = 0;
  await page.route((u) => u.pathname === "/api/wit_evolution" && !!u.searchParams.get("flag"), async (r) => {
    asked.push(new URL(r.request().url()).searchParams.get("flag")!);
    if (!failed++) return r.fulfill({ status: 500, json: { error: "busy" } });
    return r.continue();
  });
  await page.route((u) => u.pathname === "/api/wit_evolution_page" && u.searchParams.get("detail") === "map", async (r) => {
    const res = await r.fetch();
    const d = await res.json();
    for (const f of d.map?.flags ?? []) if (f.family === "cycles") Object.assign(f, { blame: "bounded", horizon: false, progress: { k: 20, reading: false } });
    return r.fulfill({ response: res, json: d });
  });
  await page.goto(`${S.base}${LINK()}`);
  await panelAt(page);
  const fid = await page.$eval("#hx-panel .hm-flag .hm-mute", (b) => b.getAttribute("data-mute"));
  await expectAsked(() => asked.length >= 2);
  assert.deepEqual(asked.slice(0, 2), [fid, fid], "the failed request asked again, for the same flag");
});

/** Waits (polling the test's own state) until `ok` holds, at most 15 s. */
async function expectAsked(ok: () => boolean) {
  for (let i = 0; i < 150 && !ok(); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(ok(), "asked again");
}

// @req ARCH-31 UX-24
test("a refused mute says so in the status line (\"Couldn't mute …\") and leaves the button unpressed", async ({ S }) => {
  const { page, errors } = await openPage(S, LINK());
  await panelAt(page);
  await page.route((u) => u.pathname === "/api/wit_mute", (r) => r.fulfill({ status: 409, json: { error: "Refused: History hasn't read this commit yet" } }));
  await page.focus("#hx-panel .hm-flag .hm-mute");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("#hx-status")?.textContent?.startsWith("Couldn't"), null, { timeout: 20_000 });
  const s = await shown(page);
  assert.equal(s.status, "Couldn't mute Import cycles in src/api/a.ts: Refused: History hasn't read this commit yet.");
  assert.equal(s.pressed, "false", "nothing was muted");
  assert.equal(s.label, "Mute");
  assert.equal(s.muted, null, "no Muted row");
  assert.deepEqual(errors.filter((e) => !/409/.test(e)), []);
  await page.close();
});

// @req UX-28 ARCH-31
test("under 720 px, with the sheet open and focus on Mute, Esc collapses the sheet, puts focus on the tree and leaves the level, the link and Matrix's level as they were; in every design", async ({ S }) => {
  for (const paradigm of DESIGNS) {
    const { page, errors } = await openPage(S, LINK(), { width: 360, height: 640, paradigm });
    await historyAt(page);
    if ((await page.getAttribute("#code-stage", "data-sheet")) !== "open") await page.click("#hx-panel .tl-grip");
    await page.waitForFunction(() => document.querySelector("#code-stage")?.getAttribute("data-sheet") === "open");
    await page.waitForSelector("#hx-panel .hm-flag .hm-mute", { state: "visible", timeout: 30_000 });
    await settle(page);
    const before = await page.evaluate(() => ({ hash: location.hash, level: document.querySelector(".mx-scene")?.getAttribute("data-mx-level") ?? null, focus: document.querySelector("#hx-tree")?.getAttribute("data-focus") }));
    await page.focus("#hx-panel .hm-flag .hm-mute");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.querySelector("#code-stage")?.getAttribute("data-sheet") === "peek", null, { timeout: 10_000 });
    await settle(page);
    const after = await page.evaluate(() => ({ hash: location.hash, level: document.querySelector(".mx-scene")?.getAttribute("data-mx-level") ?? null, focus: document.querySelector("#hx-tree")?.getAttribute("data-focus"), active: document.activeElement?.id, pressed: document.querySelector("#hx-panel .hm-flag .hm-mute")?.getAttribute("aria-pressed") ?? null }));
    assert.deepEqual([after.hash, after.level, after.focus], [before.hash, before.level, before.focus], `${paradigm}: the link, the level and Matrix's level unchanged`);
    assert.equal(after.active, "hx-tree", `${paradigm}: focus back on the tree`);
    assert.notEqual(after.pressed, "true", `${paradigm}: Esc mutes nothing`);
    assert.deepEqual(errors, [], paradigm);
    await page.close();
  }
});

/** The dependency map's nodes by focus with their places, and its edges: each one's class. */
const graphOf = (page: Page) => page.evaluate(() => ({
  nodes: Object.fromEntries<{ x: string | null; y: string | null; name: string | null }>([...document.querySelectorAll<SVGGraphicsElement>("#sum-code .cv-map a.cv-node")].map((a) => [a.dataset.focus!, { x: a.querySelector("rect")!.getAttribute("x"), y: a.querySelector("rect")!.getAttribute("y"), name: a.getAttribute("aria-label") }])),
  ghosts: document.querySelectorAll("#sum-code .cv-map .cv-edge.cv-ghost").length,
  cells: [...document.querySelectorAll("#sum-code .cv-matrix td[aria-label]")].map((td) => [td.className, td.getAttribute("aria-label")]),
}));

// @req ARCH-29
test("in History, Dependencies and Matrix draw the range's union: an import not there at the playhead is a ghosted edge, said so, and the nodes keep their places as the playhead moves", async ({ S }) => {
  const at = (id: string, pic: string) => `#code?from=v1.0.0&to=${sha("c3").slice(0, 12)}&at=${sha(id)}&pic=${pic}`;
  const { page, errors } = await openPage(S, at("c2", "deps"));
  // db imports api only from c3: at c2 the edge is a ghost.
  await page.waitForFunction(() => document.querySelectorAll("#sum-code .cv-map .cv-edge.cv-ghost").length > 0, null, { timeout: 30_000 });
  await settle(page);
  const c2 = await graphOf(page);
  assert.match(c2.nodes["src/db"]!.name!, /^db: imports api \(1, not at the playhead\)/);
  await page.goto(`${S.base}${at("c3", "deps")}`);
  await page.waitForFunction(() => /imports api \(1\)/.test(document.querySelector('#sum-code .cv-map a.cv-node[data-focus="src/db"]')?.getAttribute("aria-label") ?? ""), null, { timeout: 30_000 });
  await settle(page);
  const c3 = await graphOf(page);
  assert.equal(c3.ghosts, 0, "every import there at B");
  assert.deepEqual(Object.fromEntries(Object.entries(c3.nodes).map(([k, v]) => [k, [v.x, v.y]])), Object.fromEntries(Object.entries(c2.nodes).map(([k, v]) => [k, [v.x, v.y]])), "the union's layout: every node where it was");
  await page.goto(`${S.base}${at("c2", "matrix")}`);
  await page.waitForFunction(() => !!document.querySelector("#sum-code .cv-matrix td.cv-mghost"), null, { timeout: 30_000 });
  const mx = await graphOf(page);
  assert.ok(mx.cells.some(([cls, words]) => /cv-mghost/.test(cls!) && /^db imports api: 1 file import, not at the playhead$/.test(words!)), JSON.stringify(mx.cells));
  assert.deepEqual(errors, []);
  await page.close();
});
