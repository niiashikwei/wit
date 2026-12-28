// Wit's own tokens in the header (BUD-10, BUD-11): the compact numbers, the live state and the dollars,
// all pure; the chip, its title and the popover are budget-chip.test.ts's (BUD-13, BUD-14).
import assert from "node:assert/strict";
import { test } from "node:test";
import { fmtTok } from "../web/src/format.js";
import { overheadLive, STALE_MS, woMoney } from "../web/src/nav.js";

const NOW = Date.UTC(2026, 11, 10, 12);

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

