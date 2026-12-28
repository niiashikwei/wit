// The scripted snapshot diff (2.16 §8's gate): a page 2.16 didn't merge changes, against 2.15's pin, only by the
// removed tabs and its links retargeted to their new homes, besides the named 2.16 changes every page carries
// (the h1 naming its View, Code's Delivery View, the cost chip's "since start"). Anything else is reported.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { MERGED_PAGES, pageOf, snapshotDiff } from "../../../scripts/snapshot-diff-lib.ts";
import { DIR, main } from "../../../scripts/snapshot-diff.ts";

const OLD = `- banner:
  - tablist "Dashboard views":
    - tab "Overview"
    - tab "Flow"
    - tab "Code"
    - tab "Setup"
    - tab "Discover"
  - 'button "Wit''s own tokens: 0 ($0) in the last hour"'
- main:
  - heading "Code" [level=1]
  - navigation "View":
    - link "Tests":
      - /url: "#code?pic=tests"
  - row "Deploy frequency 4.0/wk See it over time in Flow":
    - link "See it over time in Flow":
      - /url: "#flow"
  - paragraph: 3 hooks ran`;

const NOW = `- banner:
  - tablist "Dashboard views":
    - tab "Overview"
    - tab "Code"
  - 'button "Wit cost: about 0 tokens ($0) in the last hour, and about 0 ($0) since proj''s start on 1 Jun"'
- main:
  - heading "Code › Tests" [level=1]
  - navigation "View":
    - link "Tests":
      - /url: "#code?pic=tests"
    - link "Delivery":
      - /url: "#code?pic=delivery"
  - row "Deploy frequency 4.0/wk See delivery":
    - link "See delivery":
      - /url: "#code?pic=delivery"
  - paragraph: 3 hooks ran`;

// @req UI-35 QUAL-11
test("a page 2.16 didn't merge may change only by the removed tabs, its retargeted links and the named 2.16 changes", () => {
  const d = snapshotDiff(OLD, NOW);
  assert.deepEqual(d.unexplained, []);
  assert.deepEqual(d.removedTabs, ["Flow", "Setup", "Discover"]);
  assert.equal(d.retargeted, 3, "the row, the link's words and its URL");
  assert.equal(d.named, 6, "both sides of the chip and of the h1, and Delivery's two lines");
});

// @req UI-35 QUAL-11
test("a link to an old tab keeps its design in the link and takes its new home's name: Flow is Delivery, Setup is Practices › Tools, Discover is Improvements", () => {
  const old = `- navigation "Related":
  - link "Flow":
    - /url: "#flow?paradigm=samsara"
  - link "Setup":
    - /url: "#setup"
  - link "Discover":
    - /url: "#discover"`;
  const now = `- navigation "Related":
  - link "Delivery":
    - /url: "#code?paradigm=samsara&pic=delivery"
  - link "Practices › Tools":
    - /url: "#practices?pic=tools"
  - link "Improvements":
    - /url: "#improvements"
  - link "Delivery":
    - /url: "#code?paradigm=matrix&pic=delivery"`;
  const d = snapshotDiff(old, now);
  assert.deepEqual(d.unexplained, [], "Code's Delivery View keeps the design in its link too");
  assert.deepEqual([d.retargeted, d.named], [6, 2]);
});

// @req UI-35 QUAL-11
test("Matrix's gauge counts the views by VIEWS, and 2.15's lines its pins never took (Dependencies' Layers nav, ARCH-39; the Map's kinds, ARCH-41) are named too", () => {
  const old = `- 'button "Mainframe : The ten views"'
- paragraph: 6 more kinds, none here
- img "graph"`;
  const now = `- 'button "Mainframe : The seven views"'
- paragraph: 8 more kinds, none here
- navigation "Layers":
  - link "By import":
    - /url: "#code?paradigm=samsara&pic=deps"
  - link "By role":
    - /url: "#code?paradigm=samsara&pic=deps&layers=role"
- img "graph"`;
  const d = snapshotDiff(old, now);
  assert.deepEqual(d.unexplained, []);
  assert.equal(d.named, 9, "two old lines, seven new");
  assert.deepEqual(snapshotDiff(old, now.replace("Layers", "Colours")).unexplained, ['+ - navigation "Colours":']);
});

// @req UI-35 QUAL-11
test("the snapshot diff reports any other change, a dropped line or a changed number, with its side", () => {
  const now = NOW.replace("3 hooks ran", "4 hooks ran").replace('    - tab "Overview"\n', "");
  const d = snapshotDiff(OLD, now);
  assert.deepEqual(d.unexplained, ['-     - tab "Overview"', "-   - paragraph: 3 hooks ran", "+   - paragraph: 4 hooks ran"]);
  // Which pages it judges: the ones 2.16 didn't merge; Overview, Practices, Improvements, Code › Delivery and the Glossary it did.
  assert.deepEqual(["classic-cost-main.yml", "samsara-code-tests-header.yml", "matrix-coach-main.yml", "classic-overview-main.yml", "classic-practices-tools-main.yml", "classic-code-delivery-main.yml", "classic-glossary-main.yml", "classic-improvements-next-main.yml"].map((f) => MERGED_PAGES.has(pageOf(f))), [false, false, false, true, true, true, true, true]);
  assert.equal(pageOf("hybrid-code-deps-main.yml"), "code-deps");
});

// The CLI (`npm run snapshot:diff -- [<ref>]`): it judges each unmerged page's pin against the same file at <ref>, and
// fails rather than pass vacuously: on a ref this checkout doesn't have, and when no pin was there to judge.
const roots: string[] = [];
after(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })));
const ENV = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
/** A repository whose first commit (tagged `old`) holds `pins` under the snapshot folder; `rest` is put in the work tree after it. */
function pinRepo(pins: Record<string, string>, rest: Record<string, string | null> = {}) {
  const root = mkdtempSync(join(tmpdir(), "wit-snapdiff-"));
  roots.push(root);
  const git = (...args: string[]) => execFileSync("git", ["-c", "commit.gpgsign=false", ...args], { cwd: root, env: ENV });
  const put = (files: Record<string, string | null>) => { mkdirSync(join(root, DIR), { recursive: true }); for (const [f, t] of Object.entries(files)) t === null ? unlinkSync(join(root, DIR, f)) : writeFileSync(join(root, DIR, f), t); };
  git("init", "-q", "-b", "main");
  writeFileSync(join(root, "README.md"), "x\n");
  put(pins);
  git("add", "-A");
  git("commit", "-q", "-m", "old");
  git("tag", "old");
  put(rest);
  const said: string[] = [];
  return { run: (...argv: string[]) => ({ code: main(root, argv, (l) => said.push(l)), said: said.splice(0) }) };
}

// @req UI-35 QUAL-11
test("the snapshot diff CLI judges each unmerged page's pin present at the ref, skips merged pages and pins new since it, and exits 1 on anything unexplained", () => {
  const r = pinRepo({ "classic-cost-main.yml": OLD, "classic-coach-main.yml": OLD, "classic-overview-main.yml": OLD }, { "classic-cost-main.yml": NOW, "classic-coach-main.yml": NOW, "classic-overview-main.yml": "anything", "classic-code-tests-main.yml": "new since the ref", "notes.txt": "not a pin" });
  assert.deepEqual(r.run("old"), { code: 0, said: ["2 pins of unmerged pages judged against old; 0 with unexplained changes"] });
  writeFileSync(join(roots.at(-1)!, DIR, "classic-coach-main.yml"), NOW.replace("3 hooks ran", "4 hooks ran"));
  assert.deepEqual(r.run("old"), { code: 1, said: ["classic-coach-main.yml: 2 unexplained", "  -   - paragraph: 3 hooks ran", "  +   - paragraph: 4 hooks ran", "2 pins of unmerged pages judged against old; 1 with unexplained changes"] });
});

// @req UI-35 QUAL-11
test("the snapshot diff CLI fails on a ref this checkout doesn't have, on no pin to judge and on extra arguments, rather than pass judging nothing", () => {
  const r = pinRepo({ "classic-overview-main.yml": OLD }, { "classic-cost-main.yml": NOW });
  assert.deepEqual(r.run("nosuchref"), { code: 2, said: ["No commit nosuchref here to judge against: fetch it, or name a ref this checkout has."] });
  assert.deepEqual(r.run("old"), { code: 1, said: ["No pin of an unmerged page was there at old to judge against, so nothing was judged."] });
  assert.deepEqual(r.run("old", "extra"), { code: 2, said: ["Usage: node scripts/snapshot-diff.ts [<ref>]"] });
  // The default ref is the 2.15 tip the join replayed.
  assert.deepEqual(r.run().said, ["No commit r215-3 here to judge against: fetch it, or name a ref this checkout has."]);
});

// @req UI-35 QUAL-11
test("run as a script, the snapshot diff exits with main's code, and the test script holds it to the coverage gates", () => {
  const cli = join(import.meta.dirname, "..", "..", "..", "scripts", "snapshot-diff.ts");
  const run = spawnSync(process.execPath, [cli, "nosuchref-for-the-test"], { encoding: "utf8", cwd: tmpdir() });
  assert.deepEqual([run.status, run.stdout], [2, "No commit nosuchref-for-the-test here to judge against: fetch it, or name a ref this checkout has.\n"]);
  const pkg = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "package.json"), "utf8"));
  for (const f of ["scripts/snapshot-diff.ts", "scripts/snapshot-diff-lib.ts"]) {
    assert.ok(pkg.scripts.test.includes(`--test-coverage-include='${f}'`), `${f} is in the coverage include`);
    assert.match(pkg.scripts.test, new RegExp(`branch-gate\\.ts coverage/v8 .*${f.replace(/[.]/g, "\\.")}`), `${f} is in the branch gate`);
  }
});
