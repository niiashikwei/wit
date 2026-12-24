// The time-to-insight seeds (DEF-6): three small scenario-built seeds, each forcing one of the
// default range's three rules, and the `releases` seed (v2.0.0, v2.10.0, v2.10.1, v2.11.0, v2.11.1) for
// the named-range tasks. The rules and release names are restated in the oracle (test/sim/lifecycle.ts)
// from the declarations alone; nothing here comes from src, whose History code doesn't exist yet.
import assert from "node:assert/strict";
import test from "node:test";
import { runGit } from "./sim/build/fastimport.ts";
import { buildCached } from "./sim/build/scenario.ts";
import { byModule, chapters, defaultRange, mainLine, rangeTruth, releaseRange } from "./sim/lifecycle.ts";
import { flagStates, type Scenario, scenario, type Step, trees } from "./sim/scenario-types.ts";
import { rangeRule1 } from "./sim/scenarios/range-rule1.ts";
import { rangeRule2 } from "./sim/scenarios/range-rule2.ts";
import { rangeRule3 } from "./sim/scenarios/range-rule3.ts";
import { releases } from "./sim/scenarios/releases.ts";
import { HOUR, NOW } from "./sim/time.ts";
import { releaseTags } from "./sim/truth.ts";

const T0 = NOW - 500 * HOUR;
/** n main-line commits c0, c1, … an hour apart, with tags at the positions named. */
const line = (n: number, tags: Record<number, string>, more: Partial<Scenario> = {}, extra: Step[] = []) =>
  scenario({
    name: "line",
    steps: [...Array.from({ length: n }, (_, i): Step => ({ id: `c${i}`, at: T0 + i * HOUR, msg: `change ${i}`, files: { "src/f.ts": `${i}\n` }, ...(tags[i] ? { tag: tags[i] } : {}) })), ...extra],
    expect: {},
    ...more,
  });

// @req DEF-6
test("the default range's three rules, restated from the declarations: since the last release when that has max(10, 5% of the horizon) commits; else the last release, from the previous minor's last patch; else the last 50 commits", () => {
  assert.deepEqual(defaultRange(line(20, { 3: "v1.0.0", 9: "v1.1.0" })), { rule: 1, from: "c9", to: "c19", n: 10, label: "Since v1.1.0: 10 unreleased commits" });
  assert.deepEqual(defaultRange(line(19, { 3: "v1.0.0", 9: "v1.1.0" })), { rule: 2, from: "c3", to: "c9", n: 6, label: "What v1.1 shipped (v1.0.0 → v1.1.0, 6 commits)" });
  assert.deepEqual(defaultRange(line(30, { 2: "v2.10.0", 5: "v2.10.1", 10: "v2.11.0", 25: "v2.11.1" })), { rule: 2, from: "c5", to: "c25", n: 20, label: "What v2.11 shipped (v2.10.1 → v2.11.1, 20 commits)" }, "back past v2.11.0 to v2.10's last patch");
  assert.deepEqual(defaultRange(line(30, { 2: "v2.11.0", 25: "v2.11.1" })), { rule: 2, from: "c2", to: "c25", n: 23, label: "What v2.11 shipped (v2.11.0 → v2.11.1, 23 commits)" }, "no earlier minor: the release before");
  assert.deepEqual(defaultRange(line(60, { 55: "v1.0.0" })), { rule: 3, from: "c9", to: "c59", n: 50, label: "Last 50 commits" });
  assert.deepEqual(defaultRange(line(8, {})), { rule: 3, from: "c0", to: "c7", n: 7, label: "Last 7 commits" }, "fewer than 50: from the first commit");
  assert.deepEqual(defaultRange(line(20, { 9: "nightly" })).rule, 3, "a tag not named like a release is none");
  // A release tag not named X.Y[.Z] (release-5, v1.2.3.4) has no minor to step back past: rule 2 runs from the release before, and the label names the tag.
  assert.deepEqual(defaultRange(line(20, { 3: "release-5", 9: "release-6" })), { rule: 1, from: "c9", to: "c19", n: 10, label: "Since release-6: 10 unreleased commits" });
  assert.deepEqual(defaultRange(line(19, { 3: "release-5", 9: "release-6" })), { rule: 2, from: "c3", to: "c9", n: 6, label: "What release-6 shipped (release-5 → release-6, 6 commits)" });
  assert.deepEqual(defaultRange(line(19, { 3: "v1.2.3.4", 9: "v1.2.3.5" })), { rule: 2, from: "c3", to: "c9", n: 6, label: "What v1.2.3.5 shipped (v1.2.3.4 → v1.2.3.5, 6 commits)" });
  // 5% of the horizon, when more than 10: 400 commits need 20 after the release; a 200-commit horizon needs 10.
  assert.deepEqual(defaultRange(line(400, { 384: "v1.0.0" })), { rule: 3, from: "c349", to: "c399", n: 50, label: "Last 50 commits" });
  assert.deepEqual(defaultRange(line(400, { 384: "v1.0.0" }, { limits: { horizon: 200 } })).rule, 1);
  // A feature-branch HEAD: B₀ is where it left main.
  const feature = line(20, { 3: "v1.0.0" }, { head: "feature/x" }, [{ id: "f1", at: T0 + 15 * HOUR + 60_000, msg: "feature", branch: "feature/x", parents: ["c15"], files: { "src/x.ts": "x\n" } }]);
  assert.deepEqual(defaultRange(feature), { rule: 1, from: "c3", to: "c15", n: 12, label: "Since v1.0.0: 12 unreleased commits" });
});

// @req DEF-6
test("release names, restated: vX.Y is the previous minor's last patch to X.Y's last patch, a patch name ends at itself, compare P to Q joins the two last patches, and an unknown name is none", () => {
  const s = line(18, { 2: "v2.0.0", 5: "v2.10.0", 8: "v2.10.1", 12: "v2.11.0", 15: "v2.11.1" });
  const r = (name: string) => releaseRange(s, name);
  assert.deepEqual(r("v2.11"), { from: "c8", to: "c15" });
  assert.deepEqual(r("v2.10"), { from: "c2", to: "c8" });
  assert.deepEqual(r("v2.0"), { from: "c0", to: "c2" }, "no earlier minor: from the first commit");
  assert.deepEqual(r("v2.10.1"), { from: "c2", to: "c8" });
  assert.deepEqual(r("v2.11.0"), { from: "c8", to: "c12" });
  assert.deepEqual(r("compare v2.10 to v2.11"), { from: "c8", to: "c15" });
  for (const none of ["v2.9", "v2.12", "v2.10.7", "compare v2.9 to v2.11", "nightly"]) assert.equal(r(none), null, none);
  const swapped = r("compare v2.11 to v2.10")!;
  assert.deepEqual(swapped, { from: "c15", to: "c8" });
  assert.equal(rangeTruth(s, swapped.from, swapped.to).swap, true, "A after B: swap them");
});

/** Where a scenario's hand-written range expectations differ from the oracle's. */
function rangeMismatches(s: Scenario): string[] {
  return (s.expect.ranges ?? []).flatMap((want) => {
    const got = rangeTruth(s, want.from, want.to);
    const where = `${s.name} (${want.from}, ${want.to}]`;
    const out: string[] = [];
    const classes = Object.fromEntries(got.findings.map((f) => [f.id, f.class]));
    if (JSON.stringify(Object.entries(classes).sort()) !== JSON.stringify(Object.entries(want.classes).sort())) out.push(`${where}: classes ${JSON.stringify(classes)}`);
    for (const [id, step] of Object.entries(want.blame ?? {})) if (got.findings.find((f) => f.id === id)?.blame.step !== step) out.push(`${where}: ${id} is blamed elsewhere`);
    for (const [id, step] of Object.entries(want.worseSince ?? {})) if (got.findings.find((f) => f.id === id)?.worseSince !== step) out.push(`${where}: ${id} is worse since elsewhere`);
    if (want.order && JSON.stringify(want.order) !== JSON.stringify(got.order)) out.push(`${where}: order ${JSON.stringify(got.order)}`);
    return out;
  });
}

// @req DEF-6
test("each default-range seed forces its rule, and its hand-written lifecycle (class, blame, worse since, order) is the oracle's", () => {
  for (const [s, rule] of [[rangeRule1, 1], [rangeRule2, 2], [rangeRule3, 3]] as const) {
    const d = defaultRange(s);
    assert.equal(d.rule, rule, s.name);
    assert.deepEqual({ rule: d.rule, from: d.from, to: d.to }, s.expect.defaultRange, s.name);
    assert.ok(s.expect.ranges?.some((r) => r.from === d.from && r.to === d.to), `${s.name} declares its default range's lifecycle`);
    assert.deepEqual(rangeMismatches(s), [], s.name);
  }
  assert.ok(releaseTags(rangeRule1).length >= 2, "rule 1 wins even with two releases");
  assert.ok(releaseTags(rangeRule3).length < 2, "rule 3's seed has fewer than 2 release tags");
  // Between them the seeds hold every lifecycle class.
  const classes = new Set([rangeRule1, rangeRule2, rangeRule3].flatMap((s) => (s.expect.ranges ?? []).flatMap((r) => [...Object.values(r.classes), ...(r.worseSince ? ["worse-since"] : [])])));
  assert.deepEqual([...classes].sort(), ["carried", "fixed", "introduced", "reintroduced", "worse", "worse-since"]);
});

// @req DEF-6
test("the releases seed tags v2.0.0, v2.10.0, v2.10.1, v2.11.0 and v2.11.1, and its hand-written answers to the named-range tasks are the oracle's", () => {
  const s = releases;
  assert.deepEqual(releaseTags(s), ["v2.0.0", "v2.10.0", "v2.10.1", "v2.11.0", "v2.11.1"]);
  for (const [name, want] of Object.entries(s.expect.releases!)) assert.deepEqual(releaseRange(s, name), want, name);
  const d = defaultRange(s);
  assert.deepEqual({ rule: d.rule, from: d.from, to: d.to }, s.expect.defaultRange);
  assert.deepEqual(rangeMismatches(s), []);
  const asks = s.expect.asks!;
  // "Which commit introduced the cycle in X?"
  const all = rangeTruth(s, mainLine(s).steps[0]!.id, mainLine(s).steps.at(-1)!.id).findings;
  for (const [module, step] of Object.entries(asks.cycleIntroducedIn!)) {
    const cycle = all.filter((f) => f.family === "cycles" && f.subjects.some((p) => p.startsWith(`${module}/`)));
    assert.deepEqual(cycle.map((f) => f.blame.step), [step], module);
  }
  // "Which module has the most TDD breaks in v2.11?"
  const breaks = asks.tddBreaksByModule!;
  const r = releaseRange(s, breaks.range)!;
  assert.deepEqual(byModule(rangeTruth(s, r.from, r.to).findings, "tdd"), breaks.modules);
  // "From landing, what was v2.11's first chapter?"
  const first = asks.firstChapter!;
  const c = releaseRange(s, first.range)!;
  assert.equal(chapters(s, c.from, c.to)[0]!.step, first.step);
});

// @req DEF-6
test("the chapters of a range, in commit order: its release tags, new cycles and layer breaks, and every other new finding, each ranked by kind", () => {
  const s = line(6, { 2: "v1.0.0", 4: "v1.1.0" });
  const withFlags = scenario({
    ...s,
    steps: s.steps.map((st) => ({ ...st, ...(st.id === "c1" ? { introduces: [{ id: "k", family: "cycles" as const, rule: "file-cycle", subjects: ["src/a.ts", "src/b.ts"] }] } : {}), ...(st.id === "c4" ? { events: [{ id: "e", family: "tdd" as const, rule: "no-test", subjects: ["src/a.ts"] }] } : {}) })),
  });
  assert.deepEqual(chapters(withFlags, "c0", "c5"), [{ step: "c1", kind: 2, what: "k" }, { step: "c2", kind: 1, what: "v1.0.0" }, { step: "c4", kind: 1, what: "v1.1.0" }, { step: "c4", kind: 4, what: "e" }]);
  assert.deepEqual(byModule(rangeTruth(withFlags, "c0", "c5").findings, "cycles"), { src: 1 });
});

/** The first-parent line a built seed's main branch has, by its Scenario-Step trailers. */
const builtLine = (dir: string) => runGit(dir, ["log", "--first-parent", "--reverse", "--format=%(trailers:key=Scenario-Step,valueonly,separator=)", "main"]).trim().split("\n");

// @req DEF-6
test("each seed builds into a repository whose main line and tags are as declared, and whose files hold what its findings say: after every step each cycle that holds has files importing one another, each complexity flag's file a function of its declared complexity, and each layer break's file the import it names", () => {
  for (const s of [rangeRule1, rangeRule2, rangeRule3, releases]) {
    const { dir, shas } = buildCached(s);
    assert.deepEqual(builtLine(dir), mainLine(s).steps.map((st) => st.id), s.name);
    for (const st of s.steps) {
      const tag = typeof st.tag === "string" ? st.tag : st.tag?.name;
      if (tag) assert.equal(runGit(dir, ["rev-parse", `${tag}^{commit}`]).trim(), shas[st.id], `${s.name} ${tag}`);
    }
  }
  // Each step's files against the findings that hold after it.
  const imports = (src: string) => [...src.matchAll(/from "([^"]+)"/g)].map((m) => m[1]!);
  const resolveFrom = (file: string, spec: string) => {
    const parts = file.split("/").slice(0, -1);
    for (const seg of spec.split("/")) seg === ".." ? parts.pop() : seg !== "." && parts.push(seg);
    return parts.join("/");
  };
  for (const s of [rangeRule1, rangeRule2, rangeRule3, releases]) {
    const tree = trees(s);
    const held = flagStates(s);
    for (const st of s.steps) {
      const files = tree.get(st.id)!;
      const text = (p: string) => {
        const v = files.get(p);
        return v === undefined ? "" : typeof v === "string" ? v : v.content;
      };
      for (const f of held.get(st.id)!.values()) {
        if (f.rule === "file-cycle") for (const p of f.subjects) assert.ok(imports(text(p)).some((i) => f.subjects.includes(resolveFrom(p, i))), `${s.name} ${st.id}: ${p} imports none of ${f.id}'s other files`);
        // A module cycle: each module has a file importing a file of another of its modules.
        const moduleOf = (p: string) => f.subjects.find((m) => p.startsWith(`${m}/`));
        if (f.rule === "module-cycle")
          for (const m of f.subjects)
            assert.ok([...files.keys()].some((p) => moduleOf(p) === m && imports(text(p)).some((i) => [undefined, m].indexOf(moduleOf(resolveFrom(p, i))) < 0)), `${s.name} ${st.id}: ${m} imports none of ${f.id}'s other modules`);
        // Complexity is the branches plus one: 12 at severity 1, 24 at severity 3 (the limit is 10).
        if (f.family === "complexity") assert.equal((text(f.subjects[0]!).match(/\bif \(/g) ?? []).length + 1, f.severity === 3 ? 24 : 12, `${s.name} ${st.id}: ${f.subjects[0]}'s complexity`);
        if (f.family === "coupling") assert.ok(imports(text(f.subjects[0]!)).map((i) => resolveFrom(f.subjects[0]!, i)).includes(f.subjects[1]!), `${s.name} ${st.id}: ${f.subjects[0]} doesn't import ${f.subjects[1]}`);
      }
    }
  }
});
