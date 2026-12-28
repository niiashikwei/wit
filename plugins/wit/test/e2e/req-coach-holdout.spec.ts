/**
 * Practices with real evidence, end to end in headless Chrome (PRAC-8, PRAC-16, PRAC-18): the
 * holdout seed (req-coach-seed.ts) gives two practices that help on the same tasks (research first,
 * plan first) and one whose holdout is too early but whose history before/after has a verdict
 * (coverage). Each card's numbers, verdicts and "so far" are checked against Wit's own answer for
 * the same frozen store, and the total saving against the each-task-once rule worked out here.
 * Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test req-coach-holdout
 */
import assert from "node:assert/strict";
import { fmtDate } from "../../web/src/format.js";
import { approxUsd } from "../../web/src/practices.js";
import { fmtPractice, rangeTime, rangeUsd } from "../../web/src/views.js";
import { answersFor, axe, openPage, uiTest, type Page, type Suite } from "./fixtures.ts";
import { holdoutSeed, SWITCHED } from "./req-coach-seed.ts";

const test = uiTest("wit-req-holdout", { extra: holdoutSeed });

type Pair = [number | null, number | null];
type History = { at: number; nBefore: number; nSince: number; sBefore: number; sSince: number; before: number | null; since: number | null; verdict: string; confounders: string[]; disagrees: boolean };
type Card = {
  id: string; label: string; unit: string; on: boolean; state: string; verdict: string; with: number | null; without: number | null; nWith: number; nWithout: number; sWith: number; sWithout: number; neededSessions: number;
  shared: { corrected: Pair; rework: Pair; cost: Pair; minutes: Pair }; gain: { usd: [number, number]; minutes: [number, number] } | null; history: History | null;
};
type Practices = { gain: { usd: number; minutes: number }; cards: Card[]; rate: { usdPerHour: number }; tools: { net: { gainedUsd: number; netUsd: number } } };
// The saving is over the page's range (2.16): the seed's tasks are within 30 days, so the page and the tool both read 30.
const practices = (S: Suite) => answersFor(S, [["wit_practices", { range: "30d" }]])[0] as Practices;
const sel = (id: string) => `#v-practices .pr-card[data-id="${id}"]`;
const open = async (page: Page, id: string) => {
  await page.click(`${sel(id)} .pr-more`);
  await page.waitForFunction((s) => document.querySelector(s)?.classList.contains("open"), sel(id));
  return page.$eval(`${sel(id)} .pr-detail`, (d) => (d.textContent ?? "").replace(/\s+/g, " "));
};
/** A collapsed card's gist, piece by piece: the verdict pill, each figure, the Show details button. */
const gistOf = (page: Page, id: string) => page.$$eval(`${sel(id)} .pr-gist > *`, (x) => x.map((y) => (y.textContent ?? "").replace(/\s+/g, " ").trim()));
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

// @req PRAC-8 PRAC-37
test("a helping practice's card contrasts with and without on its measure and on corrected, rework, cost and duration, with each arm's sessions and tasks, the engine's verdict and a saving only once it helps", async ({ S }) => {
  const d = practices(S);
  const { page, errors } = await openPage(S, "#practices?range=30d");
  for (const id of ["research", "plan"]) {
    const c = d.cards.find((x) => x.id === id)!;
    assert.deepEqual([c.state, c.verdict, c.sWith, c.sWithout, c.nWith, c.nWithout], ["helping", "helping", 10, 9, 20, 18], `${id}: past the minimums (8 sessions, 10 tasks an arm)`);
    // Collapsed: verdict, with and without, saved so far.
    // Research is measured on subagent runs too, so its pill names the unit its verdict came from (PRAC-37).
    assert.deepEqual(await gistOf(page, id), [id === "research" ? "✓ Helping · your sessions" : "✓ Helping", `With ${fmtPractice(c.with, c.unit)} vs without ${fmtPractice(c.without, c.unit)}`, `Saved so far ${rangeUsd(c.gain!.usd)}`, "Show details ▾"]);
    const body = await open(page, id);
    assert.deepEqual(await page.$$eval(`${sel(id)} .pr-bar`, (b) => b.map((x) => [x.querySelector("span")!.textContent, x.querySelector("b")!.textContent])), [["With", fmtPractice(c.with, c.unit)], ["Without", fmtPractice(c.without, c.unit)]]);
    assert.ok(body.includes(`${plural(c.nWith, "task")} in ${plural(c.sWith, "session")} with · ${plural(c.nWithout, "task")} in ${plural(c.sWithout, "session")} without`), `${id}: the arms`);
    assert.ok(body.includes(`Judged session by session: ${plural(c.sWith, "session")} with it, ${c.sWithout} without.`));
    const shared = await page.$$eval(`${sel(id)} .pr-shared > div`, (x) => x.map((y) => [y.querySelector("span")!.textContent, y.querySelector("i")!.textContent, y.querySelector("em")!.textContent]));
    const s = c.shared;
    assert.deepEqual(shared, [
      ["Corrected after", fmtPractice(s.corrected[0], "%"), `vs ${fmtPractice(s.corrected[1], "%")}`],
      ["Rework", fmtPractice(s.rework[0], "%"), `vs ${fmtPractice(s.rework[1], "%")}`],
      ["Cost / task", fmtPractice(s.cost[0], "$"), `vs ${fmtPractice(s.cost[1], "$")}`],
      ["Duration", fmtPractice(s.minutes[0], "min"), `vs ${fmtPractice(s.minutes[1], "min")}`],
    ]);
    assert.ok(s.cost[0]! < s.cost[1]!, "with costs less a task");
    assert.deepEqual(await page.$$eval(`${sel(id)} .pr-sofar > div`, (x) => x.map((y) => [y.querySelector("span")!.textContent, y.querySelector("b")!.textContent])), [["Saved", rangeUsd(c.gain!.usd)], ["Time", rangeTime(c.gain!.minutes)]]);
    assert.ok(c.gain!.usd[0] > 0, "a saving, from the same interval as the verdict");
  }
  // Too early on the holdout: no saving claimed.
  const cov = d.cards.find((x) => x.id === "coverage")!;
  assert.deepEqual([cov.verdict, cov.gain], ["early", null]);
  const covBody = await open(page, "coverage");
  assert.ok(covBody.includes("Not enough data to claim a gain yet: no savings are claimed until the holdout has a verdict."));
  assert.ok(covBody.includes(`Needs ${cov.neededSessions} sessions without it; you have ${cov.sWithout}.`), "the holdout says what it is short of");
  // Back at the top: scrolled, a card's switch can sit under the sticky header, which axe counts as a too-small target.
  await page.evaluate(() => scrollTo(0, 0));
  assert.deepEqual(await axe(page), []);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req PRAC-16
test("the total saving counts each task once: two helping practices on the same tasks are credited the larger per-task saving, not both", async ({ S }) => {
  const d = practices(S);
  const helping = d.cards.filter((c) => c.verdict === "helping" && c.gain);
  assert.deepEqual(helping.map((c) => c.id), ["research", "plan"]);
  // Their with-arms are the same 20 tasks: each task gets the larger of the two per-task savings.
  const mid = (c: Card) => (c.gain!.usd[0] + c.gain!.usd[1]) / 2;
  const n = helping[0]!.nWith;
  assert.ok(helping.every((c) => c.nWith === n));
  const once = Math.round(n * Math.max(...helping.map((c) => mid(c) / c.nWith)) * 100) / 100;
  const both = helping.reduce((a, c) => a + mid(c), 0);
  assert.equal(d.gain.usd, once);
  assert.ok(d.gain.usd < both, "not the sum of the cards");
  const { page, errors } = await openPage(S, "#practices?range=30d");
  // The tile is the net at your rate (2.16): its gained side is the same once-each task time, priced.
  assert.equal(d.tools.net.gainedUsd, Math.round((d.gain.minutes / 60) * d.rate.usdPerHour * 100) / 100);
  assert.equal(await page.$eval('#sum-practices [data-metric="practices.gain"] .num-val', (v) => v.firstChild!.textContent), approxUsd(d.tools.net.netUsd));
  assert.ok((await page.$eval('#sum-practices [data-metric="practices.gain"]', (v) => v.textContent!)).includes(`gained ${approxUsd(d.tools.net.gainedUsd)}`));
  // Its Why? lists each helping practice's own saving.
  await page.click('#sum-practices [data-metric="practices.gain"] .num-main');
  await page.waitForSelector("#why-panel", { state: "attached" });
  const why = await page.$eval("#why-panel", (w) => w.textContent ?? "");
  for (const c of helping) assert.ok(why.includes(c.label), c.label);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req PRAC-18
test("a practice switched on has a history before/after, labelled since you switched it on and weaker evidence, with the period confounder; with the holdout too early its state is before-after", async ({ S }) => {
  const c = practices(S).cards.find((x) => x.id === "coverage")!;
  const h = c.history!;
  assert.deepEqual([c.state, c.verdict, h.verdict, h.at], ["before-after", "early", "helping", SWITCHED.coverage]);
  // Before: the 19 sessions before the switch-on; since: the 8 with-arm sessions after it (the one without-arm session is in neither).
  assert.deepEqual([h.nBefore, h.sBefore, h.nSince, h.sSince], [38, 19, 16, 8]);
  const { page, errors } = await openPage(S, "#practices?range=30d");
  assert.deepEqual(await gistOf(page, "coverage"), ["✓ Helping since you switched it on", `Before ${fmtPractice(h.before, c.unit)} vs since ${fmtPractice(h.since, c.unit)}`, "weaker evidence", "Show details ▾"]);
  const body = await open(page, "coverage");
  assert.equal(await page.$eval(`${sel("coverage")} .pr-history .eyebrow`, (e) => e.textContent), `Since you switched it on (${fmtDate(h.at)}) · weaker evidence than the holdout`);
  assert.ok(body.includes(`Helping since you switched it on Before: ${fmtPractice(h.before, c.unit)} (${plural(h.nBefore, "task")}, ${plural(h.sBefore, "session")}) · since: ${fmtPractice(h.since, c.unit)} (${plural(h.nSince, "task")}, ${plural(h.sSince, "session")}).`), body);
  assert.ok(body.includes(h.confounders[0]!), "the period confounder, always");
  assert.match(h.confounders[0]!, /^Before and after are different periods/);
  // The before/after decides the card's pill; the holdout says it is still too early beside it.
  assert.equal(await page.$eval(`${sel("coverage")} .pr-contrast > div.note`, (n) => n.textContent), "✓ Helping since you switched it on");
  assert.ok(body.includes(`Needs ${c.neededSessions} sessions without it; you have ${c.sWithout}.`));
  assert.deepEqual(errors, []);
  await page.close();
});
