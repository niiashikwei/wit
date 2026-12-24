// The labelled corpora (DEF-6, §Accuracy): each is a declared scenario under test/corpus/<family>/ with
// its labels in expect.json, written before any detector of its family. These tests check their shape
// and counts, and that every label agrees with its rule restated over the declared files; no detector
// runs here. The git-proxy TDD corpus has at least 60 labelled commits and the plan's named negatives;
// the S corpus has at least 40 breaches and 40 non-breaches, with the 399/400-line boundary.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { LARGE_FILE } from "../src/analyze/design.ts";
import { corpus as solidS } from "./corpus/solid-s/scenario.ts";
import { corpus as tddGit } from "./corpus/tdd-git/scenario.ts";
import { runGit } from "./sim/build/fastimport.ts";
import { buildCached } from "./sim/build/scenario.ts";
import { changes, type Files, parentsOf, type Scenario, scenario, type Tree, trees } from "./sim/scenario-types.ts";
import { HOUR, NOW } from "./sim/time.ts";

const CORPUS = join(import.meta.dirname, "corpus");
const labelsOf = <L>(family: string) => JSON.parse(readFileSync(join(CORPUS, family, "expect.json"), "utf8")) as { family: string; labels: Record<string, L> } & Record<string, unknown>;

/** Each step's changes against its first parent, the tree before it, and whether it is a merge or the first commit. */
function deltas(s: Scenario) {
  const tree = trees(s);
  const parents = parentsOf(s);
  return new Map(s.steps.map((st) => {
    const first = parents.get(st.id)![0];
    const before: Tree = first === undefined ? new Map() : tree.get(first)!;
    return [st.id, { before, delta: changes(before, tree.get(st.id)!), merge: parents.get(st.id)!.length > 1, first: first === undefined }];
  }));
}
const textOf = (v: Files[string] | undefined) => (v === undefined || v === null ? "" : typeof v === "string" ? v : v.content);
const lines = (v: Files[string] | undefined) => textOf(v).split("\n").length - 1;

type TddLabel = { label: string; flagged: boolean; rule?: string };
const FLAGGED = new Set(["no-test", "test-after", "refactor-99"]);
const NOT_FLAGGED = new Set(["same-commit", "tests-only", "test-first", "rename-only", "rename-imports", "docs-only", "refactor-prefix", "refactor-covered"]);

// @req DEF-6
test("the git-proxy TDD corpus labels every one of its 60 or more commits, flagged exactly when no-test, test-after or the 99% boundary refactor, and holds the plan's named negatives", () => {
  const exp = labelsOf<TddLabel>("tdd-git");
  assert.equal(exp.family, "tdd");
  assert.deepEqual(exp.rules, ["no-test", "test-after"]);
  const labels = exp.labels;
  assert.ok(tddGit.steps.length >= 60, `${tddGit.steps.length} commits`);
  assert.deepEqual(Object.keys(labels), tddGit.steps.map((st) => st.id), "every commit labelled, in order");
  for (const [id, l] of Object.entries(labels)) {
    assert.ok(FLAGGED.has(l.label) || NOT_FLAGGED.has(l.label), `${id}: ${l.label}`);
    assert.equal(l.flagged, FLAGGED.has(l.label), `${id}: ${l.label}`);
    assert.equal(l.rule, l.flagged ? (l.label === "test-after" ? "test-after" : "no-test") : undefined, id);
  }
  const count = (label: string) => Object.values(labels).filter((l) => l.label === label).length;
  assert.deepEqual(exp.named, ["rename-only", "docs-only", "tests-only", "refactor-covered", "refactor-99"]);
  for (const label of exp.named as string[]) assert.ok(count(label) >= 2, `${label}: ${count(label)}`);
  const flagged = Object.values(labels).filter((l) => l.flagged).length;
  assert.deepEqual([flagged, tddGit.steps.length - flagged], [19, 44], "positives and negatives");
});

// @req DEF-6
test("each git-proxy label agrees with its rule restated over the declared commits: what the commit changes, what lands before and after it, its subject, and its file's coverage in the as-of report", () => {
  const labels = labelsOf<TddLabel>("tdd-git").labels;
  const d = deltas(tddGit);
  const kind = (p: string) => (/^test\/|\.test\.ts$/.test(p) ? "test" : /\.md$/.test(p) ? "doc" : /^src\/.*\.ts$/.test(p) ? "source" : "other");
  const kinds = (id: string) => new Set(Object.keys(d.get(id)!.delta).map(kind));
  const only = (id: string, k: string) => [...kinds(id)].join() === k;
  const module = (id: string) => Object.keys(d.get(id)!.delta).map((p) => /^src\/(\w+)\//.exec(p)?.[1] ?? /^test\/(\w+)\.test/.exec(p)?.[1])[0]!;
  const ids = tddGit.steps.map((st) => st.id);
  const touchesTest = (id: string, m: string) => `test/${m}.test.ts` in d.get(id)!.delta;
  // The as-of coverage: the newest lcov report written at or before the commit's parent.
  const coverageAt = (i: number, file: string) => {
    const reports = tddGit.steps.slice(0, i).flatMap((st) => st.reports ?? []).filter((r) => r.kind === "lcov");
    const f = reports.at(-1)?.kind === "lcov" ? reports.at(-1)!.files.find((x) => x.file === file) : undefined;
    return f ? f.hit / f.lines : null;
  };
  const wrong: string[] = [];
  tddGit.steps.forEach((st, i) => {
    const l = labels[st.id]!.label;
    const { delta, before } = d.get(st.id)!;
    const ok = (() => {
      switch (l) {
        case "same-commit": return kinds(st.id).has("source") && kinds(st.id).has("test");
        case "tests-only": return only(st.id, "test");
        case "docs-only": return only(st.id, "doc");
        case "no-test": return only(st.id, "source") && !ids.slice(i + 1).some((x) => touchesTest(x, module(st.id)));
        case "test-after": return only(st.id, "source") && labels[ids[i + 1]!]!.label === "tests-only" && touchesTest(ids[i + 1]!, module(st.id));
        case "test-first": return only(st.id, "source") && labels[ids[i - 1]!]!.label === "tests-only" && touchesTest(ids[i - 1]!, module(st.id));
        case "refactor-prefix": return only(st.id, "source") && /^refactor\b/.test(st.msg);
        case "refactor-covered": return only(st.id, "source") && !/^refactor\b/.test(st.msg) && Object.keys(delta).every((p) => coverageAt(i, p) === 1);
        case "refactor-99": return only(st.id, "source") && !/^refactor\b/.test(st.msg) && Object.keys(delta).every((p) => coverageAt(i, p) === 0.99);
        case "rename-only":
        case "rename-imports": {
          const gone = Object.keys(delta).filter((p) => delta[p] === null);
          const added = Object.keys(delta).filter((p) => delta[p] !== null && !before.has(p));
          const edited = Object.keys(delta).filter((p) => delta[p] !== null && before.has(p));
          const moved = gone.length === 1 && added.length === 1 && textOf(before.get(gone[0]!)) === textOf(delta[added[0]!]);
          // An edit that changes only import lines.
          const importsOnly = (p: string) => {
            const [a, b] = [textOf(before.get(p)).split("\n"), textOf(delta[p]).split("\n")];
            return a.length === b.length && a.every((x, k) => x === b[k] || (/^import /.test(x) && /^import /.test(b[k]!)));
          };
          return moved && (l === "rename-only" ? edited.length === 0 : edited.length > 0 && edited.every(importsOnly));
        }
        default: return false;
      }
    })();
    if (!ok) wrong.push(`${st.id}: not ${l}`);
  });
  assert.deepEqual(wrong, []);
});

// @req DEF-6
test("the git-proxy corpus builds into a repository where git reads each rename as an exact rename and no other commit as one", () => {
  const labels = labelsOf<TddLabel>("tdd-git").labels;
  const { dir } = buildCached(tddGit);
  // One read of the whole line: each commit's step, then the status of each path it changes.
  const log = runGit(dir, ["log", "--first-parent", "--reverse", "-M", "--name-status", "--format=@%(trailers:key=Scenario-Step,valueonly,separator=)", "main"]);
  const renamed = Object.fromEntries(log.split("@").slice(1).map((c) => [c.split("\n")[0]!, c.split("\n").slice(1).some((x) => x.startsWith("R100\t"))]));
  assert.deepEqual(Object.keys(renamed), tddGit.steps.map((st) => st.id));
  for (const st of tddGit.steps) assert.equal(renamed[st.id], labels[st.id]!.label.startsWith("rename"), `${st.id} ${labels[st.id]!.label}`);
});

type SLabel = { label: string; breach: boolean; file?: string; before?: number };

// @req DEF-6
test("the S corpus has at least 40 breaches and 40 non-breaches, every commit labelled, with the boundary at LARGE_FILE: lines onto a 400-line file breach, onto a 399-line file don't", () => {
  const exp = labelsOf<SLabel>("solid-s");
  assert.deepEqual([exp.family, exp.rule, exp.likely, exp.largeFile], ["solid", "large-file", true, LARGE_FILE]);
  assert.equal(LARGE_FILE, 400);
  const labels = exp.labels;
  assert.deepEqual(Object.keys(labels), solidS.steps.map((st) => st.id), "every commit labelled, in order");
  const v = Object.values(labels);
  const [pos, neg] = [v.filter((l) => l.breach).length, v.filter((l) => !l.breach && l.label !== "setup").length];
  assert.ok(pos >= 40 && neg >= 40, `${pos} breaches, ${neg} not`);
  assert.ok(v.some((l) => l.breach && l.before === LARGE_FILE), "a breach at the boundary");
  assert.ok(v.some((l) => !l.breach && l.before === LARGE_FILE - 1 && l.label === "append-at-399"), "a non-breach just below it");
  assert.deepEqual([...new Set(v.filter((l) => !l.breach).map((l) => l.label))].sort(), ["append-at-399", "append-small", "delete-only", "merge", "new-file", "non-source", "setup"]);
});

/** What `after` adds and removes against `before`, by line: the common head and tail set aside, then the longest common subsequence of the rest. */
function lineDiff(before: string, after: string): { added: number; removed: number } {
  const [a, b] = [before.split("\n"), after.split("\n")];
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const [x, y] = [a.slice(head, a.length - tail), b.slice(head, b.length - tail)];
  let row = new Array<number>(y.length + 1).fill(0);
  for (const line of x) {
    const next = [0];
    y.forEach((other, j) => next.push(line === other ? row[j]! + 1 : Math.max(row[j + 1]!, next[j]!)));
    row = next;
  }
  return { added: y.length - row[y.length]!, removed: x.length - row[y.length]! };
}

/** Where a scenario's S labels disagree with the breach rule (a non-merge commit that adds lines to a source file at least LARGE_FILE lines long before it) or with their own label's condition. */
function sWrong(s: Scenario, labels: Record<string, SLabel>): string[] {
  const d = deltas(s);
  const wrong: string[] = [];
  for (const st of s.steps) {
    const l = labels[st.id]!;
    const { before, delta, merge, first } = d.get(st.id)!;
    const breaches = Object.keys(delta).filter((p) => /^src\/.*\.ts$/.test(p) && delta[p] !== null && lines(before.get(p)) >= LARGE_FILE && lineDiff(textOf(before.get(p)), textOf(delta[p])).added > 0);
    if (l.breach !== (!merge && breaches.length > 0)) wrong.push(`${st.id}: ${l.label} says breach ${l.breach}`);
    if (l.file !== undefined && (!(l.file in delta) || lines(before.get(l.file)) !== l.before)) wrong.push(`${st.id}: ${l.file} was not ${l.before} lines before`);
    // Each label's own condition, over its file: what it was before, what the commit adds and removes.
    const f = l.file;
    const at = f === undefined ? 0 : lines(before.get(f));
    const { added, removed } = f === undefined ? { added: 0, removed: 0 } : lineDiff(textOf(before.get(f)), textOf(delta[f]));
    const source = f !== undefined && /^src\/.*\.ts$/.test(f);
    const grows = !merge && source && before.has(f!) && added > 0;
    const ok = (() => {
      switch (l.label) {
        case "setup": return first && f === undefined;
        case "append-at-400": return grows && at === LARGE_FILE;
        case "append-large": return grows && at > LARGE_FILE;
        case "append-at-399": return grows && at === LARGE_FILE - 1;
        case "append-small": return grows && at < LARGE_FILE - 1;
        case "delete-only": return !merge && source && at >= LARGE_FILE && added === 0 && removed > 0;
        case "non-source": return !merge && f !== undefined && !source && before.has(f) && at >= LARGE_FILE && added > 0;
        case "new-file": return !merge && source && !before.has(f!) && lines(delta[f!]) >= LARGE_FILE;
        case "merge": return merge && source && at >= LARGE_FILE && added > 0;
        default: return false;
      }
    })();
    if (!ok) wrong.push(`${st.id}: not ${l.label}`);
  }
  return wrong;
}

// @req DEF-6
test("each S label agrees with the breach rule restated over the declared files (a non-merge commit that adds lines to a source file at least LARGE_FILE lines long before it) and with its own condition", () => {
  assert.deepEqual(sWrong(solidS, labelsOf<SLabel>("solid-s").labels), []);
});

// @req DEF-6
test("the S check reads added lines by line diff, not by prefix: a line inserted at the top of a 400-line file is a breach, and a label that says otherwise is caught", () => {
  const big = Array.from({ length: LARGE_FILE }, (_, i) => `export const x${i} = ${i};\n`).join("");
  const s = scenario({
    name: "s-check",
    expect: {},
    steps: [
      { id: "c00", at: NOW - 3 * HOUR, msg: "feat: the files", files: { "src/big.ts": big, "docs/big.md": big } },
      { id: "c01", at: NOW - 2 * HOUR, msg: "feat: one on top", files: { "src/big.ts": `export const top = 0;\n${big}` } },
      { id: "c02", at: NOW - HOUR, msg: "docs: more", files: { "docs/big.md": `${big}More.\n` } },
    ],
  });
  const labels: Record<string, SLabel> = {
    c00: { label: "setup", breach: false },
    c01: { label: "append-at-400", breach: true, file: "src/big.ts", before: LARGE_FILE },
    c02: { label: "non-source", breach: false, file: "docs/big.md", before: LARGE_FILE },
  };
  assert.deepEqual(sWrong(s, labels), []);
  assert.deepEqual(sWrong(s, { ...labels, c01: { ...labels.c01!, breach: false } }), ["c01: append-at-400 says breach false"]);
  assert.deepEqual([lineDiff("a\nb\n", "x\na\nb\n"), lineDiff("a\nb\nc\n", "a\nx\nc\n"), lineDiff("a\nb\n", "a\n")], [{ added: 1, removed: 0 }, { added: 1, removed: 1 }, { added: 0, removed: 1 }]);
});

// @req DEF-6
test("the S check restates each label's own condition, so two labels swapped between commits are caught even when both say no breach", () => {
  const big = Array.from({ length: LARGE_FILE }, (_, i) => `export const x${i} = ${i};\n`).join("");
  const small = "export const y = 0;\n";
  const s = scenario({
    name: "s-swap",
    expect: {},
    steps: [
      { id: "c00", at: NOW - 3 * HOUR, msg: "feat: the files", files: { "src/small.ts": small, "docs/big.md": big } },
      { id: "c01", at: NOW - 2 * HOUR, msg: "feat: more", files: { "src/small.ts": `${small}export const z = 1;\n` } },
      { id: "c02", at: NOW - HOUR, msg: "docs: more", files: { "docs/big.md": `${big}More.\n` } },
      { id: "c03", at: NOW - HOUR / 2, msg: "feat: fresh", files: { "src/fresh.ts": big } },
    ],
  });
  const labels: Record<string, SLabel> = {
    c00: { label: "setup", breach: false },
    c03: { label: "new-file", breach: false, file: "src/fresh.ts", before: 0 },
    c01: { label: "append-small", breach: false, file: "src/small.ts", before: 1 },
    c02: { label: "non-source", breach: false, file: "docs/big.md", before: LARGE_FILE },
  };
  assert.deepEqual(sWrong(s, labels), []);
  assert.deepEqual(sWrong(s, { ...labels, c01: { ...labels.c01!, label: "non-source" }, c02: { ...labels.c02!, label: "append-small" } }), ["c01: not non-source", "c02: not append-small"]);
  assert.deepEqual(sWrong(s, { ...labels, c03: { ...labels.c03!, label: "append-small" } }), ["c03: not append-small"], "a new file is not appended to");
});
