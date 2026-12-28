/**
 * Improvements, Discover's new home (DISC-7, TRIAL-4, UI-35), on a project with every source of data
 * (test/sim/project.ts): a nav of four Views (Next · Trials · Guardrails · Catalogue); Next is one
 * ranked list of the briefing's changes, each row carrying its briefing rank, with the critical items
 * pinned above it, the Keep apart and one row per item; Guardrails shown once at the latest report's
 * commit with Held back; Catalogue's needs, scan and benchmarks; an old #discover link lands on Next;
 * the same rows in Matrix (every design in node); Guardrails by rule name under a red CI line; the phone's
 * 44 px Kind select and targets; the rate Next names, set only by wit_rate_set's POST (BUD-18). Trials, with a project
 * that has them, are in req-shell-discover.spec.ts.
 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { simulate } from "../sim/project.ts";
import { axe, openPage, settle, uiTest, type Page } from "./fixtures.ts";

/** The sim's main as it stands, then its newest run on main failed: CI on main is red (a tier-1 item, and Guardrails' red line). */
function redMain(t: string) {
  const f = join(t, "bin", "gh-data.json");
  const d = JSON.parse(readFileSync(f, "utf8")) as { runs: { headBranch: string; conclusion: string }[] };
  d.runs.find((x) => x.headBranch === "main")!.conclusion = "failure";
  writeFileSync(f, JSON.stringify(d));
}
const test = uiTest("wit-improve", { codex: true, extra: (r, t) => { simulate(r, t, "small"); redMain(t); } });
const CHANGES = ["improvements", "actions", "discover"];

type Item = { id: string; rank: number; tier: number; title: string; kind: string; source: string; unpriced: boolean; expectedUsdMonth: number | null };
type Brief = { items: Item[]; keep: { id: string; title: string } | null; guardrails: { ok: boolean; at: string | null; head: boolean; results: { rule: string; name: string; ok: boolean; detail: string }[] } };

const briefingOf = (page: Page) => page.evaluate(() => fetch("/api/wit_briefing?range=7d&full=1").then((r) => r.json())) as Promise<Brief>;
const rows = async (page: Page) => {
  await page.waitForSelector("#next-list > li", { state: "attached", timeout: 30_000 });
  await settle(page);
};
const text = (page: Page, sel: string) => page.$eval(sel, (e) => (e as HTMLElement).innerText.replace(/\s+/g, " ").trim());

// @req DISC-7 UI-35 IMPR-10
test("Improvements opens on Next: a nav of four Views, one row per change in the briefing's order carrying its rank, the critical items pinned above, the Keep apart and four key numbers", async ({ S }) => {
  const { page, errors } = await openPage(S, "#improvements");
  await rows(page);
  const b = await briefingOf(page);
  assert.deepEqual(await page.$$eval('nav[aria-label="Improvements views"] a', (l) => l.map((a) => [a.textContent!.trim(), a.getAttribute("aria-current")])), [["Next", "page"], ["Trials", null], ["Guardrails", null], ["Catalogue", null]]);
  const at = (sel: string) => page.$eval(sel, (e) => e.getBoundingClientRect().top);
  assert.ok((await at('nav[aria-label="Improvements views"]')) < (await at(".headline")) && (await at(".headline")) < (await at(".nums")), "the nav and its question above the headline, the headline above the key numbers");
  const changes = b.items.filter((x) => x.tier === 2 && CHANGES.includes(x.source));
  assert.ok(changes.length >= 3, "the sim has changes to rank");
  assert.deepEqual(await page.$$eval("#next-list > li", (l) => l.map((x) => x.id)), changes.map((x) => `next-${x.id}`));
  assert.deepEqual(await page.$$eval("#next-list > li .nx-rank", (l) => l.map((x) => x.textContent!.trim())), changes.map((x) => String(x.rank)), "each row carries its briefing rank");
  assert.equal(new Set(changes.map((x) => x.id)).size, changes.length, "one item, one row");
  const crit = b.items.filter((x) => x.tier === 1);
  assert.deepEqual(await page.$$eval("#next-critical li", (l) => l.map((x) => (x as HTMLElement).dataset.item)), crit.map((x) => x.id));
  if (b.keep) assert.match(await text(page, "#next-keep"), new RegExp(`Already earning[\\s\\S]*${b.keep.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  const first = changes.find((x) => !x.unpriced)!;
  const head = await text(page, "#sum-improvements .headline");
  assert.ok(head.startsWith(crit.length ? `After the ${crit.length} critical item${crit.length === 1 ? "" : "s"}, start with “${first.title}”` : `Start with “${first.title}”`), head);
  assert.deepEqual(await page.$$eval("#sum-improvements .nums .num", (t) => t.map((x) => (x as HTMLElement).dataset.metric)), ["improvements.minutesPerWeek", "briefing.valueUsdMonth", "trials.open", "guardrails.ok"]);
  // A row opens in place; a Discover row opens to its decision card.
  const btn = page.locator("#next-list > li").first().locator('[data-act="next-open"]');
  assert.equal(await btn.getAttribute("aria-expanded"), "false");
  await btn.click();
  await page.waitForFunction(() => document.querySelector('#next-list > li [data-act="next-open"]')?.getAttribute("aria-expanded") === "true");
  assert.equal(await page.$eval("#next-list > li .nx-more", (p) => p.id), `nx-${changes[0]!.id}`);
  const disc = changes.find((x) => x.source === "discover");
  if (disc) {
    await page.click(`[data-act="next-open"][data-id="${disc.id}"]`);
    await page.waitForSelector(`#nx-${disc.id.replace(/[^\w-]/g, "\\$&")} article.dcard`, { state: "attached" });
  }
  assert.deepEqual(errors, []);
  await page.close();
});

// @req DISC-7
test("Next's Kind filter: each kind with its count, the other rows hidden, not removed; All brings them back", async ({ S }) => {
  const { page, errors } = await openPage(S, "#improvements");
  await rows(page);
  const b = await briefingOf(page);
  const changes = b.items.filter((x) => x.tier === 2 && CHANGES.includes(x.source));
  const kind = changes[0]!.kind;
  const n = changes.filter((x) => x.kind === kind).length;
  assert.equal(await text(page, `#next-kinds [data-act="next-kind"][data-kind="${kind}"]`), `${kind} ${n}`);
  await page.click(`#next-kinds [data-act="next-kind"][data-kind="${kind}"]`);
  await page.waitForFunction((k) => document.querySelector(`#next-kinds [data-kind="${k}"]`)?.getAttribute("aria-pressed") === "true", kind);
  assert.equal(await page.$$eval("#next-list > li:not([hidden])", (l) => l.length), n);
  assert.equal(await page.$$eval("#next-list > li", (l) => l.length), changes.length, "hidden, not removed");
  await page.click('#next-kinds [data-act="next-kind"][data-kind=""]');
  await page.waitForFunction(() => document.querySelectorAll("#next-list > li[hidden]").length === 0);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req DISC-7 UI-11 IMPR-10 IMPR-11 DISC-13
test("Guardrails shows the rules once, at the latest report's commit, with Held back or the line saying when it appears; Catalogue shows needs, the scan and benchmarks", async ({ S }) => {
  const { page, errors } = await openPage(S, "#improvements?pic=guardrails");
  await page.waitForSelector("#guard-rules li", { state: "attached", timeout: 30_000 });
  const b = await briefingOf(page);
  assert.deepEqual(await page.$$eval('nav[aria-label="Improvements views"] a[aria-current="page"]', (l) => l.map((a) => a.textContent!.trim())), ["Guardrails"]);
  assert.equal(await page.$$eval("#guard-rules li", (l) => l.length), b.guardrails.results.length);
  if (b.guardrails.at) assert.equal((await text(page, "#guard-at")).split(b.guardrails.at.slice(0, 7)).length, 2, "the commit named once");
  assert.ok(await page.$("#held-back, #held-note"), "Held back, or the line saying when it appears");
  assert.equal(await page.$("#next-list"), null, "only the picked View");
  const metrics = () => page.$$eval("#sum-improvements .nums .num", (t) => t.map((x) => (x as HTMLElement).dataset.metric));
  assert.deepEqual(await metrics(), ["guardrails.ok", "trials.lastVerdict", "coverage.lines", "tests.count"], "Guardrails' own key numbers");
  await page.click('nav[aria-label="Improvements views"] a[data-pic="catalogue"]');
  await page.waitForFunction(() => location.hash.startsWith("#improvements?pic=catalogue"));
  await page.waitForSelector("#sum-improvements section[aria-labelledby=need-h]", { state: "attached", timeout: 30_000 });
  assert.ok(await page.$("#sum-improvements .scan"));
  assert.ok(await page.$("#sum-improvements section[aria-labelledby=bench-h]"), "and the benchmarks");
  assert.deepEqual(await metrics(), ["discover.value", "discover.needs", "discover.lastScan", "discover.recommendations"], "Catalogue's own key numbers");
  await page.click('nav[aria-label="Improvements views"] a[data-pic="trials"]');
  await page.waitForFunction(() => document.querySelector('#sum-improvements .nums .num[data-metric="trials.finished"]'));
  assert.deepEqual(await metrics(), ["trials.open", "trials.finished", "trials.sessionsSince", "savings.developerHours"], "Trials' own key numbers");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UI-35 DISC-7
test("an old #discover link lands on Improvements › Next, and there is no Discover tab", async ({ S }) => {
  const { page, errors } = await openPage(S, "#overview");
  await page.goto(`${S.base}#discover`);
  await rows(page);
  assert.ok(await page.evaluate(() => location.hash.startsWith("#improvements")), "the link is rewritten");
  assert.equal(await page.$("#tab-discover"), null);
  assert.deepEqual(errors, []);
  await page.close();
});

// Every design's rows are checked in node (improvements-view.test.ts); one design in the browser.
// @req DISC-7 UX-2
test("matrix: Improvements › Next shows the same rows with their ranks", async ({ S }) => {
  const { page, errors } = await openPage(S, "#improvements", { paradigm: "matrix" });
  await rows(page);
  const b = await briefingOf(page);
  const changes = b.items.filter((x) => x.tier === 2 && CHANGES.includes(x.source));
  assert.deepEqual(await page.$$eval("#next-list > li .nx-rank", (l) => l.map((x) => x.textContent!.trim())), changes.map((x) => String(x.rank)));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req DISC-7 UI-35 IMPR-10 IMPR-11
test("Guardrails: the rules by name, and while CI on main fails its red line above the headline", async ({ S }) => {
  const { page, errors } = await openPage(S, "#improvements?pic=guardrails");
  await page.waitForSelector("#guard-rules > li", { timeout: 30_000 });
  await settle(page);
  const b = await briefingOf(page);
  assert.deepEqual(await page.$$eval("#guard-rules > li b", (l) => l.map((x) => x.textContent!.trim())), b.guardrails.results.map((r) => r.name));
  assert.deepEqual(await page.$$eval("#guard-rules > li", (l) => l.map((x) => x.getAttribute("title"))), b.guardrails.results.map((r) => r.rule), "the id in a tooltip");
  assert.ok(b.guardrails.results.every((r) => r.name !== r.rule), JSON.stringify(b.guardrails.results));
  assert.ok(b.items.some((x) => x.tier === 1 && x.source === "ci"), "main is red");
  const at = (sel: string) => page.$eval(sel, (e) => e.getBoundingClientRect().top);
  assert.ok((await at("#guard-ci")) < (await at(".headline")) && (await at(".headline")) < (await at(".nums")));
  assert.match(await text(page, ".headline"), /CI on main is failing, which guardrails don't check\.$/);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req BUD-18 DISC-7
test("your rate is written only by wit_rate_set's POST from Wit's page: a GET is refused, Next then says your rate, a refused rate answers 409 and 0 clears it", async ({ S }) => {
  const { page, errors } = await openPage(S, "#improvements");
  await rows(page);
  const before = await text(page, "#next-rate .nx-rate-long");
  const call = (init: { usd: number; method?: string; header?: boolean }) =>
    page.evaluate(async ([o, root]) => (await fetch(o.method === "GET" ? `/api/wit_rate_set?usd=${o.usd}` : "/api/wit_rate_set", o.method === "GET" ? {} : { method: "POST", headers: { "content-type": "application/json", ...(o.header === false ? {} : { "x-wit": "1" }) }, body: JSON.stringify({ usd: o.usd, scope: "project", project: root }) })).status, [init, S.root] as const);
  try {
    assert.equal(await call({ usd: 150, method: "GET" }), 405);
    assert.equal(await call({ usd: 150, header: false }), 403);
    assert.equal(await call({ usd: -5 }), 409, "a rate Wit refuses");
    assert.equal(await call({ usd: 150 }), 200);
    await page.reload();
    await rows(page);
    assert.equal(await text(page, "#next-rate .nx-rate-long"), "Minutes are turned into dollars at $150/h, your rate. Set your rate in Practices");
  } finally {
    assert.equal(await call({ usd: 0 }), 200, "0 clears this project's rate");
  }
  await page.reload();
  await rows(page);
  assert.equal(await text(page, "#next-rate .nx-rate-long"), before);
  assert.deepEqual(errors.filter((e) => !/40[359]/.test(e)), []);
  await page.close();
});

// @req DISC-7 UI-13
test("on a phone (360 px) Next's rows are cards, the Kind filter is a 44 px select and nothing is wider than the phone", async ({ S }) => {
  const { page } = await openPage(S, "#improvements", { width: 360, height: 780 });
  await rows(page);
  const sel = await page.$eval("#next-kind-select", (s) => { const r = s.getBoundingClientRect(); return { h: Math.round(r.height), shown: getComputedStyle(s).display !== "none" }; });
  assert.ok(sel.shown && sel.h >= 44, JSON.stringify(sel));
  assert.equal(await page.$eval("#next-kinds .nx-kinds-btns", (s) => getComputedStyle(s).display), "none");
  // Picking a kind hides the other rows (never removes them) and keeps focus on the select.
  await page.focus("#next-kind-select");
  await page.selectOption("#next-kind-select", "Fix");
  await page.waitForFunction(() => document.querySelector<HTMLLIElement>('#next-list > li[data-kind="Action"]')?.hidden === true);
  const shown = await page.$$eval("#next-list > li", (l) => l.map((x) => [(x as HTMLElement).dataset.kind, (x as HTMLElement).hidden]));
  assert.ok(shown.length > 2 && shown.every(([k, h]) => h === (k !== "Fix")), JSON.stringify(shown));
  assert.equal(await page.evaluate(() => document.activeElement?.id), "next-kind-select");
  assert.deepEqual(await page.$$eval("#next-kind-select option", (l) => l.map((o) => o.textContent!.replace(/ \d+$/, ""))), ["All", "Fix", "Action", "Try", "Switch", "Drop"], "every kind, a zero too");
  // Every link and button on a row, the Views nav and the critical links are 44 px tall.
  const small = await page.$$eval('nav[aria-label="Improvements views"] a, #next-critical a, #next-list > li:not([hidden]) .nx-ev a, #next-list > li:not([hidden]) button, #next-rate a', (l) => l.filter((e) => e.getClientRects().length).map((e) => [e.textContent!.trim(), Math.round(e.getBoundingClientRect().height)] as const).filter(([, h]) => h < 44));
  assert.deepEqual(small, []);
  assert.match(await text(page, "#next-rate"), /^Dollars at \$\d+\/h, (the default|your rate) · set yours$/);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 360), "nothing wider than the phone");
  assert.deepEqual(await axe(page), []);
  // Trials' and Catalogue's buttons too.
  for (const [pic, sel] of [["trials", '[data-act="compare-open"]'], ["catalogue", '[data-act="scan-open"]']] as const) {
    await page.goto(`${S.base}#improvements?pic=${pic}`);
    await page.waitForSelector(sel, { timeout: 30_000 });
    assert.ok((await page.$eval(sel, (e) => e.getBoundingClientRect().height)) >= 44, pic);
  }
  await page.close();
});
