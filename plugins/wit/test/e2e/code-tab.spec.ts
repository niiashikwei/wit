/**
 * The one Code tab (UI-34, UX-24) in headless Chrome: Quality and Code are one tab whose Views
 * (Map, Dependencies, Matrix, Tests) are chosen by `pic=`. Old links land: `#quality` and `#tests`
 * on Tests, every old `lens=` on its View by the migration table (the link is rewritten in place), a
 * legacy link that names a metric on that metric's new home; each shows the merge notice as a panel
 * line, never a toast. A bare `#code` opens the Map, with the notice only for someone upgrading who
 * has not dismissed it (dismissing writes `wit-merge-notice`). The View control and the ⌘K intents'
 * labels agree with the View they open.
 *
 * Run: npm run build && npx playwright test code-tab
 */
import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { INTENTS } from "../../web/src/nav.js";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { answersFor, MERGE_NOTICE, ready, settle, uiTest, viewOf, watch, type Page, type Suite } from "./fixtures.ts";
import { seedQuality } from "./req-flow-quality-seed.ts";

const test = uiTest("wit-codetab");
/** A project with source in src/ and tests in three layers, most of them about other code (req-flow-quality-seed.ts). */
const tested = uiTest("wit-codetab-tests", { extra: seedQuality });
const DESIGNS: string[] = (PARADIGMS as { id: string }[]).map((p) => p.id);
/** The merge notice's words, exactly. */
const NOTICE = "Quality is now Code › Tests; the import graph is Dependencies";
/** Each View's name on the View control. */
const PIC_LABEL: Record<string, string> = { map: "Map", deps: "Dependencies", matrix: "Matrix", tests: "Tests", delivery: "Delivery" };

/** Opens a link in a design (the saved one when none) and waits for the view it lands on. */
async function open(S: Suite, hash: string, view: string, paradigm?: string): Promise<{ page: Page; errors: string[] }> {
  const page = await S.browser.newPage();
  const { errors } = watch(page);
  const link = paradigm ? `${hash}${hash.includes("?") ? "&" : "?"}paradigm=${paradigm}` : hash;
  await page.goto(S.base + link, { waitUntil: "domcontentloaded" });
  await ready(page, view, paradigm);
  return { page, errors };
}

/** Where a page landed: its hash's view and parameters, the View control's current View and the merge notice (shown, a toast or not, and focusable). */
async function landed(page: Page) {
  return page.evaluate((text) => {
    const [path, query = ""] = location.hash.replace(/^#/, "").split("?");
    const params = Object.fromEntries([...new URLSearchParams(query)].filter(([k]) => k !== "paradigm"));
    const cur = document.querySelector('#sum-code .cv-views a[aria-current="page"]') as HTMLElement | null;
    const colour = document.querySelector('#sum-code .cv-colour a[aria-current="true"]') as HTMLElement | null;
    const notes = [...document.querySelectorAll(".merge-notice")].filter((e) => (e as HTMLElement).checkVisibility());
    const note = notes[0] as HTMLElement | undefined;
    return {
      view: path,
      params,
      pic: cur?.dataset.pic ?? null,
      picText: cur?.textContent?.trim() ?? null,
      colour: colour?.dataset.colour ?? null,
      notice: notes.length,
      words: note?.textContent?.includes(text) ?? false,
      toast: !!note && (!!note.closest(".toast, [role=status], [role=alert]") || note.matches("[role=status], [role=alert]")),
      focusable: !!note?.querySelector("button"),
    };
  }, NOTICE);
}

/** Old links and where each lands: the rewritten link's view and parameters, the View, the colour (Map only) and whether the merge notice shows. */
const LINKS: [string, string, Record<string, string>, string | null, string | null, boolean][] = [
  ["#quality", "code", { pic: "tests" }, "tests", null, true],
  ["#tests", "code", { pic: "tests" }, "tests", null, true],
  ["#code?lens=map", "code", { pic: "deps" }, "deps", null, true],
  ["#code?lens=treemap", "code", { colour: "complexity" }, "map", "complexity", true],
  ["#code?lens=treemap:churn", "code", { colour: "churn" }, "map", "churn", true],
  ["#code?lens=treemap:coverage", "code", { colour: "coverage" }, "map", "coverage", true],
  ["#code?lens=treemap:size", "code", { colour: "size" }, "map", "size", true],
  ["#code?lens=matrix", "code", { pic: "matrix" }, "matrix", null, true],
  ["#code", "code", {}, "map", "flags", false],
  ["#code?pic=tests", "code", { pic: "tests" }, "tests", null, false],
  ["#quality?metric=tests.flaky", "code", { pic: "tests", metric: "tests.flaky" }, "tests", null, true],
  ["#quality?metric=code.hotspots", "code", { metric: "code.hotspots" }, "map", "flags", true],
  ["#quality?metric=ai.rework", "cost", { metric: "ai.rework" }, null, null, true],
  ["#quality?metric=process.corrections", "cost", { metric: "process.corrections" }, null, null, true],
];

// @req UI-34 UX-24 UI-8
test("old links land on the Code View the migration table names, rewritten in place, with the merge notice as a focusable panel line wherever a legacy link arrives", async ({ S }) => {
  const problems: string[] = [];
  for (const [link, view, params, pic, colour, notice] of LINKS) {
    const { page, errors } = await open(S, link, view);
    // The Map's Colour by comes with wit_codebase's answer, which may land after the view is ready.
    if (colour) await page.waitForSelector('#sum-code .cv-colour a[aria-current="true"]', { timeout: 20_000 });
    const got = await landed(page);
    if (got.view !== view) problems.push(`${link}: landed on ${got.view}, not ${view}`);
    const sorted = (o: Record<string, string>) => JSON.stringify(Object.entries(o).sort());
    if (sorted(got.params) !== sorted(params)) problems.push(`${link}: the link reads ${JSON.stringify(got.params)}, not ${JSON.stringify(params)}`);
    if (view === "code" && got.pic !== pic) problems.push(`${link}: the View control is on ${got.pic}, not ${pic}`);
    if (view === "code" && got.picText !== PIC_LABEL[pic!]) problems.push(`${link}: the current View reads ${got.picText}`);
    if (colour && got.colour !== colour) problems.push(`${link}: coloured by ${got.colour}, not ${colour}`);
    if ((got.notice > 0) !== notice) problems.push(`${link}: ${notice ? "no merge notice" : "a merge notice"}`);
    if (got.notice > 1) problems.push(`${link}: the merge notice shows ${got.notice} times`);
    if (notice && !got.words) problems.push(`${link}: the notice does not read "${NOTICE}"`);
    if (got.toast) problems.push(`${link}: the notice is a toast or a live region`);
    if (notice && !got.focusable) problems.push(`${link}: the notice is not a focusable panel line`);
    if (errors.length) problems.push(`${link}: ${errors.join("; ")}`);
    await page.close();
  }
  assert.deepEqual(problems, []);
});

for (const id of DESIGNS) {
  // @req UI-34 UX-24 ARCH-12
  test(`${id}: #quality lands on Code › Tests with the merge notice, and the View control moves between Map, Dependencies, Matrix and Tests`, async ({ S }) => {
    const { page, errors } = await open(S, "#quality", "code", id);
    const first = await landed(page);
    assert.equal(first.pic, "tests");
    assert.equal(first.notice, 1, "the merge notice shows once");
    for (const pic of ["deps", "matrix", "map", "tests"]) {
      await page.click(`#sum-code .cv-views a[data-pic="${pic}"]`);
      await page.waitForFunction((p) => (new URLSearchParams(location.hash.split("?")[1] ?? "").get("pic") ?? "map") === p, pic);
      await ready(page, "code", id);
      const got = await landed(page);
      assert.equal(got.pic, pic, `${id}: the View control follows the link`);
      assert.equal(got.picText, PIC_LABEL[pic]);
      assert.equal(got.notice, 0, `${id}: the notice belongs to the arrival, not to the next View`);
    }
    assert.deepEqual(errors, []);
    await page.close();
  });
}

/** Each View's detail sections, in order: the structure Views share the tables and churn hotspots; Tests holds what Quality's details held. */
const DETAILS: Record<string, string[]> = {
  map: ["v-codetables", "v-churn"],
  deps: ["v-codetables", "v-churn"],
  matrix: ["v-codetables", "v-churn"],
  tests: ["v-tests", "v-changes", "v-code"],
};

// @req UI-34
test("each View's details show its own sections and none of another View's, also after moving from one View's details to another's", async ({ S }) => {
  const problems: string[] = [];
  const shown = (page: Page) => page.$$eval("#det-code > .view", (vs) => vs.filter((v) => !(v as HTMLElement).hidden && v.innerHTML.trim()).map((v) => v.id));
  for (const [pic, want] of Object.entries(DETAILS)) {
    const { page, errors } = await open(S, `#code?${pic === "map" ? "" : `pic=${pic}&`}details=1`, "code");
    await page.waitForFunction((ids) => ids.every((id) => document.getElementById(id)?.innerHTML.trim()), want, { timeout: 20_000 });
    const got = await shown(page);
    if (JSON.stringify(got) !== JSON.stringify(want)) problems.push(`${pic}: details show ${got.join(", ")}, not ${want.join(", ")}`);
    // Another View's details in the same page: its own sections replace these.
    const next = pic === "tests" ? "deps" : "tests";
    await page.evaluate((n) => { location.hash = `#code?pic=${n}&details=1`; }, next);
    await page.waitForFunction((ids) => ids.every((id) => document.getElementById(id)?.innerHTML.trim()), DETAILS[next]!, { timeout: 20_000 });
    const after = await shown(page);
    if (JSON.stringify(after) !== JSON.stringify(DETAILS[next])) problems.push(`${pic} → ${next}: details show ${after.join(", ")}`);
    if (errors.length) problems.push(`${pic}: ${errors.join("; ")}`);
    await page.close();
  }
  assert.deepEqual(problems, []);
});

/** The intents that open the Code tab, and the View each opens. */
const CODE_INTENTS: [string, string][] = [
  ["Flaky tests", "tests"],
  ["Is coverage dropping?", "tests"],
  ["Import cycles", "map"],
  ["Dependencies: modules and their imports", "deps"],
  ["Code hotspots", "map"],
  ["Complexity: most complex functions", "map"],
  ["Test pyramid and its layers", "tests"],
  ["Patch coverage", "tests"],
  // Flow's questions, on Code › Delivery since 2.16 (FLOW-14).
  ["Why is CI slow?", "delivery"],
  ["How fast do we ship?", "delivery"],
  ["Cost per deploy", "delivery"],
];

// @req UI-34 UI-10
test("⌘K: every intent that opens the Code tab names its View in its label, and lands on that View with the View control agreeing", async ({ S }) => {
  const listed = (INTENTS as { label: string; target: { view?: string } }[]).filter((i) => i.target.view === "code" || i.target.view === "quality").map((i) => i.label).sort();
  assert.deepEqual(listed, CODE_INTENTS.map(([l]) => l).sort(), "every Code intent is checked here");
  const problems: string[] = [];
  for (const [label, pic] of CODE_INTENTS) {
    const { page, errors } = await open(S, "#overview", "overview");
    await page.keyboard.press("Control+k");
    await page.waitForSelector("#pal:not([hidden])", { state: "attached" });
    await page.fill("#pal-q", label);
    const hit = page.locator("#pal-res li[data-i]", { has: page.locator("b", { hasText: label }) }).first();
    await hit.waitFor();
    const hint = (await hit.locator(".meta").textContent())?.trim() ?? "";
    if (!hint.startsWith(`Code › ${PIC_LABEL[pic]}`)) problems.push(`${label}: its label reads "${hint}", not Code › ${PIC_LABEL[pic]}`);
    await hit.click();
    await page.waitForFunction(() => location.hash.startsWith("#code"), undefined, { timeout: 20_000 });
    await ready(page, "code");
    const got = await landed(page);
    if (got.pic !== pic) problems.push(`${label}: landed on ${got.pic}, not ${pic}`);
    if (!hint.startsWith(`Code › ${got.picText}`)) problems.push(`${label}: the label says "${hint}" but the View control says ${got.picText}`);
    if (errors.length) problems.push(`${label}: ${errors.join("; ")}`);
    await page.close();
  }
  assert.deepEqual(problems, []);
});

test.describe("on a first visit", () => {
  test.use({ visitor: "first" });

  // @req UX-24 UI-34
  test("someone upgrading sees the merge notice on a bare #code until they dismiss it, which writes wit-merge-notice", async ({ S }) => {
    // Upgrading: the page finds a key every page before 2.12 wrote.
    const page = await S.browser.newPage();
    const { errors } = watch(page);
    await page.addInitScript(() => { if (!sessionStorage.getItem("wit-e2e-upgrader")) { sessionStorage.setItem("wit-e2e-upgrader", "1"); localStorage.setItem("wit-tests-grouping", "layer"); } });
    await page.goto(`${S.base}#code`, { waitUntil: "domcontentloaded" });
    await ready(page, viewOf("#code"));
    let got = await landed(page);
    assert.equal(got.pic, "map");
    assert.equal(got.notice, 1, "an upgrader sees the notice on the Map");
    assert.ok(got.words && got.focusable && !got.toast, "a focusable panel line with the notice's words, never a toast");
    await page.focus(".merge-notice button");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => !document.querySelector(".merge-notice"));
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), MERGE_NOTICE) !== null, true, "dismissing writes wit-merge-notice");
    // The next visit, in another page of the same browser (a reload would drop this page's script, and with it the shell coverage of the dismissal).
    const next = await S.browser.newPage();
    const nextErrors = watch(next).errors;
    await next.goto(`${S.base}#code`, { waitUntil: "domcontentloaded" });
    await ready(next, "code");
    await settle(next);
    got = await landed(next);
    assert.equal(got.words, false, "dismissed, 2.12's words stay gone");
    // 2.16's line (§6), owed to someone upgrading, waited for the next page rather than replacing the one dismissed.
    assert.equal(got.notice, 1);
    assert.match(await next.locator(".merge-notice:visible").innerText(), /^Wit has seven tabs now/);
    assert.deepEqual([...errors, ...nextErrors], []);
    await next.close();
    await page.close();
  });

  // @req UX-24 UI-34
  test("someone new, with nothing from before 2.12, sees no merge notice on #code, on their first visit or their next", async ({ S }) => {
    const fresh = await open(S, "#code", "code");
    assert.equal((await landed(fresh.page)).notice, 0, "someone new sees no merge notice");
    await fresh.page.reload({ waitUntil: "domcontentloaded" });
    await ready(fresh.page, "code");
    assert.equal((await landed(fresh.page)).notice, 0, "nor on their next visit");
    assert.deepEqual(fresh.errors, []);
    await fresh.page.close();
  });
});

type Layer = { key: string; tests: number };
type TestsAnswer = { scope: string | null; pyramid: { tests: number; children: Layer[] } };

// @req UI-34 UI-20
test("in every design, light and dark, the Views control's links are in the colour of the Code view's other links, not the browser's link blue", async ({ S }) => {
  for (const paradigm of DESIGNS) for (const scheme of ["light", "dark"] as const) {
    const page = await S.browser.newPage();
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(`${S.base}#code?pic=deps&paradigm=${paradigm}`, { waitUntil: "domcontentloaded" });
    await ready(page, "code", paradigm);
    await page.waitForSelector("#code-view");
    const got = await page.evaluate(() => {
      const ink = (el: Element) => getComputedStyle(el).color;
      // A link in the Code view, as the design colours them.
      const probe = document.createElement("a");
      probe.href = "#code";
      document.querySelector("#code-view")!.append(probe);
      const want = ink(probe);
      probe.remove();
      return { want, links: [...document.querySelectorAll('#sum-code .cv-views a:not([aria-current="page"])')].map(ink) };
    });
    assert.ok(got.links.length >= 3, `${paradigm} ${scheme}: the other Views are links`);
    for (const c of got.links) assert.equal(c, got.want, `${paradigm} ${scheme}: a View's link is coloured as the view's links are`);
    await page.close();
  }
});

// @req UI-34
tested("while the tests of a module just put in focus are read, Tests waits: the whole project's count is never shown under the module's name, nor the module's as the project's", async ({ S }) => {
  const [whole, src] = answersFor(S, [["wit_tests", { grouping: "layer" }], ["wit_tests", { grouping: "layer", scope: "src" }]]) as TestsAnswer[];
  const { page, errors } = await open(S, "#code?pic=tests&details=1", "code");
  const here = page.locator("#v-tests .kpis .kpi b").first();
  await expect(here).toHaveText(String(whole!.pyramid.tests), { timeout: 20_000 });
  let answer = () => {};
  const asked = new Promise<void>((ok) => page.route("**/api/wit_tests*", async (r) => {
    const held = new Promise<void>((go) => (answer = go));
    ok();
    await held;
    await r.continue();
  }));
  for (const [focus, own] of [["&focus=src", src], ["", whole]] as const) {
    await page.evaluate((h) => { location.hash = h; }, `#code?pic=tests&details=1${focus}`);
    if (focus) await asked;
    await expect(page.locator("#v-tests")).toContainText("Waiting for the first numbers", { timeout: 20_000 });
    assert.equal(await here.count(), 0, "no count until its own is read");
    await expect.poll(async () => (answer(), await here.count()), { timeout: 20_000 }).toBe(1);
    await expect(here).toHaveText(String(own!.pyramid.tests));
  }
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UI-34 QUAL-1
tested("a module focused on the Map stays in focus on Tests, whose pyramid counts only that module's tests and is named after it", async ({ S }) => {
  const [whole, src] = answersFor(S, [["wit_tests", { grouping: "layer" }], ["wit_tests", { grouping: "layer", scope: "src" }]]) as TestsAnswer[];
  assert.equal(src!.scope, "src");
  assert.ok(src!.pyramid.tests > 0 && src!.pyramid.tests < whole!.pyramid.tests, "the seed has tests about src and tests about other code");
  // The Map's tree (UX-23), with src active from the link: Enter opens it.
  const { page, errors } = await open(S, "#code?sel=src", "code");
  await page.waitForFunction(() => document.getElementById(document.querySelector("#hx-tree")?.getAttribute("aria-activedescendant") ?? "")?.dataset.focus === "src");
  await page.focus("#hx-tree");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => new URLSearchParams(location.hash.split("?")[1] ?? "").get("focus") === "src");
  await ready(page, "code");
  await page.click('#sum-code .cv-views a[data-pic="tests"]');
  await page.waitForFunction(() => { const q = new URLSearchParams(location.hash.split("?")[1] ?? ""); return q.get("pic") === "tests" && q.get("focus") === "src"; });
  await ready(page, "code");
  await page.click('#sum-code [data-act="details"]');
  await page.waitForSelector("#v-tests .pyr-side");
  await settle(page);
  const shown = await page.evaluate(() => ({
    here: (document.querySelector("#v-tests .kpis .kpi b") as HTMLElement | null)?.innerText ?? null,
    layers: [...document.querySelectorAll("#v-tests .pyr-side .kpi")].map((k) => [(k as HTMLElement).dataset.path, (k.querySelector("b") as HTMLElement).innerText]),
    named: (document.querySelector("#v-tests .tests-scope") as HTMLElement | null)?.innerText ?? "",
  }));
  assert.equal(shown.here, String(src!.pyramid.tests), "Tests here counts the module's tests, not the project's");
  assert.deepEqual(shown.layers, src!.pyramid.children.map((c) => [c.key, String(c.tests)]), "each layer counts the module's tests");
  assert.match(shown.named, /\bsrc\b/, "the pyramid is named after the module");
  assert.deepEqual(errors, []);
  await page.close();
});
