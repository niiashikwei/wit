// History in snapshots (SNAP-5): evolutionSnapshot asks History's tools outside the `{}` loop, keyed by
// snapshotKey from their resolved inputs (the same in export.ts and the page's lens.js, which resolves
// through the snapshot's refs map first); a miss reads "Not in this snapshot", a range the snapshot
// doesn't hold names the one it does, and a fill cut short by the time cap embeds "History was still
// being read" instead of a skeleton. Bounded blame reads as an export's.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { EVOLUTION_MAX, evolutionSnapshot, exportedBlame, exportMarkdown, exportPage, HIDDEN, historyNote, markdownExport, snapshot, snapshotKey, tagRefs } from "../src/surfaces/export.ts";
import { summarize } from "../src/analyze/history/summary.ts";
import { snapshotAnswer, snapshotKey as pageKey } from "../web/src/lens.js";
import { historyFill } from "../src/collect/filler.ts";
import { historyPath } from "../src/core/history.ts";
import { answer, project } from "../src/surfaces/api.ts";
import { AUTHORS_MAX, closeHistories } from "../src/surfaces/evolution.ts";
import { buildCached } from "./sim/build/scenario.ts";
import { releases } from "./sim/scenarios/releases.ts";

const A = "a".repeat(40);
const B = "b".repeat(40);
const COLS = ["c1c1c1c1c1c1", "c2c2c2c2c2c2"];
const complete = { ready: true, readiness: "complete", horizon: { filled: 10, total: 10 } };
/** A fake History: a complete default range A..B with two frame columns, echoing what it is asked. */
function fake(asked: [string, Record<string, unknown>][], over: Partial<Record<string, unknown>> = {}) {
  return async (name: string, input: Record<string, unknown>) => {
    asked.push([name, input]);
    const range = { from: { sha: A, tag: "v1.0.0" }, to: { sha: B, tag: "v1.1.0" }, at: input.at ?? B, rule: 2, n: 2, label: "What v1.1 shipped" };
    if (name === "wit_evolution_frames") return { ...complete, range, frames: { bucket: 1, pos: [1, 2], sha: COLS } };
    if (name === "wit_evolution_authors") return { authors: Object.fromEntries(String(input.shas).split(",").map((s) => [s, "Ada"])) };
    if (input.detail === "seesoft") return { ...complete, range, seesoft: { files: [{ path: `${input.focus}/x.ts`, runs: [[3, 1]] }] } };
    if (input.detail === "state") return { ...complete, range, commit: { sha: input.at ?? B, excerpt: "the prompt" }, held: [{ fid: "f", story: "introduced at or before aaaaaaa", blame: "bounded", subjects: ["src/a.ts"] }] };
    return { ...complete, range, summary: { findings: [{ fid: "f", blame: "bounded", story: "a cycle introduced at or before aaaaaaa" }, { fid: "g", blame: "exact", story: "x introduced in bbbbbbb" }] }, ...over };
  };
}

// @req SNAP-5
test("evolutionSnapshot asks the page, reads its echoed range, then the frames, each column's state and the focus keys, each under snapshotKey from its resolved inputs", async () => {
  const asked: [string, Record<string, unknown>][] = [];
  const { answers, meta } = await evolutionSnapshot(fake(asked), { focuses: ["src", "web"] });
  assert.deepEqual(asked[0], ["wit_evolution_page", {}], "the default range first");
  const base = { from: A, to: B };
  for (const [name, input] of [
    ["wit_evolution_page", base],
    ["wit_evolution", base],
    ["wit_evolution_page", { ...base, detail: "markdown" }],
    ["wit_evolution_page", { ...base, detail: "multiples" }],
    ["wit_evolution_frames", base],
    ["wit_evolution", { ...base, detail: "state" }],
    ["wit_evolution", { ...base, detail: "state", at: COLS[0] }],
    ["wit_evolution", { ...base, detail: "state", at: COLS[1] }],
    ["wit_evolution", { ...base, detail: "state", focus: "src" }],
    ["wit_evolution_page", { ...base, detail: "seesoft", focus: "src" }],
    ["wit_evolution_page", { ...base, detail: "seesoft", focus: "web/x.ts" }],
  ] as [string, Record<string, unknown>][])
    assert.ok(snapshotKey(name, input) in answers, `${name} ${JSON.stringify(input)}`);
  assert.equal(Object.keys(answers).length, asked.length, "one key an ask, the first re-keyed by its range");
  assert.ok(!asked.some(([n]) => n === "wit_evolution_authors"), "no author unless asked for");
  assert.deepEqual(meta, { refs: { default: { from: A, to: B, label: "What v1.1 shipped" } }, history: null });
  // Bounded blame reads as an export's, with no reading progress.
  const page = answers[snapshotKey("wit_evolution_page", base)] as any;
  assert.equal(page.summary.findings[0].story, "a cycle introduced at or before v1.0.0 (earlier history wasn't read for this export)");
  assert.equal(page.summary.findings[1].story, "x introduced in bbbbbbb");
  // The keys: tool, resolved range, detail (its default named), at and focus; the page's own the same.
  assert.equal(snapshotKey("wit_evolution", base), `wit_evolution?from=${A}&to=${B}&detail=compact`);
  assert.equal(snapshotKey("wit_evolution_page", { ...base, at: "c1", focus: "src/a b" }), `wit_evolution_page?from=${A}&to=${B}&detail=page&at=c1&focus=src%2Fa%20b`);
  assert.equal(snapshotKey("wit_evolution_frames", { ...base, detail: "frames" }), `wit_evolution_frames?from=${A}&to=${B}`);
  assert.equal(snapshotKey("wit_evolution_authors", { shas: "x" }), "wit_evolution_authors");
  for (const [name, input] of asked) assert.equal(pageKey(name, input), snapshotKey(name, input), `${name} ${JSON.stringify(input)}`);
  // With --with-authors, one authors answer for the columns' commits.
  const withAuthors: [string, Record<string, unknown>][] = [];
  const a = await evolutionSnapshot(fake(withAuthors), { withAuthors: true });
  assert.deepEqual(a.answers.wit_evolution_authors, { authors: { [COLS[0]!]: "Ada", [COLS[1]!]: "Ada" } });
});

// @req SNAP-5
test("the focus keys stop at EVOLUTION_MAX bytes; a fill cut short by the time cap embeds History's reading state, with no answers", async () => {
  const big = "x".repeat(EVOLUTION_MAX);
  const asked: [string, Record<string, unknown>][] = [];
  const { answers } = await evolutionSnapshot(fake(asked, { pad: big }), { focuses: ["src", "web"] });
  assert.ok(!asked.some(([, i]) => i.focus), "over the cap after the range's own answers: no focus key");
  assert.ok(Object.keys(answers).length > 0);
  // Reading: the fill runs until the range is complete or the cap passes.
  let t = 0;
  let fills = 0;
  const reading = async (_: string, input: Record<string, unknown>) => ({ ready: null, readiness: "tier0", horizon: { filled: 3, total: 8 }, range: { from: { sha: A, tag: null }, to: { sha: B, tag: null } }, input });
  const cut = await evolutionSnapshot(reading, { fill: async () => void ((t += 1000), fills++), capMs: 2500, now: () => t, progress: () => {} });
  assert.deepEqual([cut.answers, cut.meta.history, fills], [{}, { reading: 37 }, 3]);
  // A fill that completes the range: answered as above.
  let done = false;
  const filling = fake([], {});
  const later = await evolutionSnapshot(async (n, i) => (done ? filling(n, i) : { ready: false, reason: "rebuilding", retry_after_s: 2, range: {} }), { fill: async () => void (done = true), capMs: 60_000, now: () => 0 });
  assert.equal(later.meta.history, null);
  assert.ok(snapshotKey("wit_evolution_frames", { from: A, to: B }) in later.answers);
  // History that can't be read (no commits, a fill that failed): its own answer, kept, not a reading state.
  const blocked = await evolutionSnapshot(async () => ({ ready: false, reason: "single_commit", range: { from: null, to: null } }), { fill: async () => assert.fail("no fill"), capMs: 1, now: () => 0 });
  assert.deepEqual([Object.keys(blocked.answers), blocked.meta.history], [["wit_evolution_page"], null]);
});

// @req SNAP-5 SNAP-3
test("snapshot embeds History after the {} loop, prompts hidden; the meta goes to WIT_SNAPSHOT, beside the refs map", async () => {
  const { answers: data, meta } = await snapshot(async (name, input) => (name.startsWith("wit_evolution") ? fake([])(name, input) : name === "wit_codebase" ? { modules: [{ path: "" }, { path: "src" }] } : { name }));
  const state = data[snapshotKey("wit_evolution", { from: A, to: B, detail: "state" })] as any;
  assert.equal(state.commit.excerpt, HIDDEN);
  assert.ok(snapshotKey("wit_evolution_page", { from: A, to: B, detail: "seesoft", focus: "src" }) in data, "the codebase's modules are the L1 focus keys");
  assert.ok(!Object.keys(data).some((k) => k.includes("meta")), "History's meta beside the answers, not among them");
  assert.deepEqual(meta, { refs: { default: { from: A, to: B, label: "What v1.1 shipped" } }, history: null });
  const html = exportPage(data, { project: "/p", at: 1, refs: { tags: { "v1.0.0": A, "v1.1.0": B } }, evolution: meta }, "<html><head></head></html>");
  const snap = JSON.parse(/window\.WIT_SNAPSHOT = (.*);<\/script>/.exec(html)![1]!);
  assert.ok(!("evolution" in snap), "the meta's refs and reading state, not the meta itself");
  assert.deepEqual(snap.refs, { tags: { "v1.0.0": A, "v1.1.0": B }, default: { from: A, to: B, label: "What v1.1 shipped" } });
  assert.equal(snap.history, null);
  // The page: #code (the default range), #code?from=<tag>&to=<tag>, and one at= step all hit embedded keys.
  assert.equal(snapshotAnswer(snap, "wit_evolution_page", {}).range.to.sha, B);
  assert.equal(snapshotAnswer(snap, "wit_evolution_page", { from: "v1.0.0", to: "v1.1.0" }).range.from.sha, A);
  assert.equal(snapshotAnswer(snap, "wit_evolution", { from: "v1.0.0", to: "HEAD", detail: "state", at: COLS[1] }).commit.sha, COLS[1]);
  assert.equal(snapshotAnswer(snap, "wit_evolution_frames", {}).frames.sha.length, 2);
  // Misses: a focus or step it doesn't hold, a range it doesn't, History still being read.
  assert.throws(() => snapshotAnswer(snap, "wit_evolution", { detail: "state", focus: "src/deep/a.ts" }), /^Error: Not in this snapshot: src\/deep\/a\.ts; open it in Wit$/);
  assert.throws(() => snapshotAnswer(snap, "wit_evolution", { detail: "state", at: "c9c9c9c9c9c9" }), /^Error: Not in this snapshot: this step; open it in Wit$/);
  assert.throws(() => snapshotAnswer(snap, "wit_evolution_page", { from: "v0.9.0" }), /^Error: This snapshot holds What v1\.1 shipped$/);
  assert.throws(() => snapshotAnswer({ answers: {}, history: { reading: 37 } }, "wit_evolution_page", {}), /^Error: History was still being read: 37%$/);
  assert.throws(() => snapshotAnswer({ answers: {} }, "wit_evolution_authors", { shas: "abc" }), /Not in this snapshot/, "authors only with --with-authors");
  assert.deepEqual(snapshotAnswer({ answers: { wit_evolution_authors: { authors: { [COLS[0]!]: "Ada" } } } }, "wit_evolution_authors", { shas: `${COLS[0]}ffff,${"d".repeat(12)}` }), { authors: { [`${COLS[0]}ffff`]: "Ada", ["d".repeat(12)]: null } });
});

// @req SNAP-5
test("a History ask that fails keeps its error; a range with no tag at A names its short SHA, one with no label none; files past the cap stop the L2 keys", async () => {
  const asked: [string, Record<string, unknown>][] = [];
  const base = fake(asked);
  const { answers, meta } = await evolutionSnapshot(async (name, input) => {
    const a = (await base(name, input)) as Record<string, any>;
    if (name === "wit_evolution_frames") throw new Error("no frames");
    if (input.focus === "web") return { ...a, seesoft: null };
    if (input.detail === "seesoft") return { ...a, pad: "x".repeat(EVOLUTION_MAX) };
    return { ...a, range: { ...a.range, from: { sha: A, tag: null }, label: undefined } };
  }, { focuses: ["web", "src"] });
  const key = { from: A, to: B };
  assert.deepEqual(answers[snapshotKey("wit_evolution_frames", key)], { error: "no frames" });
  assert.ok(!asked.some(([n, i]) => n === "wit_evolution" && i.at), "no column, no step");
  assert.equal((answers[snapshotKey("wit_evolution_page", key)] as any).summary.findings[0].story, "a cycle introduced at or before aaaaaaa (earlier history wasn't read for this export)");
  assert.deepEqual(meta.refs.default, { ...key, label: null });
  assert.ok(!asked.some(([, i]) => i.focus === "src/x.ts"), "src's Seesoft passed the cap: its file isn't asked");
  // The page reading such a snapshot: an embedded error, History never read, a snapshot with no refs.
  const snap = { answers, refs: meta.refs };
  assert.throws(() => snapshotAnswer(snap, "wit_evolution_frames", {}), /^Error: no frames$/);
  assert.throws(() => snapshotAnswer(snap, "wit_evolution_page", { detail: "seesoft", focus: "lib" }), /^Error: Not in this snapshot: lib; open it in Wit$/);
  assert.throws(() => snapshotAnswer({ answers: {}, refs: meta.refs }, "wit_evolution_page", { detail: "multiples" }), /^Error: Not in this snapshot: this view; open it in Wit$/);
  assert.throws(() => snapshotAnswer({ answers: {} }, "wit_evolution", {}), /^Error: This snapshot holds no History$/);
  const never = { ready: false, reason: "single_commit" };
  assert.deepEqual(snapshotAnswer({ answers: { wit_evolution_page: never } }, "wit_evolution_frames", {}), never, "History that couldn't be read answers every ask with its state");
  assert.equal(pageKey("wit_evolution_authors", { shas: "a" }), "wit_evolution_authors");
});

// @req SNAP-6 SNAP-5 PRIV-8
test("markdownExport fills the range, then names each flag's commit's author and prompt excerpt only when asked; the CLI's notes and the refs map's tags", async () => {
  const summary = summarize({
    range: { from: { sha: A, tag: null }, to: { sha: B, tag: "v1.1.0" }, rule: null, n: 2 },
    findings: [
      { fid: "f1", class: "introduced", family: "cycles", rule: "file-cycle", severity: 1, blame: "exact", event: false, subjects: ["src/a.ts", "src/b.ts"], commit: { sha: B, subject: "feat: b", attribution: { mark: "none", label: "no AI mark", basis: null } } },
      { fid: "f2", class: "introduced", family: "cycles", rule: "file-cycle", severity: 1, blame: "pending", event: false, subjects: ["src/c.ts", "src/d.ts"], commit: null },
    ],
    commits: [], files: { a: [], b: [], changed: [] }, coverage: { lines: { a: null, b: null }, changedCode: null },
  });
  const asked: string[] = [];
  const ask = async (name: string, input: Record<string, unknown>) => {
    asked.push(name);
    return name === "wit_evolution_authors" ? { authors: { [String(input.shas)]: "Ada" } } : { ...complete, summary, range: { label: "A → B" } };
  };
  const all = await markdownExport(ask, { withAuthors: true, withPrompts: true, excerpt: (sha) => (sha === B ? "do b" : null) });
  assert.equal(all.label, "A → B");
  assert.match(all.md, /\(bbbbbbb, no AI mark, by Ada\): feat: b; prompt “do b”$/m);
  const none = await markdownExport(ask, { excerpt: () => assert.fail("not asked") });
  assert.match(none.md, /\(bbbbbbb, no AI mark\): feat: b$/m);
  assert.deepEqual(asked.filter((n) => n === "wit_evolution_authors").length, 1, "authors only with withAuthors");
  // Nothing to name: no authors asked; no range read: no label.
  const empty = await markdownExport(async (name) => (asked.push(name), { ready: false, reason: "empty_repo" }), { withAuthors: true, excerpt: () => null });
  assert.deepEqual([empty.md, empty.label, asked.at(-1)], ["History has nothing to show: empty_repo\n", "(not read yet)", "wit_evolution_page"]);
  assert.deepEqual([historyNote({ refs: {}, history: { reading: 40 } }), historyNote({ refs: { default: { from: A, to: B, label: "v1" } }, history: null }), historyNote({ refs: {}, history: null })], [", History still being read (40%)", ", with History v1", ""]);
  assert.deepEqual(tagRefs({ tags: [{ name: "v1", sha: "t1", peeled: A }, { name: "light", sha: B, peeled: null }] }), { v1: A, light: B });
  assert.deepEqual(tagRefs(null), {});
});

// @req SNAP-6 PRIV-8
test("markdownExport names the author and prompt excerpt of each by-file change's commit too, asking authors at most AUTHORS_MAX SHAs at a time", async () => {
  const C = "c".repeat(40);
  const many = Array.from({ length: AUTHORS_MAX + 1 }, (_, i) => i.toString(16).padStart(40, "0"));
  const NONE = { mark: "none", label: "no AI mark", basis: null } as const;
  const summary = summarize({
    range: { from: { sha: A, tag: null }, to: { sha: B, tag: "v1.1.0" }, rule: null, n: 2 },
    findings: many.map((sha, i) => ({ fid: `f${i}`, class: "introduced" as const, family: "cycles", rule: "file-cycle", severity: 1, blame: "exact" as const, event: false, subjects: [`src/${i}.ts`], commit: { sha, subject: `feat: ${i}`, attribution: NONE } })),
    commits: [], files: { a: [], b: ["openapi.yaml"], changed: [{ sha: C, subject: "api: add", attribution: NONE, path: "openapi.yaml", change: "added" }] }, coverage: { lines: { a: null, b: null }, changedCode: null },
  });
  const calls: string[][] = [];
  const ask = async (name: string, input: Record<string, unknown>) => {
    if (name !== "wit_evolution_authors") return { ...complete, summary, range: { label: "A → B" } };
    const shas = String(input.shas).split(",");
    assert.ok(shas.length <= AUTHORS_MAX, "within the authors tool's limit");
    calls.push(shas);
    return { authors: Object.fromEntries(shas.map((s) => [s, s === C ? "Grace" : "Ada"])) };
  };
  const { md } = await markdownExport(ask, { withAuthors: true, withPrompts: true, excerpt: (sha) => (sha === C ? "add the api" : null) });
  assert.match(md, /^- added openapi\.yaml in ccccccc \(no AI mark, by Grace\): api: add; prompt “add the api”$/m);
  assert.deepEqual([calls.length, calls.flat().length], [2, AUTHORS_MAX + 2], "every commit once, in two asks");
  const none = await markdownExport(ask, { excerpt: () => null });
  assert.match(none.md, /^- added openapi\.yaml in ccccccc \(no AI mark\): api: add$/m);
});

// @req SNAP-5
test("exportedBlame rewrites each bounded flag's story to name A, however deep it sits; an exact one, or one with no story, is kept", () => {
  const v = { findings: [{ blame: "bounded", story: "s introduced at or before 1234567 (via merge)" }, { blame: "bounded" }, { blame: "exact", story: "t introduced in 1234567" }], deep: [[{ blame: "bounded", story: "u worse at or before 1234567" }]] };
  assert.deepEqual(exportedBlame(v, "v2.10.1"), {
    findings: [{ blame: "bounded", story: "s introduced at or before v2.10.1 (earlier history wasn't read for this export) (via merge)" }, { blame: "bounded" }, { blame: "exact", story: "t introduced in 1234567" }],
    deep: [[{ blame: "bounded", story: "u worse at or before v2.10.1 (earlier history wasn't read for this export)" }]],
  });
});

// @req SNAP-6 SNAP-5
test("exportMarkdown: the summary as an export's, \"History was still being read: k%\" first when the cap passed, and why when History can't be read", () => {
  const summary = summarize({ range: { from: { sha: A, tag: "v1.0.0" }, to: { sha: B, tag: "v1.1.0" }, rule: 2, n: 2 }, findings: [], commits: [], files: { a: [], b: [], changed: [] }, coverage: { lines: { a: null, b: null }, changedCode: null } });
  assert.match(exportMarkdown({ ...complete, summary }), /^# What v1\.1 shipped/);
  assert.match(exportMarkdown({ ready: null, readiness: "tier0", horizon: { filled: 1, total: 4 }, summary }), /^History was still being read: 25%\n\n# What v1\.1 shipped/);
  assert.equal(exportMarkdown({ ready: null, readiness: null, horizon: { filled: 0, total: 0 }, summary: null }), "History was still being read: 0%\n");
  assert.equal(exportMarkdown({ ready: false, reason: "single_commit", summary: null }), "History has nothing to show: single_commit\n");
  assert.equal(exportMarkdown({ ready: false, reason: "rebuilding", retry_after_s: 2, summary: null }), "History was still being read: 0%\n", "rebuilding when the cap passed");
});

// @req SNAP-5
test("on the releases seed, a snapshot of v2.0 → v2.11 (below the default range) fills that range in-process first and holds its page, frames and every step's state", async () => {
  const { dir, shas } = buildCached(releases);
  const path = historyPath(dir);
  if (path) for (const e of ["", "-wal", "-shm"]) rmSync(path + e, { force: true });
  project(dir, { db: ":memory:" });
  const ask = (name: string, input: Record<string, unknown>) => answer(name, input, { root: dir, sdlcMinMs: 0 });
  const steps: number[] = [];
  const { answers, meta } = await evolutionSnapshot(ask, { from: "v2.0", to: "v2.11", fill: async () => void (await historyFill(dir), closeHistories()), capMs: 120_000, progress: (k) => steps.push(k) });
  assert.equal(meta.history, null);
  assert.deepEqual(meta.refs.default, { from: shas.c02, to: shas.c21, label: "v2.0.0 → v2.11.1 (19 commits)" });
  const base = { from: shas.c02!, to: shas.c21! };
  const page = answers[snapshotKey("wit_evolution_page", base)] as any;
  assert.equal(page.readiness, "complete");
  const frames = answers[snapshotKey("wit_evolution_frames", base)] as any;
  for (const sha of frames.frames.sha) assert.ok(snapshotKey("wit_evolution", { ...base, detail: "state", at: sha }) in answers, sha);
  assert.ok(steps.length > 0 && !JSON.stringify(answers).includes("Ada"), "progress shown; no author");
  // The CLI's export writes it, with the refs map.
  const out = realpathSync(mkdtempSync(join(tmpdir(), "wit-snap-")));
  try {
    const { main } = await import("../src/surfaces/cli.ts");
    const logs: string[] = [];
    await main(["export", "--from", "v2.0", "--to=v2.11", "--out", join(out, "s.html"), "--project", dir], { log: (l) => void logs.push(l), status: () => {} });
    const snap = JSON.parse(/window\.WIT_SNAPSHOT = (.*);<\/script>/.exec(readFileSync(join(out, "s.html"), "utf8"))![1]!.replace(/\\u003c/g, "<"));
    assert.equal(snap.refs.tags["v2.11.1"], shas.c21);
    assert.equal(snapshotAnswer(snap, "wit_evolution_page", {}).readiness, "complete");
    assert.match(logs.at(-1)!, /with History v2\.0\.0 → v2\.11\.1 \(19 commits\)/);
  } finally {
    rmSync(out, { recursive: true, force: true });
    closeHistories();
  }
});
