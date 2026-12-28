// What Wit has cost, in the header (BUD-13, BUD-14): the chip's four windows in dollars with ≈ and +,
// its sentence for screen readers, and the popover that leads with the since-start answer, then one By
// part table (or, on a phone, a window at a time), all pure (data and a clock in, HTML out).
import assert from "node:assert/strict";
import { test } from "node:test";
import { overhead, type Spend } from "../src/core/budget.ts";
import { fmtClock } from "../web/src/format.js";
import { overheadBody, overheadChip, overheadPopover, overheadTitle, woDate } from "../web/src/nav.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 22, 22, 14);
const START = Date.UTC(2026, 8, 9, 12);
const tagged = (ago: number, part: Spend["part"], usd: number | null, tokens: number, est = false): Spend => ({ at: NOW - ago, part, usd, count: 1, tokens, est, project: "acme" });
const SPEND: Spend[] = [
  tagged(30 * 60_000, "inject", null, 1200, true),
  tagged(3 * DAY, "bench", 0.63, 98_000),
  tagged(10 * DAY, "judge", 0.44, 29_000, true),
  // Untagged, from before tagging: one in the 30 days, one older.
  { at: NOW - 20 * DAY, part: "solid", usd: 2.1, count: 1, tokens: 12_000, est: true },
  { at: NOW - 60 * DAY, part: "bench", usd: 4.7, count: 1, tokens: 300_000, est: false },
];
const READS: Spend[] = [{ at: NOW - 2 * HOUR, part: "reads", usd: 0.04, count: 1, tokens: 40_000, est: false, unpriced: 0 }];
const CLOSED: Spend[] = [
  { at: START - 12 * HOUR, part: "reads", usd: 10, count: 5, tokens: 10_000_000, est: false, unpriced: 0 },
  { at: START + 12 * HOUR, part: "reads", usd: 2, count: 3, tokens: 2_000_000, est: true, unpriced: 0 },
];
const PRICE = { model: "claude-sonnet-4-5", usdPerMTok: 3 };
const make = (partial = false, extra: Partial<{ closed: Spend[]; spend: Spend[] }> = {}) => ({
  ...overhead(NOW, extra.spend ?? SPEND, READS, PRICE, { project: "acme", start: START, partial, closed: extra.closed ?? CLOSED, tailFrom: Date.UTC(2026, 11, 22) }),
  name: "acme-api",
});
const O = make();
const LIVE = { state: "live", now: NOW + 12_000, okAt: NOW };
const text = (html: string) => html.replace(/<span class="sr">.*?<\/span>/g, "").replace(/<[^>]+>/g, " ").replace(/&lt;/g, "<").replace(/&amp;/g, "&").replace(/'/g, "'").replace(/\s+/g, " ").trim();

// @req BUD-13 BUD-10 BUD-11 BUD-12
test("the chip shows dollars only over four windows, ≈ on every total, + where untagged spend is kept apart, and names the start", () => {
  const chip = overheadChip(O, { state: "live", now: NOW });
  assert.match(chip, /^<span class="wo-l" aria-hidden="true">Wit cost<\/span>/);
  assert.match(chip, /<span class="wo-w wo-h" aria-hidden="true"><span class="wo-k">1h<\/span> ≈&lt;\$0\.01<\/span>/);
  assert.match(chip, /<span class="wo-w wo-d" aria-hidden="true"><span class="wo-k">1d<\/span> ≈\$0\.04<\/span>/);
  assert.match(chip, /<span class="wo-w wo-m" aria-hidden="true"><span class="wo-k">30d<\/span> ≈\$1\.11\+<\/span>/);
  assert.match(chip, /<span class="wo-w wo-s" aria-hidden="true"><span class="wo-k"><span class="wo-long">since start \(9 Sep\)<\/span><span class="wo-short">since 9 Sep<\/span><\/span> ≈\$13\.11\+<\/span>/);
  assert.doesNotMatch(chip.replace(/<span class="sr">.*<\/span>/, ""), /\dk|\dM/, "no tokens in the chip: they are in the popover");
  // The visible shorthand is hidden; the sentence starts with the visible label, says tokens, and + as "or more".
  assert.match(chip, /<span class="sr">Wit cost: about 1\.2k tokens \(under \$0\.01\) in the last hour, about 41k \(about \$0\.04\) in the last day, about 168k \(about \$1\.11 or more\) in the last 30 days, and about 12\.2M \(about \$13\.11 or more\) since acme-api's start on 9 Sep<\/span>$/);
  assert.doesNotMatch(chip, /aria-live|role="status"/);
  // Only the oldest transcript kept: "since 24 Nov", in words too.
  const partial = overheadChip(make(true), { state: "live", now: NOW });
  assert.match(partial, /<span class="wo-long">since 9 Sep<\/span>/);
  assert.match(partial, /about \$13\.11 or more\) since 9 Sep, the oldest transcript kept<\/span>$/);
  // Nothing untagged: no +, no "or more".
  const clean = overheadChip(make(false, { spend: SPEND.filter((s) => s.project) }), { state: "live", now: NOW });
  assert.doesNotMatch(clean, /\+|or more/);
  // Not live, a snapshot, loading.
  assert.match(overheadChip(O, { state: "stale", now: NOW }), /<span class="wo-st">not live<\/span><span class="sr">Wit cost: .*, not live<\/span>$/);
  assert.match(overheadChip(O, { state: "snapshot", now: NOW + 1 }), new RegExp(`<span class="wo-st">as of ${fmtClock(NOW)}</span>`));
  const loading = overheadChip(null, { state: "loading", now: NOW });
  assert.match(loading, /<span class="wo-k">1d<\/span> –<\/span>/);
  assert.match(loading, /<span class="wo-k">since start<\/span> –/);
  assert.match(loading, /<span class="sr">Wit cost: loading<\/span>/);
  // ≈ only where the server says the window is estimated: a wholly counted window is shown as counted.
  const exact = overheadChip({ ...O, day: { ...O.day, approx: false } }, { state: "live", now: NOW });
  assert.match(exact, /<span class="wo-k">1d<\/span> \$0\.04<\/span>/);
  assert.match(exact, /about 41k \(\$0\.04\) in the last day/);
  // Only unpriced spend in a window: "unpriced", never $0.
  const unpriced = { ...O, hour: { ...O.hour, usd: 0, unpriced: 2 } };
  assert.match(overheadChip(unpriced, { state: "live", now: NOW }), /<span class="wo-k">1h<\/span> unpriced<\/span>.*\(unpriced\) in the last hour/);
});

// @req BUD-13 BUD-11
test("the chip's title names the project and what ≈ and + mean, or why it is not live", () => {
  assert.equal(overheadTitle(O, LIVE), "What Wit has cost acme-api, updated 12 s ago. Open for each window by part. ≈: partly estimated. +: or more.");
  assert.equal(overheadTitle({ ...O, name: undefined }, LIVE), "What Wit has cost this project, updated 12 s ago. Open for each window by part. ≈: partly estimated. +: or more.");
  assert.equal(overheadTitle(O, { state: "snapshot", now: NOW }), `What Wit has cost, as of ${fmtClock(NOW)}, when this snapshot was taken.`);
  assert.equal(overheadTitle(null, { state: "loading", now: NOW }), "What Wit has cost: loading.");
  assert.equal(overheadTitle(null, { state: "stale", now: NOW, okAt: null }), "Not live: the connection to Wit dropped or its last read failed. Last updated never.");
});

// @req BUD-14 BUD-10 BUD-12 DEF-5
test("the popover leads with the since-start answer, then one By part table: a column per window, a row per part, the total, where each counts from and the untagged spend apart", () => {
  const html = overheadPopover(O, LIVE);
  assert.match(html, /^<div class="pop wo-pop" role="dialog" aria-modal="false" aria-labelledby="wo-t" aria-describedby="wo-lead" id="wo-pop">/);
  assert.match(html, /<h2 id="wo-t" tabindex="-1">What Wit has cost acme-api<\/h2><button type="button" class="btn wo-x" data-act="close-pop" aria-label="Close">/);
  // Nothing before the figure: the body starts with it.
  assert.match(html, /<div id="wo-body"><div id="wo-lead"><p class="wo-big">Since 9 Sep \(acme-api's first session\): ≈\$13\.11<\/p><p class="wo-sub">\$11\.11 counted from Claude Code's usage \+ ≈\$2\.00 estimated · ≈12\.2M tokens · up to ≈\$19\.91 if all \$6\.80 of older untagged spend was acme-api's<\/p><\/div>/);
  assert.deepEqual([...html.matchAll(/<th scope="col">([^<]+)<\/th>/g)].map((m) => m[1]), ["Part", "1 h", "1 day", "30 days", "Since start"]);
  const rows = [...html.matchAll(/<tr(?: class="[\w-]+")?><th scope="row">(.*?)<\/th>((?:<td>.*?<\/td>){4})<\/tr>/g)].map((m) => [text(m[1]!), ...[...m[2]!.matchAll(/<td>(.*?)<\/td>/g)].map((c) => text(c[1]!))]);
  // A tagged part is marked †, as the board draws it, and the benchmark row names the round it judged.
  assert.deepEqual(rows, [
    ["Read: what Wit's tools returned to Claude (counted + ≈)", "0", "40k ($0.04)", "40k ($0.04)", "≈12.0M (≈$12.04)"],
    ["Context hooks injected † (≈)", "≈1.2k (≈<$0.01)", "≈1.2k (≈<$0.01)", "≈1.2k (≈<$0.01)", "≈1.2k (≈<$0.01)"],
    ["Coach judge †", "0", "0", "29k ($0.44)", "29k ($0.44)"],
    ["SOLID judge †", "0", "0", "0", "0"],
    ["Benchmarks † : Wit judging the 19 Dec round", "0", "0", "98k ($0.63)", "98k ($0.63)"],
    ["Scans †", "0", "0", "0", "0"],
    ["Total for acme-api", "≈1.2k (≈<$0.01)", "≈41k (≈$0.04)", "≈168k (≈$1.11+)", "≈12.2M · the figure above"],
    ["Counts from", `${fmtClock(NOW - HOUR)} today`, `${fmtClock(NOW - DAY)} on ${woDate(NOW - DAY)}`, `${woDate(NOW - 30 * DAY, true)}; tagged parts † from ${woDate(NOW - 10 * DAY)}`, `9 Sep 2026, acme-api's first session; tagged parts † from ${woDate(NOW - 10 * DAY)}`],
    ["Machine-wide, apart", "none", "none", `$2.10, ${woDate(NOW - 30 * DAY)} – ${woDate(NOW - 10 * DAY)} to ≈$3.21 if all of it was acme-api's`, `$6.80, 9 Sep – ${woDate(NOW - 10 * DAY)} to ≈$19.91 if all of it was acme-api's`],
  ]);
  assert.match(html, /<caption>By part, tokens and dollars, and where each window starts<\/caption>/);
  assert.match(html, /<div class="wo-scroll" role="region" aria-label="By part, scrolls sideways" tabindex="0">/);
  // Why "+"? is one collapsed line, explained in text, not only in a title.
  assert.match(html, /<details class="wo-why"><summary>Why “\+”\?<\/summary><p>Before \d+ \w+ 2026, Wit didn't record which project its judges, benchmarks, scans and injected context were for\. That spend \(\$2\.10 in the last 30 days, \$6\.80 since start\) is shown apart and never added to acme-api's figures, so those windows may be higher: at most ≈\$3\.21 in the last 30 days, ≈\$19\.91 since start if all of it was acme-api's\.<\/p><\/details>/);
  assert.match(html, /Reads: a Wit result alone in its turn is counted from Claude Code's usage \(its cache write, then its cache reads until the context is compacted\); results that share a turn are split by their characters, ≈\. Since start that is \$10\.04 counted and ≈\$2\.00 split\./);
  assert.match(html, /Injected context is counted at about 4 characters a token, at Sonnet 4\.5 input price/);
  assert.match(html, new RegExp(`† Tagged by project from ${woDate(NOW - 10 * DAY, true)}\\.`), "the dagger explained in text");
  assert.match(html, /<sup>†<\/sup>/);
  // The figures the view shows are the server's: if all of it was the project's, ≈ on a total, and a row for every part it sends.
  const served = overheadPopover({ ...O, month: { ...O.month, ifAll: 9.99, approx: false } }, LIVE);
  assert.match(served, /to ≈\$9\.99 if all of it was acme-api's/);
  assert.match(served, /<td>≈168k \(\$1\.11\+\)<\/td>/, "a counted total carries no ≈ on its dollars");
  const extra = { part: "x", label: "Something new", mark: "", tagged: false, last: null, count: 1, tokens: 5, usd: 0, unpriced: 0, est: false, usdEst: false, approx: false, estUsd: 0 };
  const more = { ...O, ...Object.fromEntries((["hour", "day", "month", "start"] as const).map((k) => [k, { ...O[k], parts: [...O[k].parts, extra] }])) } as typeof O;
  assert.match(overheadPopover(more, LIVE), /<th scope="row">Something new<\/th><td>5 \(/, "a part the server adds gets its row");
  assert.match(html, /Updated 12 s ago\./);
  assert.doesNotMatch(html, /Counting since|router|at least/i, "each figure names its own start; no router comparison; nothing says at least");
  assert.match(html, /<a href="#glossary\?metric=budget\.witTokens" data-act="close-pop">What is this\?<\/a><\/div>$/);
  // Just after midnight (local time, as the page shows it) the hour starts on the day before, and says so.
  const early = new Date(2026, 11, 23, 0, 20).getTime();
  const night = overheadPopover({ ...overhead(early, SPEND.map((s) => ({ ...s, at: s.at - NOW + early })), [], PRICE, { project: "acme", start: START }), name: "acme-api" }, { ...LIVE, now: early });
  assert.match(night, new RegExp(`<td>${fmtClock(early - HOUR)} on 22 Dec</td>`));
  // The body alone, as it refreshes while open, is the same.
  assert.ok(html.includes(`<div id="wo-body">${overheadBody(O, LIVE)}</div>`));
});

// @req BUD-14 BUD-15
test("the popover says when since start is only from the oldest transcript kept, names unpriced reads, and has states for loading, not live and nothing yet", () => {
  const partial = overheadPopover(make(true), LIVE);
  assert.match(partial, /<p class="wo-big">Since 9 Sep \(the oldest transcript kept\): ≈\$13\.11<\/p>/);
  assert.match(partial, /acme-api began earlier, but Claude Code had already deleted its older transcripts, so Wit can't count them\. Wit now keeps its own daily totals, so nothing more is lost when transcripts are cleaned up\./);
  assert.match(partial, /9 Sep 2026, the oldest transcript kept/);
  const unpriced = overheadPopover(make(false, { closed: [...CLOSED, { at: START + DAY, part: "reads", usd: null, count: 2, tokens: 5000, est: false, unpriced: 2 }] }), LIVE);
  assert.match(unpriced, /· 2 with no price for their model, counted in tokens only<\/p>/);
  assert.match(unpriced, /≈12\.0M \(≈\$12\.04 \+ 2 unpriced\)/);
  // No tagged lines yet, untagged spend: "Until now".
  const untaggedOnly = { ...make(false, { spend: SPEND.filter((s) => !s.project) }), taggedFrom: null };
  assert.match(overheadPopover(untaggedOnly, LIVE), /Until now, Wit didn't record/);
  assert.doesNotMatch(overheadPopover(untaggedOnly, LIVE), /†/, "nothing tagged yet: no dagger");
  assert.match(overheadPopover(untaggedOnly, LIVE), new RegExp(`\\$2\\.10, ${woDate(NOW - 30 * DAY)} – ${woDate(NOW)}`));
  // Injected context with no model to price it at.
  const noPrice = { ...overhead(NOW, SPEND, READS, null, { project: "acme", start: START, closed: CLOSED, tailFrom: Date.UTC(2026, 11, 22) }), name: "acme-api" };
  assert.match(overheadPopover(noPrice, LIVE), /Injected context has no price .*unpriced, never \$0/);
  // Nothing yet: the answer, $0, and what fills it.
  const none = { ...overhead(NOW, [], [], null, { project: "acme", start: null }), name: "acme-api" };
  const empty = overheadPopover(none, LIVE);
  assert.match(empty, /Since \d+ \w+ \(acme-api's first session\): \$0<\/p>/, "nothing estimated: no ≈");
  assert.match(empty, /Nothing recorded yet/);
  assert.doesNotMatch(empty, /<table/);
  assert.match(overheadPopover(null, { state: "loading", now: NOW }), /<h2 id="wo-t" tabindex="-1">What Wit has cost<\/h2>.*Loading…/);
  assert.match(overheadPopover(null, { state: "stale", now: NOW, okAt: null }), /Not live: Wit couldn't be read/);
  assert.match(overheadPopover(O, { state: "snapshot", now: NOW }), new RegExp(`As of ${fmtClock(NOW)}, when this snapshot was taken`));
  assert.match(overheadPopover(O, { state: "stale", now: NOW + 120_000, okAt: NOW }), /Not live: last updated 2 min ago\./);
  // The project's name is escaped.
  assert.match(overheadPopover({ ...O, name: "<b>x</b>" }, LIVE), /What Wit has cost &lt;b&gt;x&lt;\/b&gt;/);
});

// @req BUD-14
test("on a phone the popover is a modal sheet: By part one window at a time, chosen by a radio group, with the table's rows", () => {
  const sheet = overheadPopover(O, LIVE, { sheet: true });
  assert.match(sheet, /^<div class="pop wo-pop wo-sheet" role="dialog" aria-modal="true"/);
  assert.match(sheet, /<h3 id="wo-bp">By part, one window at a time<\/h3><div role="radiogroup" aria-labelledby="wo-bp" class="wo-radios">/);
  const radios = [...sheet.matchAll(/<button type="button" role="radio" class="wo-radio" data-wo-win="(\w+)" aria-checked="(\w+)" tabindex="(-?\d)">([^<]+)<\/button>/g)].map((m) => m.slice(1));
  assert.deepEqual(radios, [["hour", "false", "-1", "1 h"], ["day", "false", "-1", "1 day"], ["month", "false", "-1", "30 days"], ["start", "true", "0", "Since start"]]);
  assert.doesNotMatch(sheet, /<table/);
  const dl = (html: string) => [...html.matchAll(/<div(?: class="wo-total")?><dt>(.*?)<\/dt><dd>(.*?)<\/dd><\/div>/g)].map((m) => [m[1], text(m[2]!)]);
  assert.deepEqual(dl(sheet).map((r) => r[1]), ["≈12.0M (≈$12.04)", "≈1.2k (≈<$0.01)", "29k ($0.44)", "0", "98k ($0.63)", "0", "≈12.2M · the figure above", `9 Sep 2026, acme-api's first session; tagged parts † from ${woDate(NOW - 10 * DAY)}`, `$6.80, 9 Sep – ${woDate(NOW - 10 * DAY)} to ≈$19.91 if all of it was acme-api's`]);
  // Another window: its column of the table.
  const month = overheadPopover(O, LIVE, { sheet: true, win: "month" });
  assert.match(month, /data-wo-win="month" aria-checked="true" tabindex="0"/);
  assert.deepEqual(dl(month).slice(0, 7).map((r) => r[1]), ["40k ($0.04)", "≈1.2k (≈<$0.01)", "29k ($0.44)", "0", "98k ($0.63)", "0", "≈168k (≈$1.11+)"]);
  assert.match(month, /Escape or Close returns you to the chip\./);
  // An unknown window falls back to since start.
  assert.match(overheadPopover(O, LIVE, { sheet: true, win: "decade" }), /data-wo-win="start" aria-checked="true"/);
});
