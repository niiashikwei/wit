// The range-truth oracle (DEF-6): for any (A, B) on main's first-parent line, each declared finding's
// lifecycle class (introduced, reintroduced, worse with worse since, carried, fixed), its blame and the
// order rankFindings must give, worked out from the step declarations alone by interval arithmetic
// over declared ids. Wit's History code is checked against it; it never reads files or detects anything.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { cutFrom, mainLine, ranges, ranked, type RangeFinding, rangeTruth } from "./sim/lifecycle.ts";
import { type Flag, scenario, type Step } from "./sim/scenario-types.ts";
import { HOUR, MIN, NOW } from "./sim/time.ts";

const T0 = NOW - 100 * HOUR;
/** Main-line steps c0, c1, …, an hour apart, each with what `more` declares for it. */
const steps = (n: number, more: Record<number, Partial<Step>> = {}): Step[] =>
  Array.from({ length: n }, (_, i) => ({ id: `c${i}`, at: T0 + i * HOUR, msg: `change ${i}`, files: { [`src/f${i}.ts`]: `${i}\n` }, ...more[i] }));
const cycle = (id: string, ...subjects: string[]): Flag => ({ id, family: "cycles", rule: "file-cycle", subjects });
const build = (n: number, more: Record<number, Partial<Step>>, extra: Step[] = []) => {
  const main = steps(n, more);
  return scenario({ name: "lc", steps: [...main, ...extra].sort((a, b) => a.at - b.at), expect: {} });
};
/** Each finding as [id, class, blame step] (and worse since, into, via when present). */
const brief = (fs: RangeFinding[]) =>
  Object.fromEntries(fs.map((f) => [f.id, [f.class, f.blame.step, ...(f.worseSince ? [`since ${f.worseSince}`] : []), ...(f.into ? [`into ${f.into}`] : []), ...(f.blame.via ? [`via ${f.blame.via}`] : []), ...(f.blame.exact ? [] : ["bounded"])]]));

// @req DEF-6
test("a cycle introduced, fixed and reintroduced inside the range reads reintroduced, blamed on the latest; outside it, each part reads as what it is on its own", () => {
  const s = build(8, { 2: { introduces: [cycle("k", "src/api/a.ts", "src/store/b.ts")] }, 4: { removes: ["k"] }, 6: { introduces: [cycle("k", "src/api/a.ts", "src/store/b.ts")] } });
  assert.deepEqual(brief(rangeTruth(s, "c0", "c7").findings), { k: ["reintroduced", "c6"] });
  assert.deepEqual(brief(rangeTruth(s, "c1", "c3").findings), { k: ["introduced", "c2"] });
  assert.deepEqual(brief(rangeTruth(s, "c3", "c5").findings), { k: ["fixed", "c4"] });
  assert.deepEqual(brief(rangeTruth(s, "c0", "c5").findings), {}, "introduced and fixed inside the range: nothing at either end");
  assert.deepEqual(brief(rangeTruth(s, "c3", "c7").findings), { k: ["reintroduced", "c6"], }, "held at A, gone, back by B");
  assert.deepEqual(brief(rangeTruth(s, "c5", "c7").findings), { k: ["introduced", "c6"] }, "its earlier lifetime closed before A");
  assert.deepEqual(brief(rangeTruth(s, "c6", "c7").findings), { k: ["carried", "c6"] });
  const k = rangeTruth(s, "c0", "c7").findings[0]!;
  assert.deepEqual([k.family, k.rule, k.severity, k.subjects, k.likely, k.event], ["cycles", "file-cycle", 1, ["src/api/a.ts", "src/store/b.ts"], false, false]);
});

// @req DEF-6
test("a cycle that grows keeps its id: carried while its severity holds, worse when it rose by B, with worse since its latest rise; one that gains a member which sorts earlier keeps its id too", () => {
  const s = build(8, {
    1: { introduces: [cycle("k", "src/b.ts", "src/c.ts")] },
    2: { updates: [{ id: "k", subjects: ["src/a.ts", "src/b.ts", "src/c.ts"] }] },
    3: { updates: [{ id: "k", severity: 2 }] },
    5: { updates: [{ id: "k", severity: 3 }] },
    6: { updates: [{ id: "k", severity: 2 }] },
  });
  assert.deepEqual(brief(rangeTruth(s, "c1", "c2").findings), { k: ["carried", "c1"] });
  assert.deepEqual(rangeTruth(s, "c1", "c2").findings[0]!.subjects, ["src/a.ts", "src/b.ts", "src/c.ts"], "its members at B");
  assert.deepEqual(brief(rangeTruth(s, "c1", "c7").findings), { k: ["worse", "c1", "since c5"] });
  assert.equal(rangeTruth(s, "c1", "c7").findings[0]!.severity, 2, "its severity at B");
  assert.deepEqual(brief(rangeTruth(s, "c5", "c7").findings), { k: ["carried", "c1"] }, "better by B is carried, never worse");
  assert.deepEqual(brief(rangeTruth(s, "c0", "c7").findings), { k: ["introduced", "c1"] });
});

// @req DEF-6
test("a merge of two cycles keeps the surviving id and fixes the other into it; a split keeps the survivor in one part and introduces the rest; a shrink keeps the id", () => {
  const s = build(6, {
    1: { introduces: [cycle("k1", "src/a.ts", "src/b.ts"), cycle("k2", "src/c.ts", "src/d.ts")] },
    2: { regroups: [{ from: ["k1", "k2"], into: [cycle("k1", "src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts")], survivor: "k1" }] },
    3: { regroups: [{ from: ["k1"], into: [cycle("k3", "src/a.ts", "src/b.ts"), cycle("k1", "src/c.ts", "src/d.ts")], survivor: "k1" }] },
    4: { updates: [{ id: "k1", subjects: ["src/c.ts"] }] },
  });
  assert.deepEqual(brief(rangeTruth(s, "c1", "c2").findings), { k1: ["carried", "c1"], k2: ["fixed", "c2", "into k1"] });
  assert.deepEqual(brief(rangeTruth(s, "c2", "c3").findings), { k1: ["carried", "c1"], k3: ["introduced", "c3"] });
  assert.deepEqual(brief(rangeTruth(s, "c1", "c5").findings), { k1: ["carried", "c1"], k2: ["fixed", "c2", "into k1"], k3: ["introduced", "c3"] });
});

// @req DEF-6
test("events occur at their commit and never close; a side branch's findings land at the merge that brings them in, blamed there via the side commit, and one that comes and goes on the branch nets nothing", () => {
  const side = (id: string, at: number, more: Partial<Step>): Step => ({ id, at, msg: id, branch: "feature/f", files: { [`src/${id}.ts`]: "x\n" }, ...more });
  const s = build(
    6,
    {
      1: { events: [{ id: "e1", family: "tdd", rule: "no-test", subjects: ["src/api/a.ts"], likely: true }] },
      4: { parents: ["c3", "f3"], msg: "Merge branch 'feature/f'" },
    },
    [
      side("f1", T0 + 2 * HOUR + MIN, { parents: ["c2"], introduces: [cycle("kc", "src/x.ts", "src/y.ts"), cycle("kg", "src/u.ts", "src/v.ts")] }),
      side("f2", T0 + 2 * HOUR + 2 * MIN, { removes: ["kc"], events: [{ id: "e2", family: "tdd", rule: "test-after", subjects: ["src/x.ts"], likely: true }] }),
      side("f3", T0 + 2 * HOUR + 3 * MIN, {}),
    ],
  );
  assert.deepEqual(mainLine(s).steps.map((st) => st.id), ["c0", "c1", "c2", "c3", "c4", "c5"]);
  const all = rangeTruth(s, "c0", "c5").findings;
  assert.deepEqual(brief(all), { e1: ["introduced", "c1"], e2: ["introduced", "c4", "via f2"], kg: ["introduced", "c4", "via f1"] });
  assert.deepEqual(all.filter((f) => f.event).map((f) => [f.id, f.likely]), [["e1", true], ["e2", true]]);
  assert.deepEqual(brief(rangeTruth(s, "c1", "c5").findings), { e2: ["introduced", "c4", "via f2"], kg: ["introduced", "c4", "via f1"] }, "an event before the range is not in it");
  assert.deepEqual(brief(rangeTruth(s, "c4", "c5").findings), { kg: ["carried", "c4", "via f1"] }, "a carried flag keeps its blame; an event never carries");
  // With history read only from c4 up, a flag that starts there or before is a lower bound.
  assert.deepEqual(brief(rangeTruth(s, "c4", "c5", { folded: "c4" }).findings), { kg: ["carried", "c4", "via f1", "bounded"] });
  assert.deepEqual(brief(rangeTruth(s, "c4", "c5", { folded: "c3" }).findings), { kg: ["carried", "c4", "via f1"] });
});

// @req DEF-6
test("A equal to B carries what holds there; A after B is no range: it says to swap them; and a range end not on main's first-parent line is refused", () => {
  const s = build(4, { 1: { introduces: [cycle("k", "src/a.ts")] } });
  assert.deepEqual(brief(rangeTruth(s, "c2", "c2").findings), { k: ["carried", "c1"] });
  assert.deepEqual(rangeTruth(s, "c3", "c1"), { from: "c3", to: "c1", swap: true, findings: [], order: [] });
  assert.throws(() => rangeTruth(s, "c0", "nowhere"), /nowhere is not a commit on main's first-parent line/);
});

// @req DEF-6
test("the order rankFindings must give: introduced, reintroduced and worse; then carried; then fixed; within each, cycles and layer breaks first, then higher severity, then exact blame before bounded, as tiers of equal rank", () => {
  const f = (id: string, cls: RangeFinding["class"], family: RangeFinding["family"], severity: number, exact = true): RangeFinding =>
    ({ id, class: cls, family, rule: "r", severity, subjects: [], likely: false, event: false, blame: { step: "c0", exact } });
  const fs = [
    f("fixed-cycle", "fixed", "cycles", 3),
    f("carried-hub", "carried", "complexity", 1),
    f("new-complex", "introduced", "complexity", 2),
    f("worse-cycle", "worse", "cycles", 1),
    f("new-break", "introduced", "coupling", 1),
    f("back-cycle", "reintroduced", "cycles", 2),
    f("new-complex-bounded", "introduced", "complexity", 2, false),
    f("new-tdd", "introduced", "tdd", 2),
    f("carried-cycle", "carried", "cycles", 1),
  ];
  assert.deepEqual(ranked(fs), [["back-cycle"], ["new-break", "worse-cycle"], ["new-complex", "new-tdd"], ["new-complex-bounded"], ["carried-cycle"], ["carried-hub"], ["fixed-cycle"]]);
  // The oracle's answer carries the same order.
  const s = build(5, { 1: { introduces: [cycle("old", "src/a.ts")] }, 3: { introduces: [cycle("new", "src/b.ts"), { id: "cx", family: "complexity", rule: "over-limit", severity: 3, subjects: ["src/c.ts"] }] } });
  const r = rangeTruth(s, "c2", "c4");
  assert.deepEqual(r.order, [["new"], ["cx"], ["old"]]);
  assert.deepEqual(r.findings.map((x) => x.id), ["new", "cx", "old"], "findings come in that order");
});

// @req DEF-6
test("the ranges to check are every pair of pinned tags (a tag off main pinned where it was cut) and each step boundary on main's first-parent line", () => {
  const s = build(4, { 1: { tag: "v1.0.0" }, 3: { tag: { name: "v1.1.0", message: "Release v1.1.0" } } }, [
    { id: "r1", at: T0 + 2 * HOUR + MIN, msg: "release branch fix", branch: "release/1.0", parents: ["c2"], files: {}, tag: "v1.0.1" },
  ]);
  assert.deepEqual(ranges(s), [["c1", "c2"], ["c1", "c3"], ["c2", "c3"], ["c0", "c1"]]);
});

// @req DEF-6
test("a commit is pinned to the main-line commit it was cut from, and one on a branch that never left main (an orphan) is refused, by name", () => {
  const s = build(4, {}, [
    { id: "f1", at: T0 + HOUR + MIN, msg: "feature", branch: "feature/f", parents: ["c1"], files: {} },
    { id: "f2", at: T0 + HOUR + 2 * MIN, msg: "more", branch: "feature/f", files: {} },
    { id: "o1", at: T0 + 2 * HOUR + MIN, msg: "orphan", branch: "pages", parents: [], files: { "index.html": "x\n" }, tag: "v9.0.0" },
  ]);
  assert.deepEqual(["c2", "f1", "f2"].map((id) => cutFrom(s, id)), ["c2", "c1", "c1"]);
  assert.throws(() => cutFrom(s, "o1"), /o1 was never cut from main/);
  assert.throws(() => ranges(s), /o1 was never cut from main/, "a tag on it names no range");
});

// @req DEF-6
test("the oracle's truth stays independent of the code it checks: lifecycle.ts names no Jaccard, Tarjan or SCC detection and reads no file contents", () => {
  const src = readFileSync(join(import.meta.dirname, "sim", "lifecycle.ts"), "utf8");
  const banned: [RegExp, string][] = [
    [/jaccard/i, "Jaccard"],
    [/tarjan/i, "Tarjan"],
    [/\bscc\s*detect|detect\w*\s*scc|strongly\s*connected|lowlink/i, "SCC detection"],
    [/node:fs|\breadFile|\breaddir|\.files\b|\btrees\(|\bheadTruth\b/, "file contents"],
  ];
  assert.deepEqual(banned.filter(([re]) => re.test(src)).map(([, what]) => what), []);
  // The check itself catches each.
  for (const [re, what] of banned) assert.ok(re.test({ Jaccard: "jaccard(a, b)", Tarjan: "tarjan()", "SCC detection": "detectSccs(g)", "file contents": "st.files" }[what]!), what);
});
