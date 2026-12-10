// The price book (PRICE): every vendor's list prices, approximate family fallbacks, unpriced usage
// counted apart (never $0), and a prices.json override.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { costOf, isPriced, parsePrices, priceOf, priceTotal, quote, usePrices } from "../src/core/pricing.ts";

const M = 1_000_000;

// @req PRICE-1
test("OpenAI and Google models have list prices; cache writes cost what input does for them", () => {
  assert.deepEqual(priceOf("gpt-5"), { input: 1.25, output: 10, cacheRead: 0.125, cacheWrite: 1.25, cacheWrite1h: 1.25 });
  assert.equal(priceOf("gemini-2.5-pro")!.output, 10);
  assert.equal(priceOf("o3")!.input, 2);
  assert.equal(costOf("gpt-5-mini", { tokensIn: M, tokensOut: M, tokensCached: 0 }), 0.25 + 2);
  assert.equal(quote("gpt-5-codex")!.as, "gpt-5", "a release of an entry is that entry");
  assert.equal(quote("gpt-5-codex")!.approx, false);
  assert.equal(quote("us.anthropic.claude-opus-5-5")!.as, "claude-opus-5-5", "a partner cloud's prefix is dropped");
});

// @req PRICE-2
test("a model with no entry of its own is priced as its family's, marked approximate", () => {
  const q = quote("gpt-5.6-sol")!;
  assert.deepEqual([q.as, q.approx], ["gpt-5.2", true], "a newer version is not the older entry");
  assert.deepEqual([quote("claude-opus-9")!.as, quote("claude-opus-9")!.approx], ["claude-opus-4-5", true]);
  assert.equal(quote("gemini-9-flash")!.as, "gemini-3-flash");
  assert.equal(quote("o9-mini")!.as, "o4-mini");
  assert.deepEqual(priceOf("some-sonnet-thing"), priceOf("claude-sonnet-4"));
});

// @req PRICE-3
test("unpriced usage is counted apart, never as $0, and approximate totals say so", () => {
  for (const m of [null, undefined, "", "<synthetic>", "llama-3-70b"]) {
    assert.equal(quote(m), null);
    assert.equal(isPriced(m), false);
  }
  const t = { tokensIn: M, tokensOut: 0, tokensCached: 0 };
  assert.deepEqual(priceTotal([{ model: "gpt-5", ...t }]), { usd: 1.25, approx: false, unpriced: 0 });
  const mixed = priceTotal([{ model: "gpt-5", ...t }, { model: "gpt-5.6", ...t }, { model: "llama", ...t, tokensOut: 5, tokensCached: 10 }]);
  assert.deepEqual(mixed, { usd: 1.25 + 1.75, approx: true, unpriced: M + 15 });
  assert.deepEqual(priceTotal([]), { usd: 0, approx: false, unpriced: 0 });
});

// @req PRICE-4
test("prices.json adds or overrides prices, its cache rates following Anthropic's multiples when left out", () => {
  assert.deepEqual(parsePrices({ "my-model": { input: 1, output: 2 }, bad: { input: -1, output: 2 }, none: null, "": { input: 1, output: 1 }, x: { input: "1", output: 1 } }), [
    ["my-model", { input: 1, output: 2, cacheRead: 0.1, cacheWrite: 1.25, cacheWrite1h: 2 }],
  ]);
  assert.deepEqual(parsePrices({ m: { input: 1, output: 2, cacheRead: 0, cacheWrite: 3, cacheWrite1h: 4 } }), [["m", { input: 1, output: 2, cacheRead: 0, cacheWrite: 3, cacheWrite1h: 4 }]]);
  for (const junk of [null, [], 3, "x"]) assert.deepEqual(parsePrices(junk), []);
  const dir = mkdtempSync(join(tmpdir(), "wit-prices-"));
  const was = process.env.WIT_HOME;
  process.env.WIT_HOME = dir;
  try {
    writeFileSync(join(dir, "prices.json"), JSON.stringify({ "llama-3": { input: 1, output: 1 }, "GPT-5": { input: 9, output: 9 } }));
    usePrices();
    assert.equal(quote("llama-3-70b")!.as, "llama-3");
    assert.equal(priceOf("gpt-5")!.input, 9, "an override wins over the list");
    assert.equal(isPriced("llama-3"), true);
    writeFileSync(join(dir, "prices.json"), "not json");
    usePrices();
    assert.equal(quote("llama-3"), null, "a broken file adds nothing");
    usePrices([["llama", { input: 1, output: 1, cacheRead: 0, cacheWrite: 1, cacheWrite1h: 1 }]]);
    assert.equal(quote("llama-3")!.as, "llama", "tests can set prices directly");
  } finally {
    if (was === undefined) delete process.env.WIT_HOME;
    else process.env.WIT_HOME = was;
    usePrices();
  }
});
