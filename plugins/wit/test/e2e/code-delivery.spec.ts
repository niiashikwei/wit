/**
 * Code › Delivery (FLOW-14, FLOW-15, CI-9, UI-34, FLOW-7), Flow's page as Code's fifth View, on the
 * simulated project with its newest run on main failed: the headline leads with CI on main, the alert
 * sits under it above the key numbers, the four key numbers with deploy frequency's subtitle, the range
 * footnote, the sections in order, recent deploys with their worst file and lines covered, CI's
 * bottlenecks adding up, review per landing, the Local pipeline and Waiting; an old #flow link lands
 * here with its own notice; the h1 and title name the View; every design shows it; on a phone the
 * View nav scrolls to Delivery, each chart keeps its width in a sideways scroller with its text 11 px or
 * more, and recent deploys are cards; lead time's chart marks the median and p90 of deploys.
 *
 * Run: npm run build && npx playwright test code-delivery
 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { simulate } from "../sim/project.ts";
import { axe, openPage, ready, settle, uiTest, watch, type Page } from "./fixtures.ts";

/** The sim's main as it stands, then its newest run on main failed: CI on main is red. */
function redMain(t: string) {
  const f = join(t, "bin", "gh-data.json");
  const d = JSON.parse(readFileSync(f, "utf8")) as { runs: { headBranch: string; conclusion: string }[] };
  d.runs.find((x) => x.headBranch === "main")!.conclusion = "failure";
  writeFileSync(f, JSON.stringify(d));
}
const test = uiTest("wit-delivery", { codex: true, extra: (r, t) => { simulate(r, t, "small"); redMain(t); } });
const HASH = "#code?pic=delivery&range=30d";
const KEYS = ["dora.deployFrequency", "dora.leadTime", "dora.changeFailureRate", "ci.criticalPath"];
const SECTIONS = ["dl-deploys", "dl-lead", "dl-ci", "dl-recent", "dl-review", "dl-pipeline", "dl-waiting"];

type Dora = { deploys: number; leadTime: { p50: number | null; p90: number | null }; leadHistogram: { label: string; upTo: number | null }[]; recent: { id: string; files: number; worst: { path: string; score: number } | null; covered: number | null; leadMs: number | null; failed: { by: string | null } | null }[]; restore: { values: number[] }; ciMain: { failing: boolean; jobs: string[]; workflow: string }[] };
type Ci = { meanPathMs: number; runsPerWeek: number; bottlenecks: { stage: string; minutesPerWeek: number }[]; week: { stage: string; minutesPerWeek: number }[] };
const api = <T>(page: Page, path: string) => page.evaluate((p) => fetch(p).then((r) => r.json()), path) as Promise<T>;
const text = (page: Page, sel: string) => page.$eval(sel, (e) => (e as HTMLElement).innerText.replace(/\s+/g, " ").trim());
const drawn = async (page: Page) => {
  await page.waitForSelector("#dl-recent", { state: "attached", timeout: 30_000 });
  await settle(page);
};

// @req FLOW-14 UI-34 FLOW-7
test("Code › Delivery leads with CI on main, puts its alert under the headline, and shows the four key numbers, the footnote and every section", async ({ S }) => {
  const { page, errors } = await openPage(S, HASH);
  await drawn(page);
  assert.equal(await text(page, "#tab-title"), "Code › Delivery");
  assert.match(await page.title(), /^Delivery · Code · /);
  assert.deepEqual(await page.$$eval("nav.cv-views a", (l) => l.map((a) => [a.textContent!.trim(), a.getAttribute("aria-current")])), [["Map", null], ["Dependencies", null], ["Matrix", null], ["Tests", null], ["Delivery", "page"]]);
  assert.match(await text(page, ".cv-views + .dl-note, .dl-note"), /How fast and safely does code ship\?/);
  const head = await text(page, "#sum-code .headline");
  assert.match(head, /^CI on main has failed for \d+ (s|min|h|d), so a release now would likely ship a failing build \(inferred\)/, head);
  assert.ok(!/nothing can deploy/i.test(head));
  const at = (sel: string) => page.$eval(sel, (e) => e.getBoundingClientRect().top);
  assert.ok((await at("#sum-code .headline")) < (await at("#dl-alert")) && (await at("#dl-alert")) < (await at("#sum-code .nums")), "the alert sits under the headline, above the key numbers");
  assert.match(await text(page, "#dl-alert"), /^CI on main fails: /);
  assert.equal(await page.$eval("#dl-alert", (e) => e.getAttribute("aria-live")), null, "not a live region");
  assert.deepEqual(await page.$$eval("#sum-code .nums .num", (t) => t.map((x) => (x as HTMLElement).dataset.metric)), KEYS);
  const sub = await text(page, '#sum-code .num[data-metric="dora.deployFrequency"] .num-sub');
  assert.match(sub, /≈\$[\d.]+ per deploy/);
  assert.match(sub, /CI on main failing for/);
  assert.equal(await page.$$eval('#sum-code .num[data-metric="dora.deployFrequency"] .num-sub .sub-warn', (l) => l.length), 1, "the warn mark on the CI part only");
  assert.match(await text(page, "#dl-foot"), /whole range/);
  assert.ok((await at("#sum-code .nums")) < (await at("#dl-foot")));
  const tops = await Promise.all(SECTIONS.map((id) => at(`#${id}`)));
  assert.deepEqual([...tops].sort((a, b) => a - b), tops, "the sections in order");
  assert.match(await text(page, "#dl-lead"), /Each deploy's median commit lead time \(\d+ deploys?\)/);
  // The median and p90 of deploys are marked on the chart, over the buckets they fall in.
  const d = await api<Dora>(page, "/api/wit_dora?range=30d");
  const bucketOf = (ms: number) => d.leadHistogram.find((b) => b.upTo == null || ms < b.upTo)!.label;
  const marks = await page.$$eval("#dl-lead svg .hist-mark", (l) => l.map((g) => [g.getAttribute("data-bucket"), g.textContent!.trim()]));
  const want = [[bucketOf(d.leadTime.p50!), "median"], [bucketOf(d.leadTime.p90!), "p90"]];
  assert.deepEqual(marks, want[0]![0] === want[1]![0] ? [[want[0]![0], "median · p90"]] : want);
  assert.match(await text(page, "#dl-review"), /Changes landed by merge or PR[\s\S]*Landings approved by a review agent[\s\S]*Landings reviewed by either route/);
  assert.match(await text(page, "#dl-pipeline"), /Practices › Machine/);
  assert.match(await text(page, "#dl-waiting"), /on hooks/i);
  assert.deepEqual(await axe(page), []);
  assert.deepEqual(errors, []);
});

// @req FLOW-15 CI-9
test("recent deploys carry their worst file and lines covered, and CI's bottlenecks add up to the mean critical path × runs a week", async ({ S }) => {
  const { page } = await openPage(S, HASH);
  await drawn(page);
  const d = await api<Dora>(page, "/api/wit_dora?range=30d");
  assert.ok(d.deploys > 0 && d.recent.some((r) => r.files > 0), "the sim's deploys have files");
  assert.ok(d.ciMain.some((c) => c.failing), "CI on main is red in this project");
  const rows = await page.$$eval("#dl-recent tbody tr", (l) => l.length);
  assert.equal(rows, d.recent.length);
  const fixed = d.recent.find((r) => r.failed?.by);
  if (fixed) {
    assert.match(await text(page, `#dl-recent tr[data-deploy="${fixed.id}"]`), /fixed by/i);
    // The fixing commit links to History from the deploy to the fix (2.16 §6).
    const href = await page.$eval(`#dl-recent tr[data-deploy="${fixed.id}"] a[href*="to="]`, (a) => a.getAttribute("href")!);
    assert.equal(new URLSearchParams(href.split("?")[1]).get("to"), fixed.failed!.by);
  }
  // CI on main's alert opens History on the failing commit.
  assert.match((await page.$eval("#dl-alert a", (a) => a.getAttribute("href")))!, /^#code\?(from=[^&]+&)?to=/);
  const worst = d.recent.find((r) => r.worst);
  if (worst) {
    const row = await text(page, `#dl-recent tr[data-deploy="${worst.id}"]`);
    assert.ok(row.includes(`CRAP ${worst.worst!.score}`), row);
  }
  assert.match(await text(page, "#dl-recent"), /estimated from each touched file's line rate in today's report/);
  const c = await api<Ci>(page, "/api/wit_ci?range=30d");
  const sum = c.bottlenecks.reduce((s, b) => s + b.minutesPerWeek, 0);
  assert.ok(Math.abs(sum - (c.meanPathMs / 60_000) * c.runsPerWeek) < 0.1 * c.bottlenecks.length + 0.01, `${sum} vs ${c.meanPathMs} × ${c.runsPerWeek}`);
  const ci = await text(page, "#dl-ci");
  assert.match(ci, /Critical-path min\/wk over 30 days, all branches: [\d.]+ min \([\d.]+ runs a week, [\d.]+ min average\)/);
  assert.match(ci, /queue/);
  assert.match(ci, new RegExp(`${c.bottlenecks[0]!.stage} averages [\\d.]+ of [\\d.]+ min a week over 30 days`));
  assert.match(await page.$eval("#dl-ci a.dl-impr", (a) => a.getAttribute("href")!), /^#improvements/);
});

// @req UI-34 FLOW-14
test("an old #flow link lands on Code › Delivery with its own notice, and each design shows the page", async ({ S }) => {
  // openPage waits for the view the link names; an old link's view is the one it lands on.
  const page = await S.browser.newPage();
  const { errors } = watch(page);
  await page.goto(`${S.base}#flow`, { waitUntil: "domcontentloaded" });
  await ready(page, "code");
  await page.waitForFunction(() => location.hash.startsWith("#code") && location.hash.includes("pic=delivery"));
  assert.match(await text(page, ".merge-notice"), /You opened Flow; it's Code › Delivery now/);
  assert.deepEqual(errors, []);
  for (const paradigm of ["samsara", "matrix"]) {
    const o = await openPage(S, HASH, { paradigm });
    await o.page.waitForSelector("#dl-recent", { state: "attached", timeout: 30_000 });
    assert.match(await text(o.page, "#dl-alert"), /^CI on main fails: /, paradigm);
    assert.deepEqual(o.errors, [], paradigm);
  }
  const map = await openPage(S, "#code?range=30d");
  await map.page.waitForSelector('a:has-text("See delivery")', { state: "attached", timeout: 30_000 });
  assert.match(await map.page.$eval('a:has-text("See delivery")', (a) => a.getAttribute("href")!), /^#code\?.*pic=delivery/);
});

// @req UI-34 FLOW-14
test("on a phone the View nav scrolls to Delivery, with an edge fade, each chart keeps its width in a sideways scroller with text 11 px or more, and recent deploys are cards", async ({ S }) => {
  const { page } = await openPage(S, HASH, { width: 360, height: 780 });
  await drawn(page);
  // Read in one go on the live node: a live re-render can swap the nav between a query and its style.
  const nav = await page.evaluate(() => {
    const n = document.querySelector("#sum-code nav.cv-views")!;
    const cur = n.querySelector('[aria-current="page"]')!.getBoundingClientRect();
    const r = n.getBoundingClientRect();
    const cs = getComputedStyle(n);
    return { overflow: cs.overflowX, scrolled: n.scrollLeft, inside: cur.left >= r.left - 1 && cur.right <= r.right + 1, mask: String(cs.maskImage || (cs as unknown as Record<string, string>).webkitMaskImage) };
  });
  assert.equal(nav.overflow, "auto");
  assert.ok(nav.scrolled > 0 && nav.inside, JSON.stringify(nav));
  assert.match(nav.mask, /gradient/);
  assert.equal(await page.$eval("#dl-recent table", (t) => getComputedStyle(t).display), "none");
  assert.ok((await page.$$eval("#dl-recent .dl-cards > li", (l) => l.filter((x) => (x as HTMLElement).checkVisibility()).length)) > 0);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "nothing wider than the phone");
  // Each chart keeps its width in a sideways scroller, so its text stays 11 px or more on screen.
  const charts = await page.$$eval("#sum-code .dl-scroll", (l) => l.map((sc) => {
    const svg = sc.querySelector(".dl-chart svg") as SVGSVGElement;
    const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
    const sizes = [...svg.querySelectorAll("text")].map((t) => parseFloat(getComputedStyle(t).fontSize) * scale);
    return { label: sc.getAttribute("aria-label"), scrolls: sc.scrollWidth > sc.clientWidth, overflow: getComputedStyle(sc).overflowX, smallest: Math.min(...sizes) };
  }));
  assert.equal(charts.length, 2, JSON.stringify(charts));
  for (const c of charts) {
    assert.ok(c.scrolls && c.overflow === "auto", `${c.label} scrolls sideways`);
    assert.ok(c.smallest >= 11, `${c.label}: text ${c.smallest.toFixed(1)} px`);
  }
  assert.deepEqual(await axe(page), []);
});
