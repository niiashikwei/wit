// The scenario catalogue's coverage (DEF-6): every flag family and lifecycle class whose `from` is at
// or before the release being built is named by some scenario's expect (a declared scenario under
// test/sim/scenarios/ or a labelled corpus under test/corpus/), so each has a right answer before the
// code that paints it. One that can't have a scenario yet is listed as pending, with the reason and the
// code whose arrival ends it: while that code is absent the test stays green, and once it lands the
// test fails until a scenario names it and the entry is dropped. §5's detectors and frameworks start in
// 2.14, so none is due yet.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { CLASSES } from "./sim/lifecycle.ts";
import type { Family, Scenario } from "./sim/scenario-types.ts";

const RELEASE = "2.13";
const HERE = import.meta.dirname;
const SRC = join(HERE, "..", "src");

/** Each family's first release (the Map's legend from 2.12; TDD events and temporal coupling with History). */
const FAMILIES = { solid: "2.12", coupling: "2.12", cycles: "2.12", complexity: "2.12", hotspot: "2.12", tdd: "2.13", temporal: "2.13" } satisfies Record<Family, string>;
const CATALOGUE: { item: string; from: string }[] = [
  ...Object.entries(FAMILIES).map(([f, from]) => ({ item: `family ${f}`, from })),
  ...CLASSES.map((c) => ({ item: `class ${c}`, from: "2.13" })),
];

const walk = (d: string): string[] => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)])) : []);
/** Whether any source file under `dir` matches. */
const mentions = (dir: string, re: RegExp) => walk(dir).some((f) => /\.(ts|js)$/.test(f) && re.test(readFileSync(f, "utf8")));

/** Items with no scenario yet: why, and whether the code that ends it has arrived. */
const PENDING: Record<string, { why: string; arrived: () => boolean }> = {
  "family temporal": {
    why: "temporal coupling's thresholds (co-change share, pairs counted per commit) are not defined yet; its scenario comes with its detector",
    arrived: () => mentions(SRC, /temporal/i),
  },
};

const isScenario = (v: unknown): v is Scenario => !!v && typeof v === "object" && Array.isArray((v as Scenario).steps) && typeof (v as Scenario).expect === "object";

/** What a scenario's expect names: the families of its head modules and of the findings its ranges list, and their classes. */
function named(s: Scenario): Set<string> {
  const family = new Map<string, Family>();
  for (const st of s.steps) for (const f of [...(st.introduces ?? []), ...(st.events ?? []), ...(st.regroups ?? []).flatMap((r) => r.into)]) family.set(f.id, f.family);
  const out = new Set<string>();
  for (const m of Object.values(s.expect.head?.modules ?? {})) for (const f of Object.keys(m)) out.add(`family ${f}`);
  for (const r of s.expect.ranges ?? []) {
    for (const [id, c] of Object.entries(r.classes)) (out.add(`class ${c}`), family.has(id) && out.add(`family ${family.get(id)}`));
    if (Object.keys(r.worseSince ?? {}).length) out.add("class worse-since");
  }
  return out;
}

/** Every declared scenario and corpus, with what its expect names. */
async function scenarios(): Promise<{ name: string; names: Set<string> }[]> {
  const out: { name: string; names: Set<string> }[] = [];
  for (const f of readdirSync(join(HERE, "sim", "scenarios")).filter((x) => x.endsWith(".ts"))) {
    for (const v of Object.values(await import(join(HERE, "sim", "scenarios", f)))) if (isScenario(v)) out.push({ name: v.name, names: named(v) });
  }
  for (const d of readdirSync(join(HERE, "corpus"))) {
    const exp = JSON.parse(readFileSync(join(HERE, "corpus", d, "expect.json"), "utf8")) as { family: Family };
    out.push({ name: `corpus ${d}`, names: new Set([`family ${exp.family}`]) });
  }
  return out;
}

const due = (from: string) => from.split(".").map(Number).reduce((d, n, i) => d || n - Number(RELEASE.split(".")[i]), 0) <= 0;

// @req DEF-6
test("every flag family and lifecycle class due by 2.13 is named by a declared scenario's or corpus's expect, or is pending while the code that ends it is absent", async () => {
  const all = await scenarios();
  const covered = new Set(all.flatMap((s) => [...s.names]));
  const missing = CATALOGUE.filter((c) => due(c.from) && !covered.has(c.item) && !PENDING[c.item]).map((c) => c.item);
  assert.deepEqual(missing, [], "named by no scenario");
  for (const [item, p] of Object.entries(PENDING)) {
    assert.ok(CATALOGUE.some((c) => c.item === item), `${item} is in the catalogue`);
    assert.ok(!covered.has(item), `${item} is named by a scenario now: drop it from PENDING`);
    assert.ok(!p.arrived(), `${item}'s code has arrived: give it a scenario and drop it from PENDING (it was pending because ${p.why})`);
  }
  // Which scenarios name what, so a gap is easy to place.
  assert.ok(all.some((s) => s.name === "corpus tdd-git") && all.some((s) => s.name === "corpus solid-s") && all.some((s) => s.name === "range-rule1"));
});

// @req DEF-6
test("a scenario's expect names the families of its head modules and of the findings its ranges list, each class those ranges give, and worse-since when one is named; the release check takes only items due by 2.13", () => {
  const s: Scenario = {
    name: "names",
    steps: [{ id: "c0", at: 0, msg: "x", files: {}, introduces: [{ id: "k", family: "cycles", rule: "file-cycle", subjects: [] }], events: [{ id: "e", family: "tdd", rule: "no-test", subjects: [] }] }],
    expect: { head: { modules: { src: { hotspot: 1 } } }, ranges: [{ from: "c0", to: "c0", classes: { k: "worse", e: "introduced" }, worseSince: { k: "c0" } }] },
  };
  assert.deepEqual([...named(s)].sort(), ["class introduced", "class worse", "class worse-since", "family cycles", "family hotspot", "family tdd"]);
  assert.deepEqual(["2.12", "2.13", "2.14", "3.0", "2.9"].map(due), [true, true, false, false, true]);
});
