// History's default range, release names and range labels (ARCH-25): pure functions over the release
// tags pinned to main's first-parent line and that line's B₀, checked against the range-truth oracle
// (test/sim/lifecycle.ts), which restates the same rules from a scenario's declarations alone.
import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultRange, rangeLabel, releaseRange, type ReleaseTag } from "../src/analyze/history/range.ts";
import { REF_FORMS, REF_PATTERN, type RefContext, refInput, resolveRange } from "../src/analyze/history/refs.ts";
import { cutFrom, defaultRange as oracleRange, mainLine, releaseRange as oracleRelease } from "./sim/lifecycle.ts";
import { type Scenario, scenario, type Step, taggedSteps } from "./sim/scenario-types.ts";
import { rangeRule1 } from "./sim/scenarios/range-rule1.ts";
import { rangeRule2 } from "./sim/scenarios/range-rule2.ts";
import { rangeRule3 } from "./sim/scenarios/range-rule3.ts";
import { releases } from "./sim/scenarios/releases.ts";
import { HOUR, NOW } from "./sim/time.ts";
import { releaseTags } from "./sim/truth.ts";

const T0 = NOW - 500 * HOUR;
/** n main-line commits c0, c1, … an hour apart, with tags at the positions named (the oracle's own cases). */
const line = (n: number, tags: Record<number, string>, more: Partial<Scenario> = {}, extra: Step[] = []) =>
  scenario({
    name: "line",
    steps: [...Array.from({ length: n }, (_, i): Step => ({ id: `c${i}`, at: T0 + i * HOUR, msg: `change ${i}`, files: { "src/f.ts": `${i}\n` }, ...(tags[i] ? { tag: tags[i] } : {}) })), ...extra],
    expect: {},
    ...more,
  });

/** What src is handed for a scenario: its release tags, each pinned to main's line, and B₀ (where HEAD's branch left main) with the horizon. */
function inputs(s: Scenario): { tags: ReleaseTag[]; chain: { b0: number; horizon: number; first: number } } {
  const { pos } = mainLine(s);
  const names = new Set(releaseTags(s));
  const tags = taggedSteps(s).filter((t) => names.has(t.name)).map((t) => ({ name: t.name, pos: pos.get(cutFrom(s, t.commit))! }));
  const head = s.head ?? "main";
  const b0 = pos.get(cutFrom(s, s.steps.filter((st) => (st.branch ?? "main") === head).at(-1)!.id))!;
  return { tags, chain: { b0, horizon: s.limits?.horizon ?? 20_000, first: 0 } };
}
/** src's default range in the oracle's terms: step ids for positions. */
function srcRange(s: Scenario) {
  const { steps } = mainLine(s);
  const { tags, chain } = inputs(s);
  const r = defaultRange(tags, chain);
  return { rule: r.rule, from: steps[r.from.pos]!.id, to: steps[r.to.pos]!.id, n: r.n, label: r.label };
}

const CASES: [string, Scenario][] = [
  ["rule 1", line(20, { 3: "v1.0.0", 9: "v1.1.0" })],
  ["rule 2", line(19, { 3: "v1.0.0", 9: "v1.1.0" })],
  ["rule 2, back past v2.11.0 to v2.10's last patch", line(30, { 2: "v2.10.0", 5: "v2.10.1", 10: "v2.11.0", 25: "v2.11.1" })],
  ["rule 2, no earlier minor: the release before", line(30, { 2: "v2.11.0", 25: "v2.11.1" })],
  ["rule 3", line(60, { 55: "v1.0.0" })],
  ["rule 3, fewer than 50 commits: from the first", line(8, {})],
  ["no tags at all", line(1, {})],
  ["release-N names, rule 1", line(20, { 3: "release-5", 9: "release-6" })],
  ["release-N names, rule 2", line(19, { 3: "release-5", 9: "release-6" })],
  ["four-part versions, rule 2", line(19, { 3: "v1.2.3.4", 9: "v1.2.3.5" })],
  ["5% of a 400-commit horizon", line(400, { 384: "v1.0.0" })],
  ["5% of a 200-commit horizon", line(400, { 384: "v1.0.0" }, { limits: { horizon: 200 } })],
  ["a patch after its minor: rule 2 skips back past both", line(19, { 3: "v1.0.0", 9: "v1.1.0", 10: "v1.1.1" })],
  ["a release after B₀ is not counted", line(20, { 3: "v1.0.0" }, { head: "feature/x" }, [{ id: "f1", at: T0 + 15 * HOUR + 60_000, msg: "feature", branch: "feature/x", parents: ["c15"], files: { "src/x.ts": "x\n" } }])],
  ["seed range-rule1", rangeRule1],
  ["seed range-rule2", rangeRule2],
  ["seed range-rule3", rangeRule3],
  ["seed releases", releases],
];

// @req ARCH-25
test("each rule's label: since the last release with its unreleased commits, what a minor shipped between two patches, and the last n commits", () => {
  assert.equal(rangeLabel(1, "v2.11.1", "a1b2c3d", 12), "Since v2.11.1: 12 unreleased commits");
  assert.equal(rangeLabel(2, "v2.10.1", "v2.11.1", 40), "What v2.11 shipped (v2.10.1 → v2.11.1, 40 commits)", "rule 2 names the minor; the endpoints name the patches");
  assert.equal(rangeLabel(2, "release-5", "release-6", 6), "What release-6 shipped (release-5 → release-6, 6 commits)", "a release with no minor is named as it is");
  assert.equal(rangeLabel(2, "v1.2.3.4", "v1.2.3.5", 6), "What v1.2.3.5 shipped (v1.2.3.4 → v1.2.3.5, 6 commits)");
  assert.equal(rangeLabel(2, "2.0", "2.1", 3), "What 2.1 shipped (2.0 → 2.1, 3 commits)");
  assert.equal(rangeLabel(3, "a1b2c3d", "e4f5a6b", 50), "Last 50 commits");
});

// @req ARCH-25
test("a range's label counts one commit as one: 1 commit, 2 commits, in each rule's form", () => {
  assert.equal(rangeLabel(1, "v2.11.1", "a1b2c3d", 1), "Since v2.11.1: 1 unreleased commit");
  assert.equal(rangeLabel(1, "v2.11.1", "a1b2c3d", 2), "Since v2.11.1: 2 unreleased commits");
  assert.equal(rangeLabel(2, "v2.11.0", "v2.11.1", 1), "What v2.11 shipped (v2.11.0 → v2.11.1, 1 commit)");
  assert.equal(rangeLabel(2, "v2.11.0", "v2.11.1", 2), "What v2.11 shipped (v2.11.0 → v2.11.1, 2 commits)");
  assert.equal(rangeLabel(3, "a1b2c3d", "e4f5a6b", 1), "Last 1 commit");
  assert.equal(rangeLabel(3, "a1b2c3d", "e4f5a6b", 2), "Last 2 commits");
});

// @req ARCH-25
test("the default range by its three rules gives the oracle's range, commit count and label for every case and every default-range seed", () => {
  for (const [name, s] of CASES) assert.deepEqual(srcRange(s), oracleRange(s), name);
  // Each seed forces its own rule.
  assert.deepEqual([rangeRule1, rangeRule2, rangeRule3, releases].map((s) => srcRange(s).rule), [1, 2, 3, 2]);
  for (const s of [rangeRule1, rangeRule2, rangeRule3, releases]) {
    const { rule, from, to } = srcRange(s);
    assert.deepEqual({ rule, from, to }, s.expect.defaultRange, s.name);
  }
  // The ends name their release tags, and rule 3's none.
  const { tags, chain } = inputs(releases);
  const r = defaultRange(tags, chain);
  assert.deepEqual([r.from.tag, r.to.tag], ["v2.10.1", "v2.11.1"]);
  const three = defaultRange([], { b0: 59, horizon: 20_000, first: 0 });
  assert.deepEqual([three.from, three.to], [{ pos: 9, tag: null }, { pos: 59, tag: null }]);
  assert.deepEqual(defaultRange([], { b0: 59, horizon: 20_000, first: 30 }), { rule: 3, from: { pos: 30, tag: null }, to: { pos: 59, tag: null }, n: 29, label: "Last 29 commits" }, "from the first commit History holds");
  const one = defaultRange([{ name: "v1.0.0", pos: 7 }], { b0: 19, horizon: 20_000, first: 0 });
  assert.deepEqual([one.from, one.to], [{ pos: 7, tag: "v1.0.0" }, { pos: 19, tag: null }], "rule 1 ends at B₀, which names no tag");
  // Two releases on one commit: the later version is the last; with no version to tell them apart, the order given.
  assert.equal(defaultRange([{ name: "v1.1.1", pos: 9 }, { name: "v1.1.0", pos: 9 }, { name: "v1.0.0", pos: 3 }], { b0: 12, horizon: 20_000, first: 0 }).to.tag, "v1.1.1");
  assert.equal(defaultRange([{ name: "v1.0.0", pos: 3 }, { name: "release-6", pos: 9 }, { name: "v1.1.0", pos: 9 }], { b0: 12, horizon: 20_000, first: 0 }).to.tag, "v1.1.0");
  assert.equal(defaultRange([{ name: "v1.0.0", pos: 3 }, { name: "v1.1.0", pos: 9 }, { name: "release-6", pos: 9 }], { b0: 12, horizon: 20_000, first: 0 }).to.tag, "release-6");
});

// @req ARCH-25
test("release names: vX.Y runs from the previous minor's last patch to X.Y's last patch, a patch name ends at itself, compare P to Q joins the two, and an unknown name is none", () => {
  const s = line(18, { 2: "v2.0.0", 5: "v2.10.0", 8: "v2.10.1", 12: "v2.11.0", 15: "v2.11.1" });
  const { tags } = inputs(s);
  const ids = (r: ReturnType<typeof releaseRange>, of = s) => r && { from: mainLine(of).steps[r.from.pos]!.id, to: mainLine(of).steps[r.to.pos]!.id };
  const names = ["v2.11", "v2.10", "v2.0", "v2.10.1", "v2.11.0", "compare v2.10 to v2.11", "compare v2.11 to v2.10", "v2.9", "v2.12", "v2.10.7", "compare v2.9 to v2.11", "compare v2.10 to v3", "nightly"];
  for (const name of names) assert.deepEqual(ids(releaseRange(name, tags)), oracleRelease(s, name), name);
  for (const [name, want] of Object.entries(releases.expect.releases!)) assert.deepEqual(ids(releaseRange(name, inputs(releases).tags), releases), want, `releases seed: ${name}`);
  // The ends name their tags; with no earlier minor the range starts at the first commit, which names none.
  assert.deepEqual(releaseRange("v2.11", tags), { from: { pos: 8, tag: "v2.10.1" }, to: { pos: 15, tag: "v2.11.1" } });
  assert.deepEqual(releaseRange("v2.0", tags), { from: { pos: 0, tag: null }, to: { pos: 2, tag: "v2.0.0" } });
  assert.deepEqual(releaseRange("compare v2.11 to v2.10", tags), { from: { pos: 15, tag: "v2.11.1" }, to: { pos: 8, tag: "v2.10.1" } }, "A after B is given as asked: the caller names both and offers the swap");
});

// ---------------------------------------------------------------- a range's ends as a tool takes them

// @req ARCH-25 ARCH-32 DISC-6
test("from, to and at name commits: 7–64 hex characters, a tag, a release name or HEAD; a date, HEAD~1, an option or a range is Invalid and names the accepted forms", () => {
  const re = new RegExp(REF_PATTERN);
  for (const ok of ["HEAD", "a1b2c3d", "a".repeat(64), "v2.11", "v2.11.1", "release-5", "releases/2026_q4", "v1.0+build"]) {
    assert.ok(re.test(ok), ok);
    assert.equal(refInput(ok, "from"), ok);
  }
  for (const bad of ["HEAD~1", "HEAD^", "--output=x", "-x", "a..b", "2026-11-20", "x y", "main:file", "refs.lock", "", "a".repeat(101)]) {
    assert.ok(!re.test(bad), bad);
    if (bad) assert.throws(() => refInput(bad, "to"), (e: Error) => e.message === `Invalid: to: ${REF_FORMS}`, bad);
  }
  assert.match(REF_FORMS, /^at\/from\/to are commits \(SHA, tag, release or HEAD\), not dates as in wit_compare/);
  assert.equal(refInput(undefined, "at"), null);
  assert.equal(refInput("", "at"), null, "empty is none");
  assert.throws(() => refInput(12, "at"), (e: Error) => e.message.startsWith("Invalid: at: "));
});

// @req ARCH-25
test("a range's ends resolve: HEAD to B₀, a tag, a release name to its last patch, a stored commit by its prefix; one end alone takes the other by rule; an unknown tag or commit is a named state with the default range drawn; A after B says to swap", () => {
  const tags = [{ name: "v2.10.0", pos: 10 }, { name: "v2.10.1", pos: 14 }, { name: "v2.11.0", pos: 20 }, { name: "v2.11.1", pos: 24 }, { name: "nightly", pos: 27 }];
  const releases = tags.filter((t) => t.name !== "nightly");
  const sha = (pos: number) => `${String(pos).padStart(2, "0")}${"f".repeat(38)}`;
  const ctx: RefContext = {
    tags,
    releases,
    b0: 30,
    first: 0,
    commit: (hex) => (/^(\d\d)f+$/.test(hex) ? Number(hex.slice(0, 2)) : null),
    sha,
    defaults: defaultRange(releases, { b0: 30, horizon: 20_000, first: 0 }),
  };
  const r = (q: { from?: string; to?: string; at?: string }) => {
    const x = resolveRange({ from: q.from ?? null, to: q.to ?? null, at: q.at ?? null }, ctx);
    return [x.from.pos, x.from.tag, x.to.pos, x.to.tag, x.at, x.rule, x.n, x.notice];
  };
  const d = [ctx.defaults.from.pos, ctx.defaults.from.tag, ctx.defaults.to.pos, ctx.defaults.to.tag, ctx.defaults.to.pos, ctx.defaults.rule, ctx.defaults.n];
  assert.deepEqual(d, [14, "v2.10.1", 24, "v2.11.1", 24, 2, 10], "rule 2: 6 commits since v2.11.1 are too few");
  assert.deepEqual(r({}), [...d, null], "both absent: the default range, by its rule");
  assert.deepEqual(r({ at: "v2.11.0" }), [...d.slice(0, 4), 20, 2, 10, null], "at in the default range: the flags held there");
  assert.deepEqual(r({ at: sha(5) }).slice(4), [24, 2, 10, `at (${sha(5)}) is outside the range: showing its end`]);
  assert.deepEqual(r({ from: "v2.10.1", to: "HEAD" }), [14, "v2.10.1", 30, null, 30, null, 16, null]);
  assert.deepEqual(r({ from: "v2.10", to: "v2.11" }), [14, "v2.10.1", 24, "v2.11.1", 24, null, 10, null], "a release name is its last patch");
  assert.deepEqual(r({ to: "v2.11.1" }), [14, "v2.10.1", 24, "v2.11.1", 24, null, 10, null], "only to: from is the release before by rule 2");
  assert.deepEqual(r({ to: "nightly" }), [24, "v2.11.1", 27, "nightly", 27, null, 3, null], "only to, not a release: the release before it");
  assert.deepEqual(r({ to: sha(5) }), [0, null, 5, null, 5, null, 5, null], "no release before: from the first commit");
  assert.deepEqual(r({ from: sha(20).slice(0, 7) }), [20, "v2.11.0", 30, null, 30, null, 10, null], "only from: to is B₀; a commit a tag names carries it");
  assert.deepEqual(r({ from: "v2.10.0", to: "v2.11.1", at: "v2.11.0" }).slice(4), [20, null, 14, null]);
  assert.deepEqual(r({ from: "v2.99" }), [...d, "No release v2.99"], "an unknown name: the default range, named");
  assert.deepEqual(r({ to: "a1b2c3d4" }), [...d, "Commit a1b2c3d isn't in this clone"]);
  assert.deepEqual(r({ from: "v2.11.1", to: "v2.10.1" }), [24, "v2.11.1", 14, "v2.10.1", 14, null, 0, `from (v2.11.1, ${sha(24).slice(0, 7)}) is after to (v2.10.1, ${sha(14).slice(0, 7)}): swap from and to`], "A after B");
  assert.deepEqual(r({ from: "v2.10.1", to: "v2.11.1", at: "HEAD" }).slice(4), [24, null, 10, "at (HEAD) is outside the range: showing its end"]);
  assert.deepEqual(r({ from: "v2.10.1", to: "v2.11.1", at: "v2.99" }).slice(4), [24, null, 10, "No release v2.99"], "an unknown at: B, named");
  assert.equal(r({ from: sha(26), to: sha(25) })[7], `from (${sha(26).slice(0, 7)}, ${sha(26).slice(0, 7)}) is after to (${sha(25).slice(0, 7)}, ${sha(25).slice(0, 7)}): swap from and to`, "untagged ends by their SHAs");
});
