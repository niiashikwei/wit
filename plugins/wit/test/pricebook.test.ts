// The price book (PRICE): every vendor's list prices, approximate family fallbacks, unpriced usage
// counted apart (never $0), and a prices.json override.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { costOf, dollarsOf, isPriced, parsePrices, priceOf, priceTotal, quote, usePrices } from "../src/core/pricing.ts";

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
  // A Claude family is priced as its latest listed model, so an unlisted newer one gets today's price, not an older model's.
  for (const [model, as] of [["claude-opus-9", "claude-opus-5-6"], ["claude-sonnet-5-7", "claude-sonnet-5-6"], ["claude-haiku-6", "claude-haiku-5-5"], ["claude-fable-6", "claude-fable-5-2"]] as const)
    assert.deepEqual([quote(model)!.as, quote(model)!.approx, quote(model)!.price], [as, true, priceOf(as)], model);
  assert.equal(quote("gemini-9-flash")!.as, "gemini-3-flash");
  assert.equal(quote("o9-mini")!.as, "o4-mini");
  assert.deepEqual(priceOf("some-sonnet-thing"), priceOf("claude-sonnet-5-6"));
});

// @req PRICE-1
// @req PRICE-2
test("a later minor after a hyphen is a newer version: priced as its family and marked ≈, never as the older entry", () => {
  const priced = (model: string) => [quote(model)!.as, quote(model)!.approx];
  assert.deepEqual(priced("claude-opus-4-9"), ["claude-opus-5-6", true], "not Opus 4's $15");
  assert.deepEqual(priced("claude-opus-4-10-20270101"), ["claude-opus-5-6", true], "a two-digit minor, dated");
  assert.deepEqual(priced("claude-fable-5-3"), ["claude-fable-5-2", true]);
  assert.deepEqual(priced("claude-opus-5-7"), ["claude-opus-5-6", true]);
  assert.deepEqual(priced("claude-sonnet-4-7-20270101"), ["claude-sonnet-5-6", true]);
  assert.deepEqual(priced("claude-opus-4-9[1m]"), ["claude-opus-5-6", true], "a minor with a context mark after it");
  assert.deepEqual(priced("claude-opus-4-10:beta"), ["claude-opus-5-6", true], "or a gateway's variant");
  // A dated release of an entry is still that entry, and so is a release named in words.
  assert.deepEqual(priced("claude-opus-4-20250514"), ["claude-opus-4", false]);
  assert.deepEqual(priced("claude-sonnet-4-20250514"), ["claude-sonnet-4", false]);
  assert.deepEqual(priced("gpt-5-2025-08-07"), ["gpt-5", false]);
  assert.deepEqual(priced("claude-opus-4-8-v1:0"), ["claude-opus-4-8", false]);
  // Nor is a minor of zero: claude-opus-4-0 is the vendor's own name for Opus 4, at its $15.
  assert.deepEqual(priced("claude-opus-4-0"), ["claude-opus-4", false]);
  assert.deepEqual(priced("claude-sonnet-4-0-20250514"), ["claude-sonnet-4", false]);
  // The minors that have list prices of their own are exact.
  assert.deepEqual(priced("claude-sonnet-4-5-20250929"), ["claude-sonnet-4-5", false]);
  assert.deepEqual(priced("claude-sonnet-4-6"), ["claude-sonnet-4-6", false]);
  assert.deepEqual(priced("claude-opus-4-1-20250805"), ["claude-opus-4-1", false]);
  assert.equal(priceOf("claude-opus-4-1")!.input, 15);
  // So are the minors whose list price is not their major's: Opus 5.6 is not Opus 5's $5, and
  // Sonnet 5.6 and Fable 5.1 read the cache for less than Sonnet 5 and Fable 5.
  assert.deepEqual(priceOf("claude-opus-5-6"), priceOf("claude-opus-5-5"));
  assert.deepEqual(priceOf("claude-sonnet-5-6"), priceOf("claude-sonnet-5-5"));
  for (const m of ["claude-fable-5-1", "claude-mythos-5-1"]) assert.deepEqual([quote(m)!.as, quote(m)!.approx, quote(m)!.price.input, quote(m)!.price.cacheRead], [m, false, 10, 0.25]);
  // Only a one- or two-digit number that ends the id or a part of it is a minor.
  usePrices([["llama-3", { input: 1, output: 1, cacheRead: 0, cacheWrite: 1, cacheWrite1h: 1 }], ["claude-opus", { input: 7, output: 7, cacheRead: 0, cacheWrite: 7, cacheWrite1h: 7 }]]);
  try {
    assert.deepEqual(priced("llama-3-70b"), ["llama-3", false], "70b is a size, not a minor");
    assert.equal(quote("llama-3-1"), null, "a minor of an override is not that override");
    assert.equal(quote("llama-3-12-instruct"), null);
    assert.deepEqual(priced("llama-3-123"), ["llama-3", false], "three digits is not a minor");
    assert.deepEqual(priced("llama-3-05-06"), ["llama-3", false], "a part that starts with 0 is a date's, not a minor");
    assert.deepEqual(priced("claude-opus-4-9"), ["claude-opus", false], "an entry with no version of its own is the whole family");
  } finally {
    usePrices();
  }
});

// @req PRICE-1
test("a partner cloud's or gateway's prefix, and a date after @, are dropped: the bare id's price", () => {
  const bare = quote("claude-opus-5-5")!;
  for (const id of ["us.anthropic.claude-opus-5-5", "eu.anthropic.claude-opus-5-5", "apac.anthropic.claude-opus-5-5", "global.anthropic.claude-opus-5-5-v1:0", "us-gov.anthropic.claude-opus-5-5", "anthropic.claude-opus-5-5", "anthropic/claude-opus-5-5", "Claude-Opus-5-5@20260801"])
    assert.deepEqual(quote(id), bare, id);
  assert.deepEqual(quote("openai/gpt-5"), quote("gpt-5"));
  assert.deepEqual([quote("models/gemini-2.5-pro")!.as, quote("models/gemini-2.5-pro")!.approx], ["gemini-2.5-pro", false]);
  assert.deepEqual([quote("apac.anthropic.claude-sonnet-4-5")!.as, quote("apac.anthropic.claude-sonnet-4-5")!.approx], ["claude-sonnet-4-5", false]);
  assert.deepEqual([quote("claude-opus-4-9@20270101")!.as, quote("claude-opus-4-9@20270101")!.approx], ["claude-opus-5-6", true], "the date after @ does not hide a newer minor");
  // Only a prefix: the same words inside an id are left alone.
  assert.equal(quote("my/openai/gpt-5"), null);
  assert.equal(quote("x1.anthropic.claude-opus-5-5")!.approx, true, "a region is a word, or words joined by hyphens");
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

// @req PRICE-3
test("the dollars of many replies are empty, never $0, when none of them has a price", () => {
  const t = { tokensIn: M, tokensOut: 0, tokensCached: 0 };
  assert.deepEqual(dollarsOf([]), { usd: null, approx: false, unpriced: 0 });
  assert.deepEqual(dollarsOf([{ model: "llama", ...t }, { model: null, ...t, tokensOut: 5 }]), { usd: null, approx: false, unpriced: 2 * M + 5 });
  assert.deepEqual(dollarsOf([{ model: "llama", ...t }, { model: "gpt-5", ...t }]), { usd: 1.25, approx: false, unpriced: M }, "the priced part's dollars, the rest counted apart");
  assert.deepEqual(dollarsOf([{ model: "gpt-5.6", ...t }]), { usd: 1.75, approx: true, unpriced: 0 }, "priced as its family is priced");
  assert.deepEqual(dollarsOf([{ model: "gpt-5", tokensIn: 0, tokensOut: 0, tokensCached: 0 }]), { usd: 0, approx: false, unpriced: 0 }, "a priced reply of no tokens is $0");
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
