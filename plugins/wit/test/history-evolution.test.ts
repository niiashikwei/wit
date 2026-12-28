// History's tools (ARCH-32): wit_evolution's answers over the real fill on the scenario seeds (its
// compact answer, the page's, the frames, the version probe and the state detail), the readiness its
// frame reads, intent recorded inside the run only when it changes something, the memo a fill
// invalidates, the shape a not-ready answer keeps for every reason, and each tool's schema.
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { COMPACT_MAX, compactOf, type Frame, FRAMES_MAX, markdownOf, NO_HEAD, NO_RANGE, PAGE_MAX, pageOf, releaseTags, VERSION_MAX } from "../src/analyze/history/evolution.ts";
import { FOLD_BASE, FOLDED } from "../src/analyze/history/fold-rows.ts";
import { readiness } from "../src/analyze/history/readiness.ts";
import { REF_FORMS, REF_PATTERN } from "../src/analyze/history/refs.ts";
import { type RangeItem, summarize, type SummaryInput } from "../src/analyze/history/summary.ts";
import { REASONS } from "../src/collect/fillBlocked.ts";
import { buildTips } from "../src/hooks/tuner.ts";
import { historyFill } from "../src/collect/filler.ts";
import { historyPath, openHistory } from "../src/core/history.ts";
import { runGit } from "../src/collect/gitrun.ts";
import { noteHead } from "../src/collect/ensure.ts";
import { readRefs } from "../src/collect/git.ts";
import { summaryInputOf } from "../src/analyze/history/answer.ts";
import { openStore, setMeta } from "../src/core/store.ts";
import { answer, project, TOOLS } from "../src/surfaces/api.ts";
import { AUTHORS_MAX, closeHistories, computed, ONLY, queryOf, shasOf } from "../src/surfaces/evolution.ts";
import { handle } from "../src/surfaces/mcp.ts";
import { PROJECT_PROP } from "../src/surfaces/project.ts";
import { SLOW_TOOLS, WARM_INPUTS } from "../src/surfaces/warm.ts";
import { LAZY_TOOLS, VIEWS } from "../web/src/nav.js";
import { foldAll, prepared } from "./history-helpers.ts";
import { HOUR, Repo } from "./sdlc-helpers.ts";
import { buildCached } from "./sim/build/scenario.ts";
import { defaultRange as truthRange, rangeTruth } from "./sim/lifecycle.ts";
import { cycle, ts } from "./sim/scenarios/code.ts";
import { rangeRule3 } from "./sim/scenarios/range-rule3.ts";
import { releases } from "./sim/scenarios/releases.ts";
import { type Scenario, scenario } from "./sim/scenario-types.ts";

const tool = (name: string) => TOOLS.find((t) => t.name === name)!;
const bytes = (v: unknown) => Buffer.byteLength(JSON.stringify(v));
type Compact = ReturnType<typeof compactOf>;
const requests = (root: string) => {
  const h = openHistory(root)!;
  try {
    return (h.db.prepare("select kind, payload from history_requests order by id").all() as { kind: string; payload: string }[]).map((r) => ({ ...r }));
  } finally {
    h.db.close();
  }
};

/** The paths DEF-3's check walks (a list's rows; an empty list has none to check), as definitions.test.ts walks them. */
const at = (v: unknown, path: string): boolean => {
  const walk = (cur: unknown, [seg, ...rest]: string[]): boolean => {
    if (seg === undefined) return true;
    const [, key, list] = /^(\w+)(\[\])?$/.exec(seg)!;
    if (!cur || typeof cur !== "object" || !(key! in cur)) return false;
    const next = (cur as Record<string, unknown>)[key!];
    if (!list) return walk(next, rest);
    return Array.isArray(next) && (!next.length || next.some((r) => walk(r, rest)));
  };
  return walk(v, path.split("."));
};

// ---------------------------------------------------------------- pure: the shapes

const FRAME: Frame = { ready: true, reason: null, retry_after_s: null, readiness: "complete", read: 100, inputs_version: "v", horizon: { filled: 30, total: 30 }, head: { sha: "f".repeat(40), refsHash: "r", branch: "main", aheadOfMain: 0 } };
const sha = (c: string) => c.repeat(40);
const item = (i: number, more: Partial<RangeItem> = {}): RangeItem => ({
  fid: i.toString(16).padStart(16, "0"), class: "introduced", family: "cycles", rule: "file-cycle", severity: 1, blame: "exact", event: false,
  subjects: [`src/${"deep/".repeat(6)}a${i}.ts`, `src/${"deep/".repeat(6)}b${i}.ts`], commit: { sha: sha("a"), subject: "feat: a long subject that runs on and on to its cut", attribution: { mark: "ai", label: "AI (Claude Code)", basis: "trailer" } }, ...more,
});
const input = (findings: RangeItem[]): SummaryInput => ({
  range: { from: { sha: sha("0"), tag: "v2.10.1" }, to: { sha: sha("f"), tag: "v2.11.1" }, rule: 2, n: 10 }, findings,
  commits: [], files: { a: [], b: [], changed: [] }, coverage: { lines: { a: null, b: null }, changedCode: null },
});
const RANGE = { ...NO_RANGE, from: { sha: sha("0"), tag: "v2.10.1" }, to: { sha: sha("f"), tag: "v2.11.1" }, at: sha("f"), rule: 2, n: 10, label: "What v2.11 shipped" };
const PICK = { only: null, focus: null, offset: 0 };

// @req ARCH-32 ARCH-38 ARCH-41
test("the compact answer carries the range's entities changed (2.14): the top 5 by rank with their key, class and story and +N more, narrowed by focus api:, db:<key> or ci:<file> and only api, data or infra, which leave every flag out; none before the fold reaches B", () => {
  const ep = (i: number) => ({ eid: `e${i}`, kind: "endpoint" as const, key: `api:GET /items/${i}`, label: `GET /items/${i}`, source: "code" as const });
  const col = (eid: string, label: string) => ({ eid, kind: "column" as const, key: `db:sql:db.${label}`, label, source: null });
  const job = (eid: string, key: string) => ({ eid, kind: "job" as const, key: `ci:${key}`, label: key, source: null });
  const commit = { sha: sha("c"), subject: "feat: c", attribution: { mark: "none", label: "no AI mark", basis: null } } as const;
  const added = (e: ReturnType<typeof ep> | ReturnType<typeof col> | ReturnType<typeof job>, pos: number) => ({ ...e, class: "added" as const, pos, commit, was: null });
  const eps = Array.from({ length: 7 }, (_, i) => ep(i));
  const cols = [col("c1", "users.email"), col("c2", "users2.id")];
  const s = summarize({ ...input([item(1)]), entities: { a: [], b: [...eps, ...cols], changes: [...eps.map((e, i) => added(e, i + 1)), added(cols[0]!, 9), added(cols[1]!, 9)], last: commit } });
  const c = compactOf(FRAME, RANGE, s, PICK, []);
  assert.deepEqual(c.entities.map((e) => e.key), ["api:GET /items/0", "api:GET /items/1", "api:GET /items/2", "api:GET /items/3", "api:GET /items/4"]);
  assert.deepEqual(c.entities[0], { key: "api:GET /items/0", class: "added", story: `endpoint GET /items/0 added in ${"c".repeat(7)}` });
  assert.deepEqual([c.entityTotal, c.entitiesMore], [9, "+4 more: narrow with focus=api:, db:<table> or ci:<file>"]);
  const api = compactOf(FRAME, RANGE, s, { ...PICK, focus: "api:" }, []);
  assert.deepEqual([api.total, api.entityTotal, api.findings], [0, 7, []], "focus api: names no flag");
  assert.deepEqual(compactOf(FRAME, RANGE, s, { ...PICK, focus: "db:sql:db.users" }, []).entities.map((e) => e.key), ["db:sql:db.users.email"], "a table's key holds its columns, never another table's");
  assert.deepEqual(compactOf(FRAME, RANGE, s, { ...PICK, focus: "db:sql:db.users2.id" }, []).entities.map((e) => e.key), ["db:sql:db.users2.id"]);
  assert.deepEqual([compactOf(FRAME, RANGE, s, { ...PICK, only: "data" }, []).entityTotal, compactOf(FRAME, RANGE, s, { ...PICK, only: "cycles" }, []).entityTotal], [2, 0]);
  assert.equal(compactOf(FRAME, RANGE, s, { ...PICK, only: "data" }, []).entitiesMore, null);
  const t0 = compactOf({ ...FRAME, readiness: "tier2", read: 40 }, RANGE, s, PICK, []);
  assert.deepEqual([t0.entities, t0.entityTotal, t0.entitiesMore, t0.read], [[], null, null, 40]);
  // 2.15 (ARCH-41): Infra's entities by focus ci:, an Infra file's path (its key's part before #) or an entity's key, and only infra.
  const jobs = [job("j1", ".github/workflows/ci.yml#test"), job("j2", ".github/workflows/ci.yml.bak#test")];
  const si = summarize({ ...input([]), entities: { a: [], b: jobs, changes: jobs.map((e, i) => added(e, i + 1)), last: null } });
  assert.deepEqual(compactOf(FRAME, RANGE, si, { ...PICK, focus: "ci:" }, []).entityTotal, 2);
  assert.deepEqual(compactOf(FRAME, RANGE, si, { ...PICK, focus: "ci:.github/workflows/ci.yml" }, []).entities.map((e) => e.key), ["ci:.github/workflows/ci.yml#test"], "an Infra file's path holds its entities, never another file's");
  assert.deepEqual(compactOf(FRAME, RANGE, si, { ...PICK, only: "infra" }, []).entities.map((e) => e.story), [`CI job .github/workflows/ci.yml#test added in ${"c".repeat(7)}`, `CI job .github/workflows/ci.yml.bak#test added in ${"c".repeat(7)}`]);
  // Long keys: fewer fit, within the budget.
  const long = Array.from({ length: 12 }, (_, i) => ({ ...ep(i), key: `api:GET /${"very-long-segment/".repeat(10)}${i}`, label: `GET /${"very-long-segment/".repeat(10)}${i}` }));
  const big = compactOf(FRAME, RANGE, summarize({ ...input(Array.from({ length: 12 }, (_, i) => item(i))), entities: { a: [], b: long, changes: long.map((e, i) => added(e, i)), last: null } }), PICK, []);
  assert.ok(bytes(big) <= COMPACT_MAX && big.entities.length < 5 && big.findings.length < 10, `${big.entities.length} entities, ${big.findings.length} flags, ${bytes(big)} bytes`);
});

// @req ARCH-38 SNAP-6
test("Copy as Markdown below complete says how much of the range is read in every section (Infra's entities too, from 2.15), never No change; complete, each section's change; nothing to copy without a summary", () => {
  const s = summarize(input([]));
  const below = markdownOf({ ...FRAME, readiness: "tier2", read: 40 }, s)!;
  assert.match(below, /^# /, "an export's \"History was still being read\" line is an export's alone");
  for (const t of ["Architecture", "Design", "Tests", "API", "Data", "Infra"]) assert.match(below, new RegExp(`^## ${t}: reading… 40%$`, "m"), t);
  assert.ok(!/^## (API|Data): No change$/m.test(below));
  assert.match(markdownOf(FRAME, s)!, /^## API: No change$/m);
  assert.equal(markdownOf(FRAME, null), null);
});

// @req ARCH-32
test("the compact answer: the top 10 flags by rank with their fids, +N more fetched with offset, the newest 20 release tags; within 3.6 KB however many flags or how long their paths", () => {
  const s = summarize(input(Array.from({ length: 60 }, (_, i) => item(i, i === 3 ? { class: "carried", blame: "bounded" } : {}))));
  const tags = Array.from({ length: 25 }, (_, i) => `v2.${i}.0`);
  const c = compactOf(FRAME, RANGE, s, PICK, tags);
  assert.ok(bytes(c) <= COMPACT_MAX, `${bytes(c)} bytes`);
  assert.ok(c.findings.length > 0 && c.findings.length <= 10);
  assert.deepEqual(c.findings.map((f) => f.fid), s.findings.slice(0, c.findings.length).map((f) => f.fid), "in rank order");
  assert.equal(c.more, `+${60 - c.findings.length} more: call again with offset=${c.findings.length}`);
  assert.deepEqual(c.releaseTags, { names: tags.slice(5).reverse().slice(0, 20), more: "+5 more" });
  assert.equal(c.releaseTags.names[0], "v2.24.0", "newest first");
  assert.equal(c.total, 60);
  // The next page from offset; the carried one is bounded: the hint says how to read earlier history.
  const next = compactOf(FRAME, RANGE, s, { ...PICK, offset: c.findings.length }, tags);
  assert.equal(next.findings[0]!.fid, s.findings[c.findings.length]!.fid);
  const last = compactOf(FRAME, RANGE, s, { ...PICK, offset: 55 }, tags);
  assert.deepEqual([last.findings.length, last.more], [5, null]);
  const carried = compactOf(FRAME, RANGE, s, { ...PICK, only: "carried" }, tags);
  assert.deepEqual(carried.findings.map((f) => f.fid), [item(3).fid]);
  assert.match(carried.hint!, /call again with flag=<its fid> to read earlier history/);
  assert.equal(c.hint, null, "no bounded flag shown");
  // No hint when reading earlier history would tell nothing (readsEarlier): a design proxy's search that stopped (its joins ran out, the
  // history read), a flag bounded at History's first commit, and a design proxy bounded at the fold's base (its blame is bisected over what is read).
  const only = (more: Partial<RangeItem>) => compactOf(FRAME, RANGE, summarize(input([item(1, { class: "carried", blame: "bounded", ...more })])), PICK, tags);
  assert.equal(only({ stopped: "joins", source: "proxy", confidence: "likely" }).hint, null, "stopped: joins");
  assert.equal(only({ horizon: true, progress: { k: 100, reading: false } }).hint, null, "horizon: true");
  assert.equal(only({ horizon: false, progress: { k: 10, reading: false }, source: "proxy", confidence: "likely" }).hint, null, "a design proxy at the fold's base");
  assert.match(only({ horizon: false, progress: { k: 10, reading: false } }).hint!, /flag=<its fid>/, "a stored flag at the fold's base");
  // focus by path or module; only by section, class or family.
  assert.deepEqual(compactOf(FRAME, RANGE, s, { ...PICK, focus: "src/deep/deep/deep/deep/deep/deep/a7.ts" }, tags).findings.map((f) => f.fid), [item(7).fid]);
  assert.equal(compactOf(FRAME, RANGE, s, { ...PICK, focus: "src/deep/" }, tags).total, 60);
  assert.equal(compactOf(FRAME, RANGE, s, { ...PICK, focus: "src/dee" }, tags).total, 0, "a module is a whole folder name");
  // A module flag's subject is the folder itself: a focus with or without its trailing slash names it, as flagsNamed does.
  const modules = summarize(input([item(1, { rule: "module-cycle", subjects: ["src/api", "src/store"] })]));
  assert.deepEqual(["src/api", "src/api/", "src/store/"].map((focus) => compactOf(FRAME, RANGE, modules, { ...PICK, focus }, tags).total), [1, 1, 1]);
  assert.equal(compactOf(FRAME, RANGE, s, { ...PICK, only: "design" }, tags).total, 0);
  assert.equal(compactOf(FRAME, RANGE, s, { ...PICK, only: "cycles" }, tags).total, 60);
  assert.deepEqual(releaseTags(["v1"]), { names: ["v1"], more: null });
  assert.equal(compactOf(FRAME, RANGE, summarize(input([item(1, { blame: "pending", commit: null })])), PICK, []).findings[0]!.mark, null, "blame pending: no commit, no mark");
  // Flags whose words run long: fewer than ten fit, the rest are counted.
  const long = summarize(input(Array.from({ length: 12 }, (_, i) => item(i, { subjects: [`src/${"very-deep-folder/".repeat(12)}a${i}.ts`, `src/${"very-deep-folder/".repeat(12)}b${i}.ts`] }))));
  const cut = compactOf(FRAME, RANGE, long, PICK, tags);
  assert.ok(cut.findings.length < 10 && bytes(cut) <= COMPACT_MAX, `${cut.findings.length} flags, ${bytes(cut)} bytes`);
  assert.equal(cut.more, `+${12 - cut.findings.length} more: call again with offset=${cut.findings.length}`);
  // The frames at their worst: limits.frameBuckets buckets of a 12-character SHA and four counts, each at its largest.
  const big = 99_999_999;
  const worst = { ...FRAME, range: RANGE, frames: { bucket: big, pos: Array(4000).fill(big), sha: Array(4000).fill("f".repeat(12)), held: Array(4000).fill(big), opened: Array(4000).fill(big), closed: Array(4000).fill(big), events: Array(4000).fill(big) } };
  assert.ok(bytes(worst) <= FRAMES_MAX, `${bytes(worst)} bytes`);
  // HEAD on a branch past B₀: the headline says its commits aren't counted.
  const ahead = compactOf({ ...FRAME, head: { ...FRAME.head, branch: "feat", aheadOfMain: 2 } }, RANGE, s, PICK, tags);
  assert.match(ahead.headline!, /\. 2 commits on feat are not counted; see wit_codebase$/);
  assert.match(compactOf({ ...FRAME, head: { ...FRAME.head, branch: null, aheadOfMain: 1 } }, RANGE, s, PICK, tags).headline!, /1 commit on HEAD are not counted/);
  // Before the fold reaches B: the sections holding the fold's state flags are unknown, every section's events too, no headline, no flags.
  // Tests holds events alone, so its A → B counts are Tier 0's; API's, Data's and Infra's entities are the fold's (2.14, 2.15).
  const t0 = compactOf({ ...FRAME, ready: false, readiness: "tier0", retry_after_s: 2 }, RANGE, s, PICK, tags);
  assert.deepEqual(t0.sections.map((x) => [x.id, x.a, x.b, x.events]), [["architecture", null, null, null], ["design", null, null, null], ["tests", 0, 0, null], ["api", null, null, null], ["data", null, null, null], ["infra", null, null, null]]);
  assert.deepEqual([t0.headline, t0.findings, t0.total, t0.regressions], [null, [], null, null]);
});

// @req ARCH-32 ARCH-38
test("the page's answer is the whole summary within 400 KB: past it, the lowest-ranked flags are cut from the list and their sections, then (2.14) the lowest-ranked entities, each counted", () => {
  const small = pageOf(FRAME, RANGE, summarize(input([item(1)])), ["v1", "v2"]);
  assert.deepEqual([small.cut, small.releaseTags, small.summary!.findings.length], [0, ["v2", "v1"], 1]);
  const huge = summarize(input(Array.from({ length: 4000 }, (_, i) => item(i))));
  const page = pageOf(FRAME, RANGE, huge, []);
  assert.ok(bytes(page) <= PAGE_MAX, `${bytes(page)} bytes`);
  assert.ok(page.cut > 0 && page.summary!.findings.length === 4000 - page.cut);
  assert.equal(page.summary!.sections.find((x) => x.id === "architecture")!.items.length, page.summary!.findings.length);
  assert.deepEqual(pageOf({ ...FRAME, ready: false, readiness: null }, NO_RANGE, null, []).summary, null);
  assert.equal(small.entitiesCut, 0);
  // 2.14: past it with every flag cut, the lowest-ranked entities are cut from the list and their sections, and counted.
  const cols = Array.from({ length: 6000 }, (_, i) => ({ eid: `c${i}`, kind: "column" as const, key: `db:sql:db.t${i}.${"long_column_name_".repeat(3)}${i}`, label: `t${i}.${"long_column_name_".repeat(3)}${i}`, source: null }));
  const commit = { sha: sha("c"), subject: "feat: many columns", attribution: { mark: "none", label: "no AI mark", basis: null } } as const;
  const wide = summarize({ ...input([item(1)]), entities: { a: [], b: cols, changes: cols.map((e, i) => ({ ...e, class: "added" as const, pos: i, commit, was: null })), last: commit } });
  const p2 = pageOf(FRAME, RANGE, wide, []);
  assert.ok(bytes(p2) <= PAGE_MAX, `${bytes(p2)} bytes`);
  assert.ok(p2.entitiesCut > 0 && p2.summary!.entities.length === 6000 - p2.entitiesCut, `${p2.entitiesCut} cut`);
  assert.deepEqual(p2.summary!.sections.find((x) => x.id === "data")!.entities, p2.summary!.entities, "the section lists what the list keeps");
  assert.deepEqual(p2.summary!.entities.map((e) => e.key), wide.entities.slice(0, p2.summary!.entities.length).map((e) => e.key), "the highest-ranked kept");
});

// @req ARCH-32 DEF-3
test("a not-ready answer has a ready one's shape for every reason: each path of wit_evolution's metrics map is present (null leaves, empty lists)", () => {
  const metrics = tool("wit_evolution").metrics!;
  assert.ok(Object.keys(metrics).length >= 5);
  for (const reason of [...REASONS, null]) {
    const frame: Frame = { ...FRAME, ready: false, reason, retry_after_s: reason ? null : 2, readiness: null, head: NO_HEAD };
    const c = compactOf(frame, NO_RANGE, null, PICK, []);
    for (const path of Object.keys(metrics)) assert.ok(at(c, path), `${reason}: ${path}`);
    // The keys a ready answer has, and nothing in place of them.
    assert.deepEqual(Object.keys(c).sort(), Object.keys(compactOf(FRAME, RANGE, summarize(input([item(1)])), PICK, [])).sort(), String(reason));
    assert.deepEqual([c.findings, c.sections, c.coverage.lines.a, c.regressions, c.range.from, c.head.sha], [[], [], null, null, null, null]);
  }
  assert.ok(REASONS.includes("fill_failed:git_missing") && REASONS.includes("empty_range"));
});

// @req ARCH-32 DISC-6
test("each History tool's schema, pinned: from, to and at carry the ref grammar; detail, only, flag and offset their forms; the authors tool takes at most 200 SHAs, over HTTP only", () => {
  const ref = (what: string) => ({ type: "string", pattern: REF_PATTERN, description: `${what}: a commit (SHA, tag, release or HEAD), not a date.` });
  const range = { project: PROJECT_PROP, from: ref("The range's start, A"), to: ref("The range's end, B (default B₀, where HEAD left the main branch)") };
  assert.deepEqual(tool("wit_evolution").inputSchema, {
    type: "object",
    properties: {
      ...range,
      at: ref("A commit in [from, to] to read the flags held at (default to)"),
      focus: { type: "string", maxLength: 300, description: "Only flags in this path or module; or only entities under api:, db: or ci:, or a key such as api:GET /users, db:<namespace>.<table> or ci:<infra file>, which names no flag." },
      detail: { type: "string", enum: ["compact", "teaser", "state", "version"], description: "compact (default), teaser, state or version." },
      flag: { type: "string", pattern: "^[0-9a-z]{1,32}$", description: "A flag's fid: read its earlier history when it was there before the range." },
      only: { type: "string", enum: ONLY, description: "Only this section, class or family." },
      offset: { type: "integer", minimum: 0, description: "Skip this many flags (from a previous answer's more)." },
    },
  });
  assert.deepEqual(tool("wit_evolution_page").inputSchema, {
    type: "object",
    properties: { ...range, at: ref("A commit in [from, to]"), focus: { type: "string", maxLength: 300, description: "The path or module in view." }, detail: { type: "string", enum: ["page", "markdown", "map", "seesoft", "multiples"], description: "page (default), markdown, map: the Map at `at` (each file's change in (from, at], the range's files HEAD doesn't have, the flags held at `at` and those fixed, the import edges, and the range's endpoints, tables and columns with their change in (from, at], and the entity graphs at `at`: tables and their foreign keys, endpoint → module → table, and Layers by role), seesoft (needs focus) or multiples." } },
  });
  assert.deepEqual(tool("wit_evolution_frames").inputSchema, { type: "object", properties: range });
  assert.deepEqual(tool("wit_evolution_authors").inputSchema, { type: "object", properties: { project: PROJECT_PROP, shas: { type: "string", maxLength: 13_000, description: "Comma-separated commit SHAs (at most 200)." } }, required: ["shas"] });
  // only: the sections, the classes and the families flags have (summary.ts's tables, so a new one is listed by itself).
  assert.deepEqual(ONLY, ["architecture", "design", "tests", "api", "data", "infra", "introduced", "reintroduced", "worse", "carried", "fixed", "cycles", "coupling", "complexity", "solid", "solid-l", "solid-i", "tdd"], "2.14 adds SOLID's L and I");
  // The contract the description pins: echo the range's SHAs; a missing mark isn't human authorship; the ref forms.
  const d = tool("wit_evolution").description;
  for (const words of ["Pass the range's from and to SHAs it echoes to follow-up calls", "a missing AI mark is not proof of human authorship", REF_FORMS]) assert.ok(d.includes(words), words);
  // Where each is served: _page and _frames to the page alone, authors over HTTP alone; none is a write.
  assert.deepEqual(["wit_evolution", "wit_evolution_page", "wit_evolution_frames", "wit_evolution_authors"].map((n) => [tool(n).mcp, tool(n).app, tool(n).write]), [[undefined, undefined, undefined], [false, true, undefined], [false, true, undefined], [false, undefined, undefined]]);
  // Lazy: listed once in nav.js, read by no view's own fetch, and outside PERF-5's kept answers.
  assert.deepEqual(LAZY_TOOLS, ["wit_evolution", ...TOOLS.filter((t) => t.app).map((t) => t.name)]);
  for (const v of VIEWS) for (const t of LAZY_TOOLS) assert.ok(!v.tools.includes(t), `${v.key} reads ${t}`);
  for (const t of [...LAZY_TOOLS, "wit_evolution_authors"]) assert.ok(!SLOW_TOOLS.includes(t) && !WARM_INPUTS.some(([n]) => n === t), t);
  // The authors tool's SHAs.
  assert.deepEqual(shasOf("abcdef1, ABCDEF1234"), ["abcdef1", "ABCDEF1234"]);
  for (const bad of [undefined, "", "abc", "abcdef1,xyz1234", "abcdef1;rm", Array.from({ length: AUTHORS_MAX + 1 }, () => "abcdef1").join(",")]) assert.throws(() => shasOf(bad), (e: Error) => /^Invalid: shas is a comma-separated list of 1 to 200/.test(e.message), String(bad));
});

// ---------------------------------------------------------------- over the real fill

// @req ARCH-32 DATA-15
test("readiness from the fold: tier0 below it, tier2 once it has folded past A, complete once it reaches B; a range starting below the fold's base stays tier0", async () => {
  const { dir } = buildCached(releases);
  const db = await prepared(dir);
  assert.equal(readiness(db, { from: 11, to: 21 }), "tier0");
  foldAll(db, dir, 11, 15);
  assert.deepEqual([readiness(db, { from: 11, to: 21 }), readiness(db, { from: 12, to: 14 }), readiness(db, { from: 15, to: 16 })], ["tier2", "complete", "tier0"], "(15, 16] is past what it folded");
  foldAll(db, dir, 11, 21);
  assert.deepEqual([readiness(db, { from: 11, to: 21 }), readiness(db, { from: 5, to: 21 })], ["complete", null], "below the base: its blobs outside the default range unsized, below tier0");
  setMeta(db, FOLDED, "25");
  setMeta(db, FOLD_BASE, "0");
  assert.equal(readiness(db, { from: 0, to: 24 }), "complete");
});

/** A seed's project, its store in memory and its history.db under the test home, as a session reads it: answer() over its root. */
function seedProject(dir: string) {
  const p = project(dir, { db: ":memory:" });
  return { p, ask: (name: string, args: Record<string, unknown> = {}) => answer(name, args, { root: dir, sdlcMinMs: 0 }) as Record<string, any> };
}

// @req ARCH-32 PRIV-8 SNAP-6 ARCH-38
test("on the releases seed: before History holds anything an answer is not ready with the ready shape, and records intent once; filled, the compact answer is v2.11's range with the oracle's flags, within budget, and the page, Markdown, frames, state and version answers are within theirs; no author is named but by the HTTP-only authors tool", async () => {
  const { dir, shas } = buildCached(releases);
  rmHistory(dir);
  const { p, ask } = seedProject(dir);
  const cold = ask("wit_evolution") as Compact;
  assert.deepEqual([cold.ready, cold.reason, cold.retry_after_s, cold.readiness, cold.findings, cold.range], [false, "rebuilding", 2, null, [], NO_RANGE]);
  assert.deepEqual([ask("wit_evolution_page", { detail: "markdown" }).markdown, ask("wit_evolution_frames").frames], [null, null], "nothing to show yet");
  ask("wit_evolution");
  assert.deepEqual(requests(dir), [{ kind: "intent", payload: '{"repo":true}' }], "one intent, however often it is asked");
  ask("wit_evolution", { detail: "teaser" });
  ask("wit_evolution", { detail: "version" });
  assert.equal(requests(dir).length, 1, "a teaser and a version probe record nothing");
  await historyFill(dir);
  closeHistories();
  const c = ask("wit_evolution") as Compact;
  const truth = truthRange(releases);
  assert.deepEqual([c.ready, c.reason, c.retry_after_s, c.readiness], [true, null, null, "complete"]);
  assert.deepEqual([c.range.from!.sha, c.range.from!.tag, c.range.to!.sha, c.range.to!.tag, c.range.rule, c.range.n, c.range.label], [shas[truth.from], "v2.10.1", shas[truth.to], "v2.11.1", 2, 10, truth.label]);
  assert.deepEqual(c.head, { sha: shas.c24, refsHash: c.head.refsHash, branch: "main", aheadOfMain: 0 });
  assert.match(c.head.refsHash!, /^[0-9a-f]{16,}$/);
  assert.deepEqual(c.releaseTags, { names: ["v2.11.1", "v2.11.0", "v2.10.1", "v2.10.0", "v2.0.0"], more: null });
  // The oracle's flags, in its order: the billing cycle, the four no-test events, then the api cycle (bounded: it is older than A).
  const oracle = rangeTruth(releases, truth.from, truth.to, { folded: truth.from });
  assert.deepEqual(c.findings.map((f) => f.class), oracle.order.flat().map((id) => oracle.findings.find((f) => f.id === id)!.class));
  assert.match(c.findings[0]!.story, new RegExp(`^a cycle between src/billing/invoice\\.ts and src/billing/tax\\.ts introduced in ${shas.c13!.slice(0, 7)}`));
  assert.match(c.findings.at(-1)!.story, new RegExp(`introduced at or before ${shas.c11!.slice(0, 7)}$`));
  assert.ok(c.hint && c.findings.every((f) => /^([0-9a-f]{16}|s\d+)$/.test(f.fid)));
  assert.equal(c.regressions, 5);
  assert.ok(bytes(c) <= COMPACT_MAX);
  assert.match(c.headline!, /^v2\.10\.1 → v2\.11\.1: 5 more flags than were fixed; a cycle between src\/billing/);
  // Complete, with the repo's intent set: asking again records nothing (0 rows), and is kept.
  const before = requests(dir).length;
  const n = computed();
  assert.deepEqual(ask("wit_evolution"), c);
  assert.deepEqual([requests(dir).length - before, computed() - n], [0, 0]);
  // A named range, by release and by SHA; a bad one is refused naming the forms.
  const named = ask("wit_evolution", { from: "v2.10.0", to: shas.c11 }) as Compact;
  assert.deepEqual([named.range.from!.tag, named.range.to!.tag, named.range.rule, named.range.label, named.readiness, named.retry_after_s], ["v2.10.0", "v2.10.1", null, "v2.10.0 → v2.10.1 (3 commits)", null, 2], "below the fold: not read yet");
  assert.deepEqual(requests(dir).at(-1), { kind: "intent", payload: JSON.stringify({ range: { from: shas.c08, to: shas.c11 }, repo: true }) });
  // Its intent folds backward from the default range's A until the fold's base is at or below v2.10.0.
  await historyFill(dir);
  const filled = ask("wit_evolution", { from: "v2.10.0", to: shas.c11 }) as Compact;
  assert.deepEqual([filled.readiness, filled.findings.map((f) => f.class)], ["complete", ["introduced", "carried"]], "c09's no-test event, and the api cycle from c05");
  assert.throws(() => ask("wit_evolution", { from: "2026-01-01" }), (e: Error) => e.message === `Invalid: from: ${REF_FORMS}`);
  assert.throws(() => ask("wit_evolution", { detail: "all" }), /^Error: Invalid: detail is one of compact, teaser, state, version$/);
  assert.equal((ask("wit_evolution", { from: "v2.11.1", to: "v2.10.1" }) as Compact).reason, "empty_range");
  assert.equal((ask("wit_evolution", { from: "abcdef1234" }) as Compact).range.notice, "Commit abcdef1 isn't in this clone");
  // The state at a commit, the version probe.
  const state = ask("wit_evolution", { detail: "state", at: shas.c14 }) as Record<string, any>;
  assert.deepEqual(state.held.map((f: any) => [...f.subjects].sort().join(",")).sort(), ["src/api/auth.ts,src/api/handler.ts", "src/billing/invoice.ts,src/billing/tax.ts"]);
  // focus and only narrow the state as they do the compact answer's flags.
  const narrowed = (args: Record<string, unknown>) => (ask("wit_evolution", { detail: "state", at: shas.c14, ...args }).held as any[]).map((f) => [...f.subjects].sort().join(","));
  assert.deepEqual(narrowed({ focus: "src/api" }), ["src/api/auth.ts,src/api/handler.ts"]);
  assert.deepEqual(narrowed({ focus: "src/billing/tax.ts" }), ["src/billing/invoice.ts,src/billing/tax.ts"]);
  assert.deepEqual([narrowed({ only: "architecture" }).length, narrowed({ only: "cycles" }).length, narrowed({ only: "design" }), narrowed({ only: "fixed" })], [2, 2, [], []]);
  // The Map at c14 (ARCH-29): the files changed in (A, c14], no file HEAD lacks, the flags held at c14 with their blame (the api cycle's exact: the named range's fold read below it), source and mark; app-only, like the page.
  const map = ask("wit_evolution_page", { detail: "map", at: shas.c14 });
  assert.deepEqual(map.map.changes.map((x: { path: string; change: string }) => `${x.change} ${x.path}`), ["later db/3_drop_name.sql", "later db/4_amount.sql", "modified openapi.yaml", "modified src/billing/invoice.ts", "modified src/billing/tax.ts", "modified src/server/app.ts", "modified test/billing-tax.test.ts", "modified test/server-app.test.ts"]);
  assert.deepEqual([map.map.extra, map.map.fixed, map.range], [[], [], { ...c.range, at: shas.c14 }]);
  // Each commit once, in map.commits, each flag's its index there (PERF-8's 400 KB on the large sim); the page reads it back (frames.js).
  const told = (map.map.flags as (Omit<RangeItem, "commit"> & { commit: number | null })[]).map((f) => [f.class, f.family, f.blame, f.source, f.confidence, f.commit === null ? null : map.map.commits[f.commit].attribution.label].join(" ")).sort();
  assert.deepEqual(told, ["carried cycles exact observed certain no AI mark", "introduced cycles exact observed certain no AI mark", "introduced tdd exact proxy likely no AI mark"]);
  assert.deepEqual(map.map.edges.filter((e: [string, string, boolean]) => e[0].startsWith("src/billing")), [["src/billing/invoice.ts", "src/billing/tax.ts", true], ["src/billing/tax.ts", "src/billing/invoice.ts", true]], "the billing cycle's edges, there at c14");
  assert.equal(TOOLS.find((t) => t.name === "wit_evolution_page")!.mcp, false);
  const version = ask("wit_evolution", { detail: "version" });
  assert.ok(bytes(version) < VERSION_MAX);
  assert.deepEqual([version.ready, version.range, version.folded_pos], [true, { from: shas[truth.from], to: shas[truth.to] }, 24]);
  // The page: the whole summary; Markdown; the frames, one per commit.
  const page = ask("wit_evolution_page");
  assert.ok(bytes(page) <= PAGE_MAX);
  assert.equal(page.summary.findings.length, 6);
  // API and Data as entities (ARCH-38): v2.11's endpoints added (POST /invoices in the code and in OpenAPI, one endpoint), its column dropped and renamed, from the fold's entity spans.
  const sec = (id: string) => page.summary.sections.find((x: { id: string }) => x.id === id);
  assert.deepEqual([sec("api").a, sec("api").b, sec("api").change, sec("data").a, sec("data").b, sec("data").events], [1, 3, "1 → 3", 2, 2, 1]);
  assert.deepEqual(sec("api").entities.map((e: { story: string }) => e.story), [`endpoint POST /invoices added in ${shas.c12!.slice(0, 7)} (code and OpenAPI)`, `endpoint GET /invoices/:id added in ${shas.c16!.slice(0, 7)}`]);
  assert.deepEqual(sec("data").entities.map((e: { key: string; story: string }) => [e.key, e.story]), [
    ["db:sql:db.customers.name", `column customers.name removed in ${shas.c16!.slice(0, 7)}: a Data event, by db/3_drop_name.sql`],
    ["db:sql:db.invoices.amount", `column invoices.amount renamed from total in ${shas.c20!.slice(0, 7)}`],
  ]);
  assert.deepEqual([sec("data").last.sha, sec("data").files.map((f: { path: string }) => f.path), sec("api").files.map((f: { path: string }) => f.path)], [shas.c20, ["db/3_drop_name.sql", "db/4_amount.sql"], ["openapi.yaml"]]);
  assert.deepEqual(c.sections.filter((x) => x.id === "api" || x.id === "data").map((x) => [x.id, x.a, x.b, x.events]), [["api", 1, 3, 0], ["data", 2, 2, 1]], "the compact answer counts them too");
  assert.deepEqual([c.entities.map((e) => e.key), c.entityTotal, c.read], [["api:POST /invoices", "api:GET /invoices/:id", "db:sql:db.customers.name", "db:sql:db.invoices.amount"], 4, 100], "and lists them, the range read");
  assert.deepEqual((ask("wit_evolution", { focus: "db:" }) as Compact).entities.map((e) => e.class), ["removed", "changed"], "focus db: over MCP");
  assert.deepEqual((ask("wit_evolution", { focus: "api:POST /invoices" }) as Compact).entities.map((e) => e.story), [`endpoint POST /invoices added in ${shas.c12!.slice(0, 7)} (code and OpenAPI)`]);
  const md = ask("wit_evolution_page", { detail: "markdown" });
  assert.match(md.markdown, /^# What v2\.11 shipped/);
  const frames = ask("wit_evolution_frames");
  assert.ok(bytes(frames) <= FRAMES_MAX);
  assert.deepEqual([frames.frames.bucket, frames.frames.pos.length, frames.frames.sha[0]], [1, 10, shas.c12!.slice(0, 12)]);
  // PRIV-8: no answer but the authors tool's names anyone; the seed's commits are Ada's.
  for (const a of [c, page, md, frames, state]) assert.ok(!/\bAda\b|ada@example/.test(JSON.stringify(a)), "no author");
  assert.deepEqual(ask("wit_evolution_authors", { shas: `${shas.c13!.slice(0, 7)},${shas.c14}` }), { authors: { [shas.c13!.slice(0, 7)]: "Ada", [shas.c14!]: "Ada" } });
  assert.deepEqual(ask("wit_evolution_authors", { shas: "0000000" }), { authors: { "0000000": null } });
  void p;
});

// @req ARCH-32
test("a flag's earlier history: flag=<fid> of a bounded flag, or a focus naming it, records one priority request, and the backward fold that answers it, in process, makes the kept answer stale and its blame exact", async () => {
  const { dir, shas } = buildCached(releases);
  rmHistory(dir);
  const { ask } = seedProject(dir);
  ask("wit_evolution");
  await historyFill(dir);
  closeHistories();
  const c = ask("wit_evolution") as Compact;
  const api = c.findings.at(-1)!;
  assert.match(api.story, /at or before/);
  // A focus naming a bounded flag asks for its history as flag= does; one naming only exact flags, or a folder, asks nothing.
  const priority = () => requests(dir).filter((r) => r.kind === "priority");
  ask("wit_evolution", { focus: "src/billing/tax.ts" });
  ask("wit_evolution", { focus: "src/api" });
  assert.deepEqual(priority(), []);
  ask("wit_evolution", { focus: "src/api/auth.ts" });
  assert.deepEqual(priority(), [{ kind: "priority", payload: JSON.stringify({ flag: api.fid, source: "mcp" }) }]);
  ask("wit_evolution", { flag: api.fid });
  ask("wit_evolution", { flag: api.fid });
  assert.deepEqual(requests(dir).filter((r) => r.kind === "priority"), [{ kind: "priority", payload: JSON.stringify({ flag: api.fid, source: "mcp" }) }]);
  ask("wit_evolution");
  const n = computed();
  ask("wit_evolution");
  assert.equal(computed(), n, "kept");
  await historyFill(dir);
  const after = ask("wit_evolution") as Compact;
  assert.equal(computed(), n + 1, "the fold wrote history.db: worked out again");
  assert.match(after.findings.find((f) => f.fid === api.fid)!.story, new RegExp(`introduced in ${shas.c05!.slice(0, 7)}$`));
  assert.equal(after.hint, null);
  // A range intent whose start History doesn't hold folds nothing backward.
  const h = openHistory(dir)!;
  const base = h.db.prepare("select value from meta where key = ?").get(FOLD_BASE);
  h.db.prepare("insert into history_requests (kind, payload, at) values ('intent', ?, 1)").run(JSON.stringify({ range: { from: "0".repeat(40), to: shas.c11 } }));
  h.db.close();
  await historyFill(dir);
  const again = openHistory(dir)!;
  assert.deepEqual(again.db.prepare("select value from meta where key = ?").get(FOLD_BASE), base);
  again.db.close();
  // Exact now: asking for its history again records nothing.
  ask("wit_evolution", { flag: api.fid });
  assert.equal(requests(dir).filter((r) => r.kind === "priority").length, 0);
});

// ---------------------------------------------------------------- MCP insight tasks

const tools = (root: string) => ({ call: (name: string, args: Record<string, unknown>) => answer(name, { ...args }, { root, sdlcMinMs: 0 }) });
/** A scripted MCP session: each call's result, its bytes, and how many calls. */
async function session(root: string, calls: Record<string, unknown>[]) {
  const out: { data: Compact; bytes: number }[] = [];
  for (const [i, args] of calls.entries()) {
    const r = (await handle({ jsonrpc: "2.0", id: i + 1, method: "tools/call", params: { name: "wit_evolution", arguments: args } }, tools(root))) as any;
    assert.ok(!r.result.isError, r.result.content[0].text);
    out.push({ data: r.result.structuredContent, bytes: bytes(r) });
  }
  return out;
}
async function filling<T>(fn: () => Promise<T>): Promise<T> {
  const was = process.env.WIT_HISTORY_FILL;
  process.env.WIT_HISTORY_FILL = "complete";
  try {
    return await fn();
  } finally {
    process.env.WIT_HISTORY_FILL = was;
    closeHistories();
  }
}

/**
 * One insight task as an MCP client does it: the first call, then each call its answer names (every
 * bounded flag's `flag=<fid>` from the hint, and `offset` while there are more) until none is left.
 */
async function task(root: string, first: Record<string, unknown>) {
  const calls = await session(root, [first]);
  const asked = new Set<string>();
  for (let last = calls[0]!.data; ; last = calls.at(-1)!.data) {
    const bounded = last.hint ? last.findings.filter((f) => /at or before/.test(f.story) && !asked.has(f.fid)).map((f) => f.fid) : [];
    const next = [...bounded.map((fid) => ({ ...first, flag: fid })), ...(last.more ? [{ ...first, offset: last.offset + last.findings.length }] : [])];
    if (!next.length) return calls;
    for (const fid of bounded) asked.add(fid);
    calls.push(...(await session(root, next)));
  }
}
/** The classes of the flags a task's last answer lists, sorted, against the oracle's for its range. */
const classesOf = (c: Compact) => c.findings.map((f) => f.class).sort();
const truthClasses = (s: Scenario) => {
  const t = truthRange(s);
  return rangeTruth(s, t.from, t.to).findings.map((f) => f.class).sort();
};

/** range-rule3 with HEAD on a feature branch two commits past main's tip, its own cycle on it. */
const featureBranch = (() => {
  const at = rangeRule3.steps.at(-1)!.at;
  return scenario({
    ...rangeRule3,
    name: "range-rule3-feature",
    head: "feat/x",
    steps: [
      ...rangeRule3.steps,
      { id: "f1", at: at + HOUR, msg: "feat: x", branch: "feat/x", files: { "src/x/a.ts": ts("xa", ["./b.ts"]), "src/x/b.ts": ts("xb", ["./a.ts"]) }, introduces: [cycle("k-x", "src/x/a.ts", "src/x/b.ts")] },
      { id: "f2", at: at + 2 * HOUR, msg: "feat: y", branch: "feat/x", files: { "src/x/c.ts": ts("xc") } },
    ],
  });
})();

// @req ARCH-32
test("MCP insight tasks from {}: cold with no server, no release tags, a feature-branch HEAD, and blame bounded then exact, each in its call count and byte budget with the lifecycle's truth; tools/list offers none of _page, _frames or the authors tool", async () => {
  const list = (handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { call: () => null }) as any).result.tools.map((t: any) => t.name);
  assert.ok(list.includes("wit_evolution"));
  for (const n of ["wit_evolution_page", "wit_evolution_frames", "wit_evolution_authors"]) assert.ok(!list.includes(n), n);
  await filling(async () => {
    // Cold, no server: the first call fills in process and answers complete within 8 KB; its one bounded flag takes one more call, which answers exact.
    const { dir, shas } = buildCached(releases);
    rmHistory(dir);
    const cold = await task(dir, {});
    assert.equal(cold.length, 2, "the answer, then its bounded flag's earlier history");
    assert.deepEqual([cold[0]!.data.ready, cold[0]!.data.readiness, cold[0]!.data.range.to!.tag, cold[0]!.data.more], [true, "complete", "v2.11.1", null]);
    const api = cold[0]!.data.findings.at(-1)!;
    assert.deepEqual([cold[1]!.data.hint, cold[1]!.data.findings.find((f) => f.fid === api.fid)!.story.endsWith(`introduced in ${shas.c05!.slice(0, 7)}`)], [null, true], "bounded then exact");
    assert.deepEqual(classesOf(cold[1]!.data), truthClasses(releases));
    for (const c of cold) assert.ok(c.bytes <= 8 * 1024, `${c.bytes} bytes`);
    // Three compact calls stay under the tuner's MCP tip (an MCP tool averaging over 10 KB a call).
    const name = "mcp__plugin_wit_wit__wit_evolution";
    const calls = await session(dir, [{}, { detail: "compact" }, { offset: 0 }]);
    assert.deepEqual(buildTips(calls.map((c) => ({ e: "tool", t: name, b: c.bytes }))).filter((t) => t.includes(name) && t.includes("per call")), []);
    // No release tags: rule 3, the last commits, the oracle's classes; its carried layer break from c00 is bounded, then exact.
    const r3 = buildCached(rangeRule3);
    rmHistory(r3.dir);
    const recent = await task(r3.dir, {});
    const t3 = truthRange(rangeRule3);
    assert.equal(recent.length, 2);
    assert.deepEqual([recent[0]!.data.range.rule, recent[0]!.data.range.from!.sha, recent[0]!.data.range.label], [3, r3.shas[t3.from], t3.label]);
    assert.deepEqual(classesOf(recent[0]!.data), truthClasses(rangeRule3));
    assert.equal(recent[1]!.data.hint, null);
    for (const c of recent) assert.ok(c.bytes <= 8 * 1024);
    // A feature branch checked out: B₀ is where it left main; its commits are named, not counted, so its cycle isn't listed.
    const f = buildCached(featureBranch);
    rmHistory(f.dir);
    const feat = await task(f.dir, {});
    const tf = truthRange(featureBranch);
    assert.equal(feat.length, 2);
    assert.deepEqual(feat[0]!.data.head, { sha: f.shas[tf.to], refsHash: feat[0]!.data.head.refsHash, branch: "feat/x", aheadOfMain: 2 });
    assert.deepEqual([feat[0]!.data.range.to!.sha, tf.to], [f.shas.c59, "c59"]);
    assert.match(feat[0]!.data.headline!, /2 commits on feat\/x are not counted; see wit_codebase$/);
    assert.deepEqual(classesOf(feat[1]!.data), truthClasses(featureBranch));
    assert.deepEqual(truthClasses(featureBranch), truthClasses(rangeRule3), "the branch's own cycle is not counted");
    for (const c of feat) assert.ok(c.bytes <= 8 * 1024);
  });
});

/** Removes a seed's history.db (a cached seed is shared by the tests in this file): the next read starts cold. */
function rmHistory(root: string) {
  closeHistories();
  const path = historyPath(root)!;
  for (const f of [path, `${path}-wal`, `${path}-shm`]) rmSyncQuiet(f);
}
const rmSyncQuiet = (f: string) => rmSync(f, { force: true });

// @req ARCH-32 ARCH-27
test("a range's summary input from history.db and the store: API, Data and Infra files added, modified, renamed and removed in it, each by its commit; coverage as of the reports at or before each end, and over the source it changed", async () => {
  const r = new Repo();
  const T = Date.UTC(2026, 6, 1);
  const c0 = r.commit("feat: start", { "src/a.ts": "export const a = 0;\n", "openapi.yaml": "openapi: 3.0.0\n", "Dockerfile": "FROM node\n", "db/migrations/001.sql": "create table t (x int);\n" }, T);
  const c1 = r.commit("feat: api", { "openapi.yaml": "openapi: 3.1.0\n", "src/a.ts": "export const a = 1;\n" }, T + HOUR);
  r.git("mv", "db/migrations/001.sql", "db/migrations/001_init.sql");
  r.git("rm", "-q", "Dockerfile");
  const c2 = r.commit("chore: tidy", { ".github/workflows/ci.yml": "on: push\n" }, T + 2 * HOUR);
  const h = await prepared(r.root);
  const store = openStoreFor(r.root);
  // Coverage reports mapped to c0 (50%) and c2 (75% overall; src/a.ts 80%).
  const report = (name: string, sha: string, rows: [string, number, number][], at = T) => {
    store.prepare("insert into test_reports (path, hash, at, kind) values (?, 'abcdef0123456789', ?, 'coverage')").run(name, at);
    store.prepare("insert into report_commits (report, sha, mapped_sha) values (?, ?, ?)").run(`${name}@abcdef012345`, sha, sha);
    for (const [file, total, hit] of rows) store.prepare("insert into coverage_files (report, file, lines_total, lines_hit, at) values (?, ?, ?, ?, ?)").run(`${name}@abcdef012345`, file, total, hit, T);
  };
  report("cov0.info", c0, [["src/a.ts", 10, 5]]);
  report("cov2.info", c2, [["src/a.ts", 10, 8], ["src/b.ts", 10, 7]]);
  report("elsewhere.info", "f".repeat(40), [["src/a.ts", 10, 1]]);
  report("cov2-older.info", c2, [["src/a.ts", 10, 0]], T - HOUR); // the same commit's older report: the newer one counts
  const pos = (sha: string) => (h.prepare("select pos from commits_pos where sha = ?").get(sha) as { pos: number }).pos;
  foldAll(h, r.root, pos(c0), pos(c2));
  const input = summaryInputOf({ history: h, store, root: r.root }, { from: { pos: pos(c0), tag: null }, to: { pos: pos(c2), tag: "v1" }, rule: null, n: 2 }, { reading: false, folded: true });
  assert.deepEqual(input.range, { from: { sha: c0, tag: null }, to: { sha: c2, tag: "v1" }, rule: null, n: 2 });
  assert.deepEqual(input.commits.map((c) => c.sha), [c1, c2]);
  assert.deepEqual(input.files.changed.map((f) => [f.change, f.path, f.sha]), [
    ["modified", "openapi.yaml", c1],
    ["added", ".github/workflows/ci.yml", c2],
    ["removed", "Dockerfile", c2],
    ["renamed", "db/migrations/001_init.sql", c2],
  ]);
  assert.ok(input.files.a.includes("Dockerfile") && !input.files.b.includes("Dockerfile") && input.files.b.includes(".github/workflows/ci.yml"));
  assert.deepEqual(input.coverage, { lines: { a: { value: 50, sha: c0, before: 0 }, b: { value: 75, sha: c2, before: 0 } }, changedCode: { value: 80, sha: c2, before: 0 } });
  // At c1, the newest report at or before it is c0's, one commit back; none before c0; not folded, no flags.
  const mid = summaryInputOf({ history: h, store, root: r.root }, { from: { pos: pos(c0), tag: null }, to: { pos: pos(c1), tag: null }, rule: null, n: 1 }, { reading: false, folded: false });
  assert.deepEqual([mid.coverage.lines.b, mid.coverage.changedCode, mid.findings], [{ value: 50, sha: c0, before: 1 }, { value: 50, sha: c0, before: 1 }, []]);
  const none = summaryInputOf({ history: h, store: openStoreFor("/nowhere"), root: r.root }, { from: { pos: pos(c0), tag: null }, to: { pos: pos(c1), tag: null }, rule: null, n: 1 }, { reading: false, folded: false });
  assert.deepEqual(none.coverage, { lines: { a: null, b: null }, changedCode: null });
  const untouched = summaryInputOf({ history: h, store, root: r.root }, { from: { pos: pos(c2), tag: null }, to: { pos: pos(c2), tag: null }, rule: null, n: 0 }, { reading: false, folded: false });
  assert.deepEqual([untouched.files.changed, untouched.coverage.changedCode], [[], null], "no source changed: no changed-code figure");
  // A report whose files are none of the changed source: not measured.
  store.prepare("delete from coverage_files where file = 'src/a.ts'").run();
  assert.equal(summaryInputOf({ history: h, store, root: r.root }, { from: { pos: pos(c0), tag: null }, to: { pos: pos(c2), tag: null }, rule: null, n: 2 }, { reading: false, folded: false }).coverage.changedCode, null);
});
const openStoreFor = (_root: string) => openStore(":memory:");

// @req ARCH-32
test("a tool's input is checked before anything is read: focus, only, offset and flag each refused naming what they take", () => {
  const q = (input: Record<string, unknown>) => queryOf(input, ["compact", "state"]);
  assert.deepEqual(q({}), { from: null, to: null, at: null, focus: null, only: null, offset: 0, flag: null, detail: "compact" });
  assert.deepEqual(q({ focus: "src/api", only: "fixed", offset: "10", flag: "s12", detail: "state", from: "v2.10" }), { from: "v2.10", to: null, at: null, focus: "src/api", only: "fixed", offset: 10, flag: "s12", detail: "state" });
  const refused = (input: Record<string, unknown>, text: RegExp) => assert.throws(() => q(input), (e: Error) => text.test(e.message), JSON.stringify(input));
  refused({ focus: "a\nb" }, /^Invalid: focus is a path or module of at most 300 characters$/);
  refused({ focus: 3 }, /^Invalid: focus is a path/);
  refused({ focus: "x".repeat(301) }, /^Invalid: focus/);
  refused({ only: "everything" }, /^Invalid: only is one of architecture, design, tests, api, data, infra, introduced,/);
  for (const offset of [-1, 1.5, "x", 100_001]) refused({ offset }, /^Invalid: offset is a whole number from 0/);
  refused({ flag: "S-1" }, /^Invalid: flag is a finding's fid/);
  refused({ detail: 2 }, /^Invalid: detail is one of compact, state$/);
});

// @req ARCH-32
test("every reason a history.db gives: needs a newer Wit, git too old, a fill that failed three times, an empty repo, a single commit, a range with no commits, a git read that fails, still being read", async () => {
  const ask = (root: string, args: Record<string, unknown> = {}) => answer("wit_evolution", args, { root, sdlcMinMs: 0 }) as Compact;
  const fresh = (n: number) => {
    const r = new Repo();
    for (let i = 0; i < n; i++) r.commit(`feat: ${i}`, { [`src/m${i}.ts`]: `export const v = ${i};\n` }, Date.UTC(2026, 6, 1) + i * HOUR);
    // The root as Wit names it (its checkout, the temp folder's real path): History's file is named by it.
    return Object.assign(r, { root: project(r.root, { db: ":memory:" }).root });
  };
  const why = (c: Compact) => [c.ready, c.reason, c.retry_after_s];
  // Empty and single-commit repos, once History has read them.
  const empty = fresh(0);
  await historyFill(empty.root);
  closeHistories();
  assert.deepEqual(why(ask(empty.root)), [false, "empty_repo", null]);
  const single = fresh(1);
  await historyFill(single.root);
  closeHistories();
  assert.deepEqual(why(ask(single.root)), [false, "single_commit", null]);
  // A newer Wit wrote it: nothing is asked of it.
  const newer = fresh(3);
  openHistory(newer.root, { filler: true }).db.exec("pragma user_version = 99");
  closeHistories();
  const n = ask(newer.root);
  assert.deepEqual(why(n), [false, "needs_newer_wit", null]);
  // Failures beside it: git too old at once; any other class after three.
  const failed = fresh(3);
  const path = historyPath(failed.root)!;
  writeFileSync(`${path}.fill.json`, JSON.stringify({ failures: 1, class: "git_too_old", at: Date.now(), head: null, fix: null }));
  assert.deepEqual(why(ask(failed.root)), [false, "git_too_old", null]);
  writeFileSync(`${path}.fill.json`, JSON.stringify({ failures: 3, class: "disk_full", at: Date.now(), head: null, fix: null }));
  assert.deepEqual(why(ask(failed.root)), [false, "fill_failed:disk_full", 300]);
  rmSync(`${path}.fill.json`);
  // Built but the refs can't be read (git fails): still reading, ask again soon.
  const r = fresh(12);
  ask(r.root);
  await historyFill(r.root);
  closeHistories();
  const p = project(r.root);
  p.git = (root, args) => (args[0] === "rev-list" && args[1] === "--count" ? { ok: false, code: 128, stdout: "", stderr: "" } : runGit(root, args));
  assert.deepEqual(why(ask(r.root, { from: "HEAD" })), [false, null, 2]);
  delete p.git;
  // A detached HEAD has no branch; a range of no commits is empty_range; a range by SHAs is labelled by them.
  r.git("checkout", "-q", "--detach");
  const shaOf = (i: number) => r.git("rev-parse", `HEAD~${i}`).trim();
  const named = ask(r.root, { from: shaOf(3), to: shaOf(1) });
  assert.deepEqual([named.head.branch, named.range.label, named.ready], [null, `${shaOf(3).slice(0, 7)} → ${shaOf(1).slice(0, 7)} (2 commits)`, true]);
  assert.equal(ask(r.root, { from: shaOf(2), to: shaOf(1) }).range.label, `${shaOf(2).slice(0, 7)} → ${shaOf(1).slice(0, 7)} (1 commit)`);
  assert.deepEqual(why(ask(r.root, { from: shaOf(1), to: shaOf(1) })), [false, "empty_range", null]);
  // The teaser is ready at tier0 until the repo's intent is set; then at complete.
  const t = fresh(12);
  const teaser = ask(t.root, { detail: "teaser" });
  assert.deepEqual([teaser.ready, teaser.reason], [false, "rebuilding"]);
  await historyFill(t.root);
  closeHistories();
  assert.deepEqual([ask(t.root, { detail: "teaser" }).ready, ask(t.root, { detail: "teaser" }).readiness], [true, "tier0"], "no intent: Tier 0 is its target");
  // A state, page, Markdown and frames read before the fold: empty, and the version probe has no fold yet.
  assert.deepEqual((answer("wit_evolution", { detail: "state" }, { root: t.root }) as any).held, []);
  const early = answer("wit_evolution_page", { detail: "markdown" }, { root: t.root }) as any;
  assert.equal(early.markdown.startsWith("# "), true);
  // Below complete, Markdown says how much of the range is read (markdownOf), never No change, in every section.
  assert.deepEqual(early.markdown.match(/^## .*$/gm).map((l: string) => l.replace(/: reading… \d+%$/, ": reading…")), ["## Architecture: reading…", "## Design: reading…", "## Tests: reading…", "## API: reading…", "## Data: reading…", "## Infra: reading…"]);
  assert.equal((answer("wit_evolution_frames", {}, { root: t.root }) as any).frames.bucket, 1);
  assert.equal((answer("wit_evolution", { detail: "version" }, { root: t.root }) as any).folded_pos, null);
  // With the fold complete and the repo's flag unset, a read asks for it (one repo-only intent), once.
  closeHistories();
  const h = openHistory(r.root, { filler: true });
  h.db.prepare("delete from meta where key = 'intent'").run();
  h.db.prepare("delete from history_requests").run();
  h.db.close();
  ask(r.root, { from: shaOf(3), to: shaOf(1) });
  ask(r.root, { from: shaOf(3), to: shaOf(1) });
  assert.deepEqual(requests(r.root), [{ kind: "intent", payload: '{"repo":true}' }]);
});

// @req ARCH-32
test("under WIT_DB=:memory: History is the process's own in-memory connection: an answer reads it, with no failure record beside a file", async () => {
  const was = process.env.WIT_DB;
  process.env.WIT_DB = ":memory:";
  try {
    const r = new Repo();
    for (let i = 0; i < 3; i++) r.commit(`feat: ${i}`, { [`src/m${i}.ts`]: `export const v = ${i};\n` }, Date.UTC(2026, 6, 1) + i * HOUR);
    const root = project(r.root, { db: ":memory:" }).root;
    const a = answer("wit_evolution", {}, { root, sdlcMinMs: 0 }) as Compact;
    assert.deepEqual([a.ready, a.reason], [false, "rebuilding"]);
    await historyFill(root);
    const b = answer("wit_evolution", {}, { root, sdlcMinMs: 0 }) as Compact;
    assert.deepEqual([b.ready, b.readiness], [true, "complete"]);
    closeHistories();
  } finally {
    if (was === undefined) delete process.env.WIT_DB;
    else process.env.WIT_DB = was;
  }
});


// @req ARCH-32 DATA-14
test("after a rewrite that leaves History as many commits as before, the refs are worked out again: B₀ is the new HEAD, not the fork point", async () => {
  const r = new Repo();
  const shaOf = () => r.git("rev-parse", "HEAD").trim();
  for (let i = 0; i < 4; i++) r.commit(`feat: ${i}`, { [`src/m${i}.ts`]: `export const v = ${i};\n` }, Date.UTC(2026, 6, 1) + i * HOUR);
  const root = project(r.root, { db: ":memory:" }).root;
  const ask = () => answer("wit_evolution", {}, { root, sdlcMinMs: 0 }) as Compact;
  ask();
  await historyFill(root);
  closeHistories();
  assert.equal(ask().range.to!.sha, shaOf());
  // The last commit amended: four commits still, the tip a new one.
  r.git("commit", "-q", "--amend", "-m", "feat: 3, amended");
  // What a server's SDLC read does when HEAD moved: tell History; a read before the fill sees only the fork point.
  assert.equal(noteHead(project(root).db, root, { run: runGit, refs: readRefs(root, runGit) }), true);
  ask();
  await historyFill(root);
  closeHistories();
  const after = ask();
  assert.deepEqual([after.range.to!.sha, after.head.sha, after.readiness], [shaOf(), shaOf(), "complete"]);
});

// @req ARCH-32 DATA-14
test("the refs are kept until the head mark moves: a tag moved over the commits History holds is read once ingest notes it, and HEAD detached at the same commit names no branch", async () => {
  const r = new Repo();
  const c: string[] = [];
  for (let i = 0; i < 6; i++) c.push(r.commit(`feat: ${i}`, { [`src/m${i}.ts`]: `export const v = ${i};\n` }, Date.UTC(2026, 6, 1) + i * HOUR));
  r.git("tag", "v1.0.0", c[1]!);
  r.git("tag", "v1.1.0", c[3]!);
  const root = project(r.root, { db: ":memory:" }).root;
  const ask = () => answer("wit_evolution", {}, { root, sdlcMinMs: 0 }) as Compact;
  const note = () => noteHead(project(root).db, root, { run: runGit, refs: readRefs(root, runGit) });
  ask();
  await historyFill(root);
  closeHistories();
  note();
  const before = ask();
  assert.deepEqual([before.range.from!.sha, before.range.to!.sha, before.releaseTags.names, before.head.branch], [c[1], c[3], ["v1.1.0", "v1.0.0"], "main"]);
  // While the refs are kept, a read runs no git to check HEAD's branch: it reads the HEAD file.
  const p = project(root);
  const asked: string[] = [];
  p.git = (dir, args, opts) => (args[0] === "symbolic-ref" && args.at(-1) === "HEAD" && asked.push(args.join(" ")), runGit(dir, args, opts));
  try {
    for (const detail of ["compact", "state", "version"]) answer("wit_evolution", { detail }, { root, sdlcMinMs: 0 });
    assert.deepEqual(asked, [], "no symbolic-ref per read");
  } finally {
    delete p.git;
  }
  // v1.1.0 moved to c4: History's commits are the same; until ingest notes the refs moved, the refs kept are read.
  r.git("tag", "-f", "v1.1.0", c[4]!);
  assert.equal(ask().range.to!.sha, c[3], "kept until the head mark moves");
  assert.equal(note(), true);
  const moved = ask();
  assert.deepEqual([moved.range.from!.sha, moved.range.to!.sha, moved.range.to!.tag, moved.releaseTags.names], [c[1], c[4], "v1.1.0", ["v1.1.0", "v1.0.0"]]);
  // HEAD detached where it was: the head mark is the same, but the branch is gone.
  r.git("checkout", "-q", "--detach");
  assert.equal(note(), false, "nothing ingest marks moved");
  assert.deepEqual([ask().head.branch, ask().head.sha], [null, c[5]]);
});

// @req ARCH-32
test("the frames count every flag the summary does: a module cycle's flag is held, opened and closed beside its files' cycle", async () => {
  const r = new Repo();
  const T = Date.UTC(2026, 6, 1);
  const shas = [
    r.commit("feat: api and store", { "src/api/a.ts": "export const a = 1;\n", "src/store/s.ts": "export const s = 1;\n" }, T),
    r.commit("feat: each reads the other", { "src/api/a.ts": 'import { s } from "../store/s";\nexport const a = s;\n', "src/store/s.ts": 'import { a } from "../api/a";\nexport const s = () => a;\n' }, T + HOUR),
    r.commit("feat: more", { "src/api/b.ts": "export const b = 1;\n" }, T + 2 * HOUR),
    r.commit("fix: the store stands alone", { "src/store/s.ts": "export const s = () => 1;\n" }, T + 3 * HOUR),
  ];
  const root = project(r.root, { db: ":memory:" }).root;
  const ask = (name: string, args: Record<string, unknown> = {}) => answer(name, args, { root, sdlcMinMs: 0 }) as Record<string, any>;
  ask("wit_evolution");
  await historyFill(root);
  closeHistories();
  assert.equal(ask("wit_evolution").readiness, "complete");
  const state = (sha: string) => ask("wit_evolution", { detail: "state", at: sha }).held.map((f: any) => f.rule).sort();
  assert.deepEqual(state(shas[1]!), ["file-cycle", "module-cycle"]);
  const { frames } = ask("wit_evolution_frames");
  assert.deepEqual(frames.sha, shas.slice(1).map((s) => s.slice(0, 12)));
  assert.deepEqual([frames.held, frames.opened, frames.closed], [[2, 2, 0], [2, 0, 0], [0, 0, 2]]);
  assert.deepEqual(frames.held, shas.slice(1).map((s) => state(s).length), "as many as the state at each commit");
});
