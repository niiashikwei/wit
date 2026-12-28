// The parts moved to 2.17. The user's scope decision of 24 Dec (12:55) moved three screens: the pipeline diagram
// (focus=ci: in Dependencies and Matrix), L4 with the Seesoft strips (ARCH-45's path#Owner.name
// opening L4: a level past L3) and the small multiples. The decision of 24 Dec (18:35) moved three more: Kubernetes
// objects as entities (CODE-35's reader ships), the prompt excerpt on the page (ARCH-44's server field ships) and
// History in offline snapshots (SNAP-5's server side ships). No shipped page may offer any of them (offer nothing
// the page can't do), and their requirement rows say they moved.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { PLUGIN, REPO } from "./hooks-helpers.ts";

/** Every file of the page's own source, and the built page, as [repo-relative path, text]. */
function pageTexts(): [string, string][] {
  const out: [string, string][] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(js|html|css)$/.test(name)) out.push([relative(REPO, p), readFileSync(p, "utf8")]);
    }
  };
  walk(join(PLUGIN, "web", "src"));
  const built = join(PLUGIN, "web", "dashboard.html");
  out.push([relative(REPO, built), readFileSync(built, "utf8")]);
  return out;
}

/** What would lead to a moved screen: asking History for the seesoft or multiples detail, a level past L3, or building a ci: focus. */
export const MOVED_217: [string, RegExp][] = [
  ["the Seesoft strips or L4 (the seesoft detail)", /\bseesoft\b/i],
  ["L4 (a level past L3, which path#Owner.name would open)", /\bL4\b|\[\s*4\s*,\s*["'`]|\blevel["'`]?\s*[:=]\s*(?:4\b|["'`](?:shape|lines)["'`])/],
  ["the small multiples (the multiples detail)", /["'`]multiples["'`]|detail=multiples/],
  ["the pipeline diagram (a ci: focus)", /focus=ci:|["'`]ci:["'`]?\s*\+|["'`]ci:[^"'`\s]/],
  ["Kubernetes objects as entities (their kind, keyline or k8s: focus)", /k8s-object|\bk8s:|\bKubernetes\b/i],
  ["the prompt excerpt (the commit panel's excerpt)", /\bcommit\??\.excerpt\b|["'`]excerpt["'`]|\{[^}]*\bexcerpt\b[^}]*\}\s*=\s*[\w.?]*commit\b/],
  ["History offline in a snapshot (a claim of offline step-through)", /\boffline\b[^\n]{0,60}\b(?:History|step|play)|\b(?:History|step|play)[^\n]{0,60}\boffline\b/i],
];

// @req ARCH-45 ARCH-46 ARCH-47 ARCH-44 SNAP-5 CODE-35
test("no shipped page offers a part moved to 2.17: no seesoft or multiples detail, no level past L3, no ci: focus, no Kubernetes entity, no commit excerpt, no offline History", () => {
  const found: string[] = [];
  for (const [path, text] of pageTexts()) for (const [what, re] of MOVED_217) if (re.test(text)) found.push(`${path}: ${what}`);
  assert.deepEqual(found, []);
});

// @req ARCH-45 ARCH-46 ARCH-47
test("the moved screens' requirement rows and not-e2e lines say they moved to 2.17, and ARCH-42 has no row", () => {
  const reqs = readFileSync(join(REPO, "REQUIREMENTS.md"), "utf8");
  const notE2e: { id: string; reason: string }[] = JSON.parse(readFileSync(join(PLUGIN, "test", "e2e", "not-e2e.json"), "utf8"));
  for (const id of ["ARCH-45", "ARCH-46", "ARCH-47"]) {
    const row = reqs.match(new RegExp(`^\\| ${id} \\| (.+) \\|$`, "m"));
    assert.ok(row, `${id} keeps its row`);
    assert.match(row[1]!, /moved to 2\.17 by the user's scope decision of 24 Dec/i, `${id}'s row says it moved`);
    assert.match(row[1]!, /no shipped page offers/, `${id}'s row says no page offers it`);
    const line = notE2e.find((n) => n.id === id);
    assert.ok(line, `${id} is in not-e2e.json`);
    assert.match(line.reason, /^screen moved to 2\.17 by the user's scope decision of 24 Dec/, `${id}'s not-e2e reason`);
  }
  assert.doesNotMatch(reqs, /^\| ARCH-42 \|/m, "the pipeline diagram has no row until 2.17 builds it");
});

// @req ARCH-45 ARCH-46 ARCH-47
test("the ci: focus pattern catches a built focus and passes Delivery's ci field", () => {
  const ci = MOVED_217.find(([what]) => what.startsWith("the pipeline diagram"))![1];
  for (const s of ['focus: "ci:build"', "'ci:' + job", "#code?pic=deps&focus=ci:deploy"]) assert.ok(ci.test(s), s);
  for (const s of ['ci: "CI"', "ci: { runs: 0 }", 'KIND_LABEL = { ci: "CI" }']) assert.ok(!ci.test(s), s);
});

// @req ARCH-45
test("the L4 pattern catches a level past L3, which path#Owner.name would open, and passes L0 to L3", () => {
  const l4 = MOVED_217.find(([what]) => what.startsWith("L4"))?.[1];
  assert.ok(l4, "L4 has a pattern of its own");
  for (const s of ['function: [3, "Symbol"], shape: [4, "Shape"]', '<span class="hx-level">L4 Shape</span>', 'level: "shape"', "level = 4"]) assert.ok(l4.test(s), s);
  for (const s of ['function: [3, "Symbol"]', "L${num} ${word}", 'level: "function"', 'tile("Shape", "Pyramid")', "XL4"]) assert.ok(!l4.test(s), s);
});

// @req ARCH-44 SNAP-5 CODE-35
test("the parts moved by the decision of 24 Dec (18:35): their rows and not-e2e lines say what moved, that no shipped page offers it and that the server side ships", () => {
  const reqs = readFileSync(join(REPO, "REQUIREMENTS.md"), "utf8");
  const notE2e: { id: string; reason: string }[] = JSON.parse(readFileSync(join(PLUGIN, "test", "e2e", "not-e2e.json"), "utf8"));
  const moved: [string, RegExp, RegExp][] = [
    ["CODE-35", /Kubernetes objects as entities/, /reader ships/],
    ["ARCH-41", /Kubernetes objects as entities/, /reader ships/],
    ["ARCH-44", /the excerpt on the page/, /server field ships/],
    ["SNAP-5", /History offline in a snapshot/, /server side ships/],
  ];
  for (const [id, what, ships] of moved) {
    const row = reqs.match(new RegExp(`^\\| ${id} \\| (.+) \\|$`, "m"));
    assert.ok(row, `${id} keeps its row`);
    assert.match(row[1]!, /moved to 2\.17 by the user's scope decision of 24 Dec \(18:35\)/i, `${id}'s row says it moved`);
    assert.match(row[1]!, what, `${id}'s row says what moved`);
    assert.match(row[1]!, /no shipped page offers/, `${id}'s row says no page offers it`);
    assert.match(row[1]!, ships, `${id}'s row says what ships`);
  }
  for (const id of ["CODE-35", "ARCH-44", "SNAP-5"]) {
    const line = notE2e.find((n) => n.id === id);
    assert.ok(line, `${id} is in not-e2e.json`);
    assert.match(line.reason, /^(?:screen|part) moved to 2\.17 by the user's scope decision of 24 Dec \(18:35\)/, `${id}'s not-e2e reason`);
    assert.doesNotMatch(line.reason, /then tags|until/, `${id}'s not-e2e reason waits for no lane`);
  }
  const def6 = reqs.match(/^\| DEF-6 \| (.+) \|$/m)![1]!;
  assert.match(def6, /Kubernetes objects are pending: moved to 2\.17 by the user's scope decision of 24 Dec \(18:35\)/, "the catalogue's pending kind says it moved");
});

// @req CODE-35 ARCH-44 SNAP-5
test("the 18:35 patterns catch a Kubernetes entity, the commit's excerpt and a claim of offline History, and pass the Coach's excerpts and the snapshot's own words", () => {
  const pat = (name: string) => MOVED_217.find(([what]) => what.startsWith(name))![1];
  const k8s = pat("Kubernetes");
  for (const s of ['kind: "k8s-object"', "focus=k8s:default/Deployment/web", 'KIND_LABEL["k8s-object"] = "Kubernetes object"', "Kubernetes manifests"]) assert.ok(k8s.test(s), s);
  for (const s of ['KIND_LABEL = { job: "CI job", stage: "Docker stage" }', "a Helm chart", "k8sish"]) assert.ok(!k8s.test(s), s);
  const ex = pat("the prompt excerpt");
  for (const s of ["page.commit.excerpt", "frame.commit?.excerpt", "const { sha, excerpt } = page.commit", 'pick(c, "excerpt")']) assert.ok(ex.test(s), s);
  for (const s of ["esc(p.excerpt)", "[p.excerpt, INTENT_LABEL[p.intent]]", "it reads counts and short excerpts from your Claude Code transcripts"]) assert.ok(!ex.test(s), s);
  const off = pat("History offline");
  for (const s of ["Step through History offline", "History works offline in this snapshot", "play the story offline"]) assert.ok(off.test(s), s);
  for (const s of ["the answers are embedded in the page, so it works offline and changes nothing.", "Not in this snapshot: this step; open it in Wit", "History was still being read: 40%"]) assert.ok(!off.test(s), s);
});
