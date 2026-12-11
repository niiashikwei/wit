// Wit's own tokens in the header (BUD-10, BUD-11): the compact numbers, the live state, the chip,
// its title and the popover, all pure (data and a clock in, text or HTML out).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { overhead } from "../src/core/budget.ts";
import { fmtClock, fmtTok } from "../web/src/format.js";
import { overheadChip, overheadLive, overheadPopover, overheadTitle, STALE_MS, woMoney } from "../web/src/nav.js";

const NOW = Date.UTC(2026, 11, 10, 12);
const lines = readFileSync(join(import.meta.dirname, "fixtures", "overhead-spend.jsonl"), "utf8").split("\n").flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
/** The pinned fixture's answer: 1.7k, 157k and 1.2M tokens, estimated. */
const O = overhead(NOW, lines);
const EMPTY = overhead(NOW, []);
/** The same data with the injections priced as an estimate at Sonnet 4.5's input price. */
const OP = overhead(NOW, lines, [], { model: "claude-sonnet-4-5", usdPerMTok: 3 });

// @req BUD-10
test("token counts are compact, with ≈ only when estimated, and never round up into the wrong unit", () => {
  assert.deepEqual(
    [fmtTok(0, false), fmtTok(512, false), fmtTok(1234, true), fmtTok(12_345, true), fmtTok(157_212, true), fmtTok(1_157_212, true), fmtTok(999_999, false), fmtTok(999_400, false), fmtTok(2.5e9, true)],
    ["0", "512", "≈1.2k", "≈12k", "≈157k", "≈1.2M", "1.0M", "999k", "≈2.5B"],
  );
  assert.equal(fmtTok(null, true), "–");
  assert.equal(fmtTok(Number.NaN, false), "–");
});

// @req BUD-11
test("the figure is live only while the stream is up and the last read is fresh and good; a snapshot is a snapshot", () => {
  const ok = { snapshot: false, stream: true, has: true, okAt: NOW - 1000, failedAt: null, now: NOW };
  assert.equal(overheadLive(ok), "live");
  assert.equal(overheadLive({ ...ok, stream: null }), "live", "no stream to watch (inside Claude): fresh reads are live");
  assert.equal(overheadLive({ ...ok, has: false }), "loading");
  assert.equal(overheadLive({ ...ok, has: false, failedAt: NOW }), "stale", "never read, and failing: not live");
  assert.equal(overheadLive({ ...ok, stream: false }), "stale", "the stream dropped");
  assert.equal(overheadLive({ ...ok, failedAt: NOW }), "stale", "the last read failed");
  assert.equal(overheadLive({ ...ok, failedAt: NOW - 5000 }), "live", "a failure before the last good read is over");
  assert.equal(overheadLive({ ...ok, okAt: NOW - STALE_MS - 1 }), "stale", "too old to call live");
  assert.equal(overheadLive({ ...ok, okAt: NOW - STALE_MS }), "live");
  assert.equal(overheadLive({ ...ok, snapshot: true, stream: false }), "snapshot");
  assert.equal(overheadLive({ ...ok, snapshot: true, has: false }), "stale", "an older snapshot without the figure doesn't pretend");
  assert.equal(STALE_MS, 30_000);
});

// @req BUD-10 BUD-11
test("the chip reads Wit used 1h · 1d · 30d, says it in words for screen readers, and says when it is not live", () => {
  const live = overheadChip(O, { state: "live", now: NOW });
  assert.match(live, /<span class="wo-l" aria-hidden="true">Wit used<\/span>/);
  assert.match(live, /class="wo-w wo-h" aria-hidden="true"><span class="wo-k">1h<\/span> ≈1.7k \(unpriced\)<\/span>/);
  assert.match(live, /class="wo-w wo-d" aria-hidden="true"><span class="wo-k">1d<\/span> ≈157k \(\$0\.90\+\)<\/span>/);
  assert.match(live, /class="wo-w wo-m" aria-hidden="true"><span class="wo-k">30d<\/span> ≈1.2M \(\$3\.90\+\)<\/span>/);
  assert.match(live, /<span class="sr">Wit's own tokens: about 1.7k \(unpriced\) in the last hour, about 157k \(\$0\.90 plus unpriced spend\) in the last day, about 1.2M \(\$3\.90 plus unpriced spend\) in the last 30 days<\/span>/);
  assert.doesNotMatch(live, /not live|aria-live|role="status"/, "the ticking number is no live region");
  const stale = overheadChip(O, { state: "stale", now: NOW });
  assert.match(stale, /<span class="wo-st">not live<\/span>/);
  assert.match(stale, /<span class="sr">.*, not live<\/span>/);
  const snap = overheadChip(O, { state: "snapshot", now: NOW + 1 });
  assert.match(snap, new RegExp(`<span class="wo-st">as of ${fmtClock(NOW)}</span>`), "a snapshot shows its own time, not the viewer's");
  const loading = overheadChip(null, { state: "loading", now: NOW });
  assert.match(loading, /<span class="wo-k">1d<\/span> –/);
  assert.match(loading, /Wit's own tokens: loading/);
  const exact = overheadChip(EMPTY, { state: "live", now: NOW });
  assert.match(exact, /<span class="wo-k">1h<\/span> 0 \(\$0\)</);
  assert.match(exact, /Wit's own tokens: 0 \(\$0\) in the last hour/, "nothing estimated: no ≈, no 'about'");
});

// @req BUD-11
test("the chip's title says when it was last updated, or why it is not live", () => {
  assert.equal(overheadTitle(O, { state: "live", now: NOW + 3000, okAt: NOW }), "Wit's own tokens, updated 3 s ago. Open for the breakdown.");
  assert.equal(overheadTitle(O, { state: "stale", now: NOW + 120_000, okAt: NOW }), "Not live: the connection to Wit dropped or its last read failed. Last updated 2 min ago.");
  assert.equal(overheadTitle(null, { state: "stale", now: NOW, okAt: null }), "Not live: the connection to Wit dropped or its last read failed. Last updated never.");
  assert.equal(overheadTitle(O, { state: "snapshot", now: NOW + 9e9 }), `Wit's own tokens as of ${fmtClock(NOW)}, when this snapshot was taken.`);
  assert.equal(overheadTitle(null, { state: "loading", now: NOW }), "Wit's own tokens: loading.");
});

// @req BUD-10 BUD-12 DEF-5
test("the popover breaks the three windows down by part with dollars beside the tokens, says what is estimated, and links the glossary", () => {
  const html = overheadPopover(O, { state: "live", now: NOW + 3000, okAt: NOW });
  assert.match(html, /^<div class="pop wo-pop" role="dialog" aria-modal="false" aria-labelledby="wo-t" id="wo-pop">/);
  assert.match(html, /<h3 id="wo-t">Wit's own tokens<\/h3>/);
  assert.match(html, /<div id="wo-body">/, "the part that refreshes while open");
  assert.match(html, /<th scope="col">1 h<\/th><th scope="col">1 day<\/th><th scope="col">30 days<\/th>/);
  // Only the parts with something in the 30 days, in the registry's order.
  const rows = [...html.matchAll(/<tr><th scope="row">([^<]+)<\/th><td>([^<]+)<\/td><td>([^<]+)<\/td><td>([^<]+)<\/td><\/tr>/g)].map((m) => m.slice(1));
  assert.deepEqual(rows, [
    ["Judged (Coach)", "0 ($0)", "≈1.5k (&lt;$0.01)", "≈1.5k (&lt;$0.01)"],
    ["Judged (SOLID)", "0 ($0)", "0 ($0)", "≈1.0M ($3.00)"],
    ["Benchmarks", "0 ($0)", "150k ($0.90)", "150k ($0.90)"],
    ["Injected (hooks)", "≈1.7k (unpriced)", "≈5.7k (unpriced)", "≈5.7k (unpriced)"],
    ["Total", "≈1.7k (unpriced)", "≈157k ($0.90 + 4 unpriced)", "≈1.2M ($3.90 + 4 unpriced)"],
  ]);
  assert.doesNotMatch(html, /Dollars/, "no separate dollars row: each cell has its own");
  assert.match(html, /≈ marks an estimate/);
  assert.match(html, /Updated 3 s ago/);
  assert.match(html, /Counting since/);
  assert.match(html, /<a href="#glossary\?metric=budget\.witTokens" data-act="close-pop">What is this\?<\/a>/);
  const none = overheadPopover(EMPTY, { state: "stale", now: NOW, okAt: null });
  assert.match(none, /Nothing recorded yet/);
  assert.doesNotMatch(none, /≈ marks/, "nothing estimated, nothing to explain");
  assert.match(none, /Not live/);
  assert.match(overheadPopover(O, { state: "snapshot", now: NOW }), new RegExp(`As of ${fmtClock(NOW)}, when this snapshot was taken`));
  // Only measured, priced spend: no ≈, no note, no unpriced count.
  const measured = overheadPopover(overhead(NOW, [{ at: NOW - 1000, part: "bench", usd: 0.5, count: 1, tokens: 42_000, est: false }]), { state: "live", now: NOW, okAt: NOW });
  assert.match(measured, /<tr><th scope="row">Benchmarks<\/th><td>42k \(\$0\.50\)<\/td><td>42k \(\$0\.50\)<\/td><td>42k \(\$0\.50\)<\/td><\/tr>/);
  assert.match(measured, /<tr><th scope="row">Total<\/th><td>42k \(\$0\.50\)<\/td>/);
  assert.doesNotMatch(measured, /≈|unpriced/);
  assert.match(overheadPopover(null, { state: "loading", now: NOW }), /Loading/);
  assert.match(overheadPopover(null, { state: "stale", now: NOW, okAt: null }), /Not live: Wit couldn't be read/);
  // Labels come from the server: escaped.
  const evil = { ...O, month: { ...O.month, parts: O.month.parts.map((p, i) => (i === 0 ? { ...p, label: '<img src=x onerror="alert(1)">' } : p)) } };
  const out = overheadPopover(evil, { state: "live", now: NOW, okAt: NOW });
  assert.doesNotMatch(out, /<img/);
  assert.match(out, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
});

// @req BUD-12
test("dollars read as exact, estimated (≈) or unpriced, never $0 for what has no price", () => {
  const w = (usd: number, unpriced = 0, usdEst = false) => ({ usd, unpriced, usdEst });
  assert.equal(woMoney(w(0.9)), "$0.90");
  assert.equal(woMoney(w(0)), "$0", "nothing spent is $0; it is not unpriced");
  assert.equal(woMoney(w(0, 2)), "unpriced", "only unpriced spend: never $0");
  assert.equal(woMoney(w(0, 2), true), "unpriced");
  assert.equal(woMoney(w(0.9, 4)), "$0.90+", "compact: priced spend and some unpriced");
  assert.equal(woMoney(w(0.9, 4), true), "$0.90 + 4 unpriced");
  assert.equal(woMoney(w(0.41, 0, true)), "≈$0.41");
  assert.equal(woMoney(w(0.001, 0, true)), "≈<$0.01");
  assert.equal(woMoney(w(2, 1, true), true), "≈$2.00 + 1 unpriced");
  assert.equal(woMoney(undefined), "–");
});

// @req BUD-12
test("with the injections priced as an estimate every window shows ≈ dollars beside its tokens, in the chip, its words and the popover", () => {
  const chip = overheadChip(OP, { state: "live", now: NOW });
  assert.match(chip, /<span class="wo-k">1h<\/span> ≈1\.7k \(≈&lt;\$0\.01\)<\/span>/);
  assert.match(chip, /<span class="wo-k">1d<\/span> ≈157k \(≈\$0\.92\)<\/span>/);
  assert.match(chip, /<span class="wo-k">30d<\/span> ≈1\.2M \(≈\$3\.92\)<\/span>/);
  assert.match(chip, /about 1\.7k \(estimated under \$0\.01\) in the last hour, about 157k \(estimated \$0\.92\) in the last day, about 1\.2M \(estimated \$3\.92\) in the last 30 days/);
  assert.doesNotMatch(chip, /unpriced/);
  const html = overheadPopover(OP, { state: "live", now: NOW, okAt: NOW });
  assert.match(html, /<tr><th scope="row">Injected \(hooks\)<\/th><td>≈1\.7k \(≈&lt;\$0\.01\)<\/td><td>≈5\.7k \(≈\$0\.02\)<\/td><td>≈5\.7k \(≈\$0\.02\)<\/td><\/tr>/);
  assert.match(html, /<tr><th scope="row">Total<\/th><td>≈1\.7k \(≈&lt;\$0\.01\)<\/td><td>≈157k \(≈\$0\.92\)<\/td><td>≈1\.2M \(≈\$3\.92\)<\/td><\/tr>/);
  assert.match(html, /Dollars for injected context are estimated at Sonnet 4\.5 input price/);
  assert.doesNotMatch(html, /<th scope="row">Dollars<\/th>/, "the separate Dollars row is gone: every cell carries its own dollars");
  assert.doesNotMatch(html, /unpriced/);
  // No injections in the 30 days: nothing to say about their price.
  const quiet = overheadPopover(overhead(NOW, [{ at: NOW - 1000, part: "judge", usd: 0.5, count: 1, tokens: 42_000, est: true }], [], { model: "claude-sonnet-4-5", usdPerMTok: 3 }), { state: "live", now: NOW, okAt: NOW });
  assert.doesNotMatch(quiet, /estimated at/);
  assert.match(quiet, /≈42k \(\$0\.50\)/);
  // Without a price the note says so.
  assert.match(overheadPopover(O, { state: "live", now: NOW, okAt: NOW }), /Injected context has no price .*unpriced, never \$0/);
});
