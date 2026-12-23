import assert from "node:assert/strict";
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { DEFAULTS } from "../src/core/config.ts";
import { ingestGit, isRelease } from "../src/collect/git.ts";
import { ingestReports, retained } from "../src/collect/testreports.ts";
import { openStore } from "../src/core/store.ts";
import { DAY, HOUR, Repo } from "./sdlc-helpers.ts";

const T0 = Date.UTC(2026, 9, 1, 12);
const MIN = 60_000;

// @req DATA-5 FLOW-2
test("a release tag is one the deploy rule's glob matches, else one named like a release", () => {
  const cfg = (deploy: string) => ({ ...DEFAULTS, deploy });
  assert.ok(isRelease("v2.10.0", cfg("main")));
  assert.ok(isRelease("release-4", cfg("auto")));
  assert.ok(!isRelease("nightly", cfg("main")));
  assert.ok(isRelease("web@1.2", cfg("tag:web@*")), "the rule's glob decides");
  assert.ok(!isRelease("v2.10.0", cfg("tag:web@*")));
});

// @req DATA-5
test("retention keeps the newest 60, then each release's newest version, then each main commit's newest, up to 200", () => {
  // Commit cN was made before cN-1: report and commit order agree here.
  const v = (i: number, mapped: string | null) => ({ hash: `h${i}`, mapped, mappedAt: mapped?.startsWith("c") ? 10_000 - Number(mapped.slice(1)) : mapped ? 0 : null });
  const onMain = (sha: string) => sha.startsWith("c");
  // Newest first: 100 versions on c0..c99, one release version far back, one on a feature commit.
  const versions = [...Array.from({ length: 100 }, (_, i) => v(i, `c${i}`)), v(100, "f1"), v(101, "rel"), v(102, null), v(103, "c5")];
  const keep = retained(versions, new Set(["rel"]), onMain);
  assert.equal(keep.size, 101, "60 newest, the release's, and c60..c99's");
  assert.ok(keep.has("h101"), "the release's version");
  assert.ok(!keep.has("h100") && !keep.has("h102"), "a feature commit's and an unmapped version go");
  assert.ok(!keep.has("h103"), "only the newest version per commit");
  const many = Array.from({ length: 300 }, (_, i) => v(i, `c${i}`));
  const capped = retained(many, new Set(["c250"]), onMain);
  assert.equal(capped.size, 200);
  assert.ok(capped.has("h250"), "a release comes before plain commits under the cap");
  assert.ok(capped.has("h60") && !capped.has("h199"), "then commits, newest first");
  assert.equal(retained(versions, new Set(), onMain, 2, 3).size, 3, "the counts can be passed in");
});

// @req DATA-5
test("at the cap, per-commit versions are kept newest commit first, by the commit's time, not the report's", () => {
  // Newest report first: a late report of an old commit was written after the run on a newer commit.
  const versions = [
    { hash: "late-on-old", mapped: "c1", mappedAt: 1_000 },
    { hash: "on-new", mapped: "c3", mappedAt: 3_000 },
    { hash: "on-mid", mapped: "c2", mappedAt: 2_000 },
    { hash: "older-on-new", mapped: "c3", mappedAt: 3_000 },
  ];
  const onMain = () => true;
  assert.deepEqual([...retained(versions, new Set(), onMain, 0, 2)], ["on-new", "on-mid"], "main commits, newest first");
  assert.deepEqual([...retained(versions, new Set(["c1", "c3"]), onMain, 0, 1)], ["on-new"], "releases, newest first");
  assert.deepEqual([...retained([{ hash: "gone", mapped: "c9", mappedAt: null }, ...versions], new Set(), onMain, 0, 1)], ["on-new"], "a commit no longer read comes last");
});

// @req DATA-5
test("a read at the cap drops the versions of the oldest commits by commit time, even a late report newer than the versions it outranks", () => {
  const r = new Repo();
  const db = openStore(":memory:");
  const cfg = { ...DEFAULTS, deploy: "main" };
  r.commit("now", { "src/a.ts": "1\n" }, T0);
  ingestGit(db, r.root, cfg);
  // 200 stored versions of junit.xml, v1..v200, each run on its own main commit cI (newer commit, newer report)...
  const commit = db.prepare("insert into commits (sha, at, authored_at, landed) values (?, ?, ?, 1)");
  const version = (hash: string, at: number, mapped: string) => {
    db.prepare("insert into test_reports (path, hash, at, kind) values ('junit.xml', ?, ?, 'tests')").run(hash, at);
    db.prepare("insert into report_commits (report, sha, mapped_sha) values (?, null, ?)").run(`junit.xml@${hash}`, mapped);
  };
  for (let i = 0; i <= 200; i++) commit.run(`c${i}`, T0 - DAY + i * MIN, T0 - DAY + i * MIN);
  for (let i = 1; i <= 200; i++) version(`v${i}`, T0 - DAY + i * MIN + 1000, `c${i}`);
  // ...and a late report of the oldest commit c0, written after v140 ran: newer than v1..v140, but of an older commit.
  version("late", T0 - DAY + 140 * MIN + 2000, "c0");
  // One more version, read now: 202 in all, so two go.
  const full = join(r.root, "junit.xml");
  writeFileSync(full, '<testsuite><testcase name="t"/></testsuite>');
  utimesSync(full, (T0 + HOUR) / 1000, (T0 + HOUR) / 1000);
  assert.equal(ingestReports(db, r.root, cfg), 1);
  const kept = new Set((db.prepare("select hash from test_reports").all() as { hash: string }[]).map((x) => x.hash));
  assert.equal(kept.size, 200);
  assert.ok(!kept.has("late") && !kept.has("v1"), "c0's and c1's versions go: the oldest commits");
  assert.ok(kept.has("v2"), "c2's stays, though its report is older than the late one");
});

// @req DATA-5
test("100 report versions after v2.10 still leave the version v2.10 ran on", () => {
  const r = new Repo();
  const db = openStore(":memory:");
  const write = (text: string, at: number) => {
    const full = join(r.root, "coverage", "lcov.info");
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, text);
    utimesSync(full, at / 1000, at / 1000);
  };
  const cfg = { ...DEFAULTS, deploy: "main" };
  const rel = r.commit("release", { "src/a.ts": "0\n" }, T0);
  r.tag("v2.10.0", T0);
  r.tag("v2.10.1", T0);
  ingestGit(db, r.root, cfg);
  write("SF:src/a.ts\nLF:10\nLH:1\nend_of_record\n", T0 + MIN);
  ingestReports(db, r.root, cfg);
  // A hundred later versions, all on one later commit made before them.
  r.commit("next", { "src/a.ts": "1\n" }, T0 + HOUR);
  ingestGit(db, r.root, cfg);
  for (let i = 0; i < 100; i++) {
    write(`SF:src/a.ts\nLF:10\nLH:${(i % 9) + 2}\nend_of_record\nTN:${i}\n`, T0 + 2 * HOUR + i * MIN);
    ingestReports(db, r.root, cfg);
  }
  const kept = db.prepare("select rc.mapped_sha as sha from test_reports t join report_commits rc on rc.report = t.path || '@' || substr(t.hash, 1, 12)").all() as { sha: string }[];
  assert.equal(kept.length, 61, "the newest 60 and the release's");
  assert.equal(kept.filter((k) => k.sha === rel).length, 1);
  assert.equal((db.prepare("select count(*) as n from coverage_files").get() as { n: number }).n, 61);
});
