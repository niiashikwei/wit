// The Practices view's headline and key numbers (PRAC-10, UI-9).
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFINITIONS } from "../src/core/definitions.ts";
import { headline, KEY_NUMBERS, keyNumbers, renderSummary, whyPanel } from "../web/src/nav.js";

const defs = DEFINITIONS as any[];
const card = (id: string, over: object = {}) => ({ id, label: id.toUpperCase(), on: true, unit: "%", with: 80, without: 30, nWith: 12, nWithout: 11, gain: null, ...over });
const practices = {
  on: 3, total: 10, adherence: 81, gain: { usd: 12.5, minutes: 30 }, tooEarly: 1,
  cards: [card("tdd", { gain: { usd: [10, 15], minutes: [10, 20], avoided: null } }), card("plan"), card("research", { unit: "n", with: 7 }), card("solid", { on: false })],
};
const router = { would: { a: { all: 1, week: 0.5 }, b: { all: 60, week: 12 } } };
const all = { wit_practices: practices, wit_router: router };

// @req PRAC-10
test("the Practices view has four registry key numbers: practices on, adherence, gain so far and what the router would save", () => {
  const nums = keyNumbers("practices", all, defs);
  assert.deepEqual(nums.map((n: any) => n.id), ["practices.on", "practices.adherence", "practices.gain", "router.wouldSave"]);
  assert.deepEqual(nums.map((n: any) => n.display), ["3 of 10", "81%", "$12.50", "$12.00"]);
  assert.ok(nums.every((n: any) => n.def), "every one is a registry metric");
});

// @req PRAC-10
test("each key number explains itself with the cards behind it, or says what is missing", () => {
  const k = (id: string) => KEY_NUMBERS.practices.find((x: any) => x.id === id)!;
  assert.match(k("practices.on").driver(all), /TDD.*PLAN.*RESEARCH/s);
  assert.doesNotMatch(k("practices.on").driver(all), /SOLID/, "an off practice isn't listed");
  assert.match(k("practices.adherence").driver(all), /TDD[\s\S]*12 tasks with it/);
  assert.doesNotMatch(k("practices.adherence").driver(all), /RESEARCH/, "only the percentage practices");
  assert.match(k("practices.gain").driver(all), /TDD[\s\S]*saved so far/);
  assert.match(k("router.wouldSave").driver(all), /last 7 days/);
  const none = { wit_practices: { ...practices, on: 0, adherence: null, cards: [] } };
  assert.equal(k("practices.on").driver(none), k("practices.on").driver({}));
  assert.equal(k("practices.adherence").get(none), null);
  assert.equal(k("practices.adherence").get({}), null);
  assert.equal(k("practices.on").show({}), "–");
  assert.equal(k("practices.on").get({}), undefined);
  assert.equal(k("practices.gain").get({}), undefined);
  assert.equal(k("practices.adherence").driver({}), k("practices.adherence").driver(none));
  assert.equal(k("practices.gain").driver({}), k("practices.gain").driver(none));
  assert.equal(k("router.wouldSave").driver({}), "");
  assert.equal(k("router.wouldSave").get({}), undefined);
  assert.match(whyPanel("practices", "practices.gain", none, defs, {}), /No practice has a proven difference yet/);
});

// @req PRAC-10
test("the Practices summary has a headline and no Show details button, because the cards are always showing", () => {
  assert.equal(headline("practices", keyNumbers("practices", all, defs), all), "3 of 10 practices on; 1 still too early to judge.");
  const settled = { wit_practices: { ...practices, tooEarly: 0 } };
  assert.equal(headline("practices", keyNumbers("practices", settled, defs), settled), "3 of 10 practices on.");
  assert.match(headline("practices", [], {}), /^No numbers here yet/);
  const html = renderSummary("practices", all, defs, {});
  assert.match(html, /class="headline"/);
  assert.doesNotMatch(html, /data-act="details"/);
  assert.match(renderSummary("cost", { wit_tasks: undefined }, defs, {}), /./);
  assert.match(renderSummary("flow", { wit_dora: { frequency: { perDay: 0, perWeek: 0 }, leadTime: {}, failureRate: {}, weeks: [], deploys: 0, leadHistogram: null }, wit_ci: {} }, defs, {}), /data-act="details"/);
});
