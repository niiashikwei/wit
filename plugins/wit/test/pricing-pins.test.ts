import assert from "node:assert/strict";
import { test } from "node:test";
import { cheaperAlt, costAt, costOf, parsePrices, PRICES, quote, savingRange, usePrices, type Price } from "../src/core/pricing.ts";

/** Equal to within rounding: list prices like 0.8 × 0.1 aren't exact in floating point. */
const near = (actual: number, expected: number, what: string) => assert.ok(Math.abs(actual - expected) <= 1e-12 * Math.max(1, Math.abs(expected)), `${what}: ${actual} ≠ ${expected}`);

/**
 * A deliberate copy of the price book: model, input, output, cache read, in dollars per million
 * tokens. A price change must be made both here and in src/core/pricing.ts, each from the provider's
 * published pricing page, so a slip in either one fails this test.
 */
const ANTHROPIC: [string, number, number, number][] = [
  ["claude-fable-5-2", 8, 40, 0.2],
  ["claude-mythos-5-2", 8, 40, 0.2],
  ["claude-fable-5", 10, 50, 1],
  ["claude-mythos-5", 10, 50, 1],
  ["claude-opus-5-5", 4, 20, 0.2],
  ["claude-opus-5", 5, 25, 0.5],
  ["claude-opus-4-8", 5, 25, 0.5],
  ["claude-opus-4-7", 5, 25, 0.5],
  ["claude-opus-4-6", 5, 25, 0.5],
  ["claude-opus-4-5", 5, 25, 0.5],
  ["claude-opus-4", 15, 75, 1.5],
  ["claude-3-opus", 15, 75, 1.5],
  ["claude-sonnet-5-5", 2, 10, 0.1],
  ["claude-sonnet-5", 2, 10, 0.2],
  ["claude-sonnet-4", 3, 15, 0.3],
  ["claude-3-7-sonnet", 3, 15, 0.3],
  ["claude-3-5-sonnet", 3, 15, 0.3],
  ["claude-haiku-5-5", 0.1, 0.5, 0.01],
  ["claude-haiku-4-5", 1, 5, 0.1],
  ["claude-3-5-haiku", 0.8, 4, 0.08],
  ["claude-3-haiku", 0.25, 1.25, 0.025],
];
const OPENAI_GOOGLE: [string, number, number, number][] = [
  ["gpt-5.2-pro", 21, 168, 21],
  ["gpt-5.2", 1.75, 14, 0.175],
  ["gpt-5.1-codex-mini", 0.25, 2, 0.025],
  ["gpt-5.1", 1.25, 10, 0.125],
  ["gpt-5-mini", 0.25, 2, 0.025],
  ["gpt-5-nano", 0.05, 0.4, 0.005],
  ["gpt-5-pro", 15, 120, 15],
  ["gpt-5", 1.25, 10, 0.125],
  ["gpt-4.1-mini", 0.4, 1.6, 0.1],
  ["gpt-4.1-nano", 0.1, 0.4, 0.025],
  ["gpt-4.1", 2, 8, 0.5],
  ["gpt-4o-mini", 0.15, 0.6, 0.075],
  ["gpt-4o", 2.5, 10, 1.25],
  ["o4-mini", 1.1, 4.4, 0.275],
  ["o3-pro", 20, 80, 20],
  ["o3-mini", 1.1, 4.4, 0.55],
  ["o3", 2, 8, 0.5],
  ["o1-mini", 1.1, 4.4, 0.55],
  ["o1", 15, 60, 7.5],
  ["codex-mini", 1.5, 6, 0.375],
  ["gemini-3-pro", 2, 12, 0.2],
  ["gemini-3-flash", 0.5, 3, 0.05],
  ["gemini-2.5-pro", 1.25, 10, 0.125],
  ["gemini-2.5-flash-lite", 0.1, 0.4, 0.01],
  ["gemini-2.5-flash", 0.3, 2.5, 0.03],
  ["gemini-2.0-flash", 0.1, 0.4, 0.025],
];

// @req PRICE-1
test("the price book lists every model at its published price, in order", () => {
  assert.deepEqual(PRICES.map(([m]) => m), [...ANTHROPIC, ...OPENAI_GOOGLE].map(([m]) => m));
  const book = new Map<string, Price>(PRICES);
  for (const [model, input, output, cacheRead] of [...ANTHROPIC, ...OPENAI_GOOGLE]) {
    const price = book.get(model)!;
    near(price.input, input, `${model} input`);
    near(price.output, output, `${model} output`);
    near(price.cacheRead, cacheRead, `${model} cache read`);
  }
});

// @req PRICE-1
// @req COST-11
test("Anthropic cache writes cost 1.25× input (5 minutes) and 2× (1 hour); OpenAI and Google writes cost the input rate", () => {
  const book = new Map<string, Price>(PRICES);
  for (const [model] of ANTHROPIC) {
    const price = book.get(model)!;
    near(price.cacheWrite, price.input * 1.25, `${model} 5-minute write`);
    near(price.cacheWrite1h, price.input * 2, `${model} 1-hour write`);
  }
  for (const [model] of OPENAI_GOOGLE) {
    const price = book.get(model)!;
    assert.equal(price.cacheWrite, price.input, `${model} write`);
    assert.equal(price.cacheWrite1h, price.input, `${model} 1-hour write`);
  }
});

// @req PRICE-4
test("prices.json must be an object of models: nothing, null or a list adds no prices", () => {
  assert.deepEqual(parsePrices(null), []);
  assert.deepEqual(parsePrices(undefined), []);
  assert.deepEqual(parsePrices([{ input: 1, output: 2 }]), []);
});

// @req PRICE-4
test("an override names the most specific model first, whatever order they were given in", () => {
  const price = (input: number) => ({ input, output: 1, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 });
  usePrices([["Claude-Opus", price(1)], ["claude-opus-5", price(2)], ["claude-opus-5-5", price(3)]]);
  try {
    assert.equal(quote("claude-opus-5-5")!.price.input, 3);
    assert.equal(quote("claude-opus-5-20261101")!.price.input, 2);
    assert.equal(quote("claude-opus-4-5")!.price.input, 1, "keys are matched in lower case");
  } finally {
    usePrices();
  }
});

// @req PRICE-3
test("a synthetic reply has no price even when prices.json names one", () => {
  usePrices([["<synthetic>", { input: 1, output: 1, cacheRead: 1, cacheWrite: 1, cacheWrite1h: 1 }]]);
  try {
    assert.equal(quote("<synthetic>"), null);
  } finally {
    usePrices();
  }
});

// @req ACT-2
test("with no model to match, a tier is costed on its family's default model", () => {
  const t = { tokensIn: 1_000_000, tokensOut: 1_000_000, tokensCached: 0 };
  assert.equal(costAt(t, 1), costOf("claude-haiku-4-5", t));
  assert.equal(costAt(t, 2), costOf("claude-sonnet-4", t));
  assert.equal(costAt(t, 3), costOf("claude-opus-5", t));
  assert.equal(costAt(t, 4), costOf("claude-fable-5", t));
  assert.equal(costAt(t, 2), 18);
  assert.equal(costAt(t, 4), 60);
});

// @req ACT-2
test("the next tier down from Sonnet is Haiku, and Haiku has none", () => {
  assert.equal(cheaperAlt("claude-fable-5"), 3);
  assert.equal(cheaperAlt("claude-opus-4-5"), 2);
  assert.equal(cheaperAlt("claude-sonnet-4"), 1);
  assert.equal(cheaperAlt("claude-haiku-4-5"), null);
  assert.equal(cheaperAlt("gpt-5"), null);
});

// @req ACT-2
test("a saving is what the work cost less what it would cost on the cheaper tier; no context, nothing to rebuild", () => {
  const t = { tokensIn: 1_000_000, tokensOut: 1_000_000, tokensCached: 0 };
  // Opus 4.5 at $5 + $25 against Haiku 4.5 at $1 + $5.
  assert.deepEqual(savingRange(t, 1, "claude-opus-4-5"), { low: 24, high: 24 });
});
