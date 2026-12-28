// The Practices view's headline and key numbers (PRAC-10, UI-9).
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFINITIONS } from "../src/core/definitions.ts";
import { headline, KEY_NUMBERS, keyNumbers, renderSummary, whyPanel } from "../web/src/nav.js";

const defs = DEFINITIONS as any[];
const card = (id: string, over: object = {}) => ({ id, label: id.toUpperCase(), on: true, unit: "%", with: 80, without: 30, nWith: 12, nWithout: 11, gain: null, ...over });
const cost = (over: object = {}) => ({ waitMs: 0, waitUsd: 0, timeUsd: 0, tokensUsd: 0, netUsd: null, minutes: null, why: "no-hooks", ...over });
// 2.16: the gain tile is net of the practices' tools' waiting, at your rate.
const tools = {
  net: { gainedUsd: 146.67, spentUsd: 260, netUsd: -113.33, spentOn: [{ name: "coverage-gate", waitMs: 9_360_000, usd: 260 }] },
  cost: { tdd: cost({ timeUsd: 25, tokensUsd: 12.5, netUsd: 25, minutes: [10, 20] }), plan: cost({ waitMs: 9_360_000, waitUsd: 260, why: null }), research: cost(), solid: cost() },
  own: {}, shared: [], needs: [], tools: [], counts: { kind: {}, status: {} },
};
const practices = {
  on: 3, total: 10, adherence: 81, gain: { usd: 12.5, minutes: 30 }, tooEarly: 1, range: "30d", rate: { usdPerHour: 100, isDefault: true }, tools,
  cards: [card("tdd", { gain: { usd: [10, 15], minutes: [10, 20], avoided: null } }), card("plan"), card("research", { unit: "n", with: 7 }), card("solid", { on: false })],
};
const router = { would: { a: { all: 1, week: 0.5 }, b: { all: 60, week: 12 } } };
const all = { wit_practices: practices, wit_router: router };

// @req PRAC-10
test("By practice has four registry key numbers: practices on, adherence, the gain net of its tools' waiting, and what the router would save", () => {
  const nums = keyNumbers("practices", all, defs);
  assert.deepEqual(nums.map((n: any) => n.id), ["practices.on", "practices.adherence", "practices.gain", "router.wouldSave"]);
  assert.deepEqual(nums.map((n: any) => n.display), ["3 of 10", "81%", "≈−$113", "$12.00"]);
  assert.equal(nums[2].name, "Gain in 30 days, net");
  // The gain is over the page's range (2.16 §1), and its name says which.
  const named = (range: string) => keyNumbers("practices", { ...all, wit_practices: { ...practices, range } }, defs)[2].name;
  assert.deepEqual(["7d", "90d", "today", "1h", "all"].map(named), ["Gain in 7 days, net", "Gain in 90 days, net", "Gain today, net", "Gain in the last hour, net", "Gain over everything recorded, net"]);
  assert.equal(keyNumbers("practices", {}, defs)[2].name, "Gain in 30 days, net", "before the answer: the tool's own 30 days");
  assert.equal(nums[2].sub, "gained ≈$147 (task time × $100/h), spent ≈$260 waiting on coverage-gate");
  assert.equal(keyNumbers("practices", { ...all, wit_router: { ...router, real: { saved: 64.3 } } }, defs)[2].sub, "gained ≈$147 (task time × $100/h), spent ≈$260 waiting on coverage-gate; router's $64.30 of tokens apart");
  assert.deepEqual(keyNumbers("practices", { wit_practices: { ...practices, tools: { ...tools, net: { ...tools.net, spentOn: [] } } } }, defs)[2].sub, "gained ≈$147 (task time × $100/h), no waiting on their tools");
  assert.ok(nums.every((n: any) => n.def), "every one is a registry metric");
});

// @req PRAC-10
test("each key number explains itself with the cards behind it, or says what is missing", () => {
  const k = (id: string) => KEY_NUMBERS.practices.cards.find((x: any) => x.id === id)!;
  assert.match(k("practices.on").driver(all), /TDD.*PLAN.*RESEARCH/s);
  assert.doesNotMatch(k("practices.on").driver(all), /SOLID/, "an off practice isn't listed");
  assert.match(k("practices.adherence").driver(all), /TDD[\s\S]*12 tasks with it/);
  assert.doesNotMatch(k("practices.adherence").driver(all), /RESEARCH/, "only the percentage practices");
  assert.match(k("practices.gain").driver(all), /TDD: saved ≈\$25\.00, its tools waited ≈\$0[\s\S]*PLAN: saved ≈\$0, its tools waited ≈\$260/);
  assert.equal(k("practices.gain").driver({ wit_practices: { ...practices, cards: [card("solid")] } }), "", "nothing saved or waited: the tile's empty text");
  // A helping practice whose saving is only in tokens is listed too, its tokens named apart, never added.
  const tokensOnly = { wit_practices: { ...practices, tools: { ...practices.tools, cost: { ...practices.tools.cost, research: { ...practices.tools.cost.research, tokensUsd: 2.16 } } } } };
  assert.match(k("practices.gain").driver(tokensOnly), /RESEARCH: saved ≈\$0, its tools waited ≈\$0 \(\$2\.16 of tokens, apart\)/);
  assert.match(k("practices.gain").driver(all), /TDD: saved ≈\$25\.00, its tools waited ≈\$0 \(\$12\.50 of tokens, apart\)/);
  assert.match(k("router.wouldSave").driver(all), /last 7 days/);
  const none = { wit_practices: { ...practices, on: 0, adherence: null, cards: [] } };
  assert.equal(k("practices.on").driver(none), k("practices.on").driver({}));
  assert.equal(k("practices.adherence").get(none), null);
  assert.equal(k("practices.adherence").get({}), null);
  assert.equal(k("practices.on").show({}), "–");
  assert.equal(k("practices.on").get({}), undefined);
  assert.equal(k("practices.gain").get({}), null);
  assert.equal(k("practices.adherence").driver({}), k("practices.adherence").driver(none));
  assert.equal(k("practices.gain").driver({}), "", "nothing read yet, nothing to explain");
  assert.equal(k("router.wouldSave").driver({}), "");
  assert.equal(k("router.wouldSave").get({}), undefined);
  assert.match(whyPanel("practices", "practices.gain", none, defs, {}), /No practice has a proven difference yet/);
});

// @req PRAC-10
test("the Practices summary has a headline and no Show details button, because the cards are always showing", () => {
  // By practice says what the practices are worth, net, and what outweighs it (2.16); before the tools are read, how many are on.
  assert.equal(headline("practices", keyNumbers("practices", all, defs), all), "3 practices on, net ≈−$113 of your time in 30 days: coverage-gate's 2.6 h of waiting outweighs what they save.");
  const early = { wit_practices: { ...practices, tools: undefined } };
  assert.equal(headline("practices", keyNumbers("practices", early, defs), early), "3 of 10 practices on; 1 still too early to judge.");
  const settled = { wit_practices: { ...practices, tools: undefined, tooEarly: 0 } };
  assert.equal(headline("practices", keyNumbers("practices", settled, defs), settled), "3 of 10 practices on.");
  assert.match(headline("practices", [], {}), /^No numbers here yet/);
  const html = renderSummary("practices", all, defs, {});
  assert.match(html, /class="headline"/);
  assert.doesNotMatch(html, /data-act="details"/);
  assert.match(renderSummary("cost", { wit_tasks: undefined }, defs, {}), /./);
  assert.match(renderSummary("code", { wit_dora: { frequency: { perDay: 0, perWeek: 0 }, leadTime: {}, failureRate: {}, weeks: [], deploys: 0, leadHistogram: null }, wit_ci: {} }, defs, { pic: "delivery" }), /data-act="details"/);
});
