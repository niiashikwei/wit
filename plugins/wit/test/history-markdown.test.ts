// Copy as Markdown (SNAP-6): History's summary as escaped Markdown, by one pure toMarkdown that hides
// prompt text and shows home as ~, never over MCP. A subject can't make the viewer fetch anything.
import assert from "node:assert/strict";
import { homedir } from "node:os";
import { test } from "node:test";
import { MD_MAX, mdText, toMarkdown } from "../src/analyze/history/markdown.ts";
import { type Attribution, type RangeItem, summarize, type SummaryInput } from "../src/analyze/history/summary.ts";

const AI: Attribution = { mark: "ai", label: "AI (Claude Code)", basis: "trailer" };
const NONE: Attribution = { mark: "none", label: "no AI mark", basis: null };
const sha = (c: string) => c.repeat(40);
let n = 0;
const item = (more: Partial<RangeItem> = {}): RangeItem => ({
  fid: `f${++n}`, class: "introduced", family: "cycles", rule: "file-cycle", severity: 1, blame: "exact", event: false,
  subjects: ["src/a.ts", "src/b.ts"], commit: { sha: sha("a"), subject: "feat: a and b", attribution: AI }, ...more,
});
const input = (more: Partial<SummaryInput> = {}): SummaryInput => ({
  range: { from: { sha: sha("0"), tag: "v2.10.1" }, to: { sha: sha("f"), tag: "v2.11.1" }, rule: 2, n: 10 },
  findings: [], commits: [], files: { a: [], b: [], changed: [] }, coverage: { lines: { a: null, b: null }, changedCode: null }, ...more,
});

// @req SNAP-6
test("mdText escapes what Markdown or HTML would act on, so a subject can't render an image, a link or a tag, and keeps it on one line", () => {
  assert.equal(mdText("![x](https://evil.example/p.png)"), "\\!\\[x\\](https://evil.example/p.png)");
  assert.equal(mdText("<img src=x onerror=alert(1)>"), "\\<img src=x onerror=alert(1)\\>");
  assert.equal(mdText("a_b *c* `d` | e \\ f\nsecond\r\nthird"), "a\\_b \\*c\\* \\`d\\` \\| e \\\\ f second third");
});

// @req SNAP-6 PRIV-8
test("toMarkdown: the range's label, the headline, the six sections with their counts and stories, each commit by its short SHA and AI mark; poisoned subjects escaped, no author, home as ~, prompt text hidden", () => {
  const home = homedir();
  const poisoned = { sha: sha("c"), subject: `fix: ![x](https://evil.example/p.png) <img src=x> in ${home}/repo`, attribution: NONE };
  const s = summarize(input({
    findings: [item(), item({ class: "fixed", family: "complexity", rule: "cyclomatic", subjects: [`${home}/repo/src/q.ts`], commit: poisoned })],
    files: { a: [], b: ["openapi.yaml"], changed: [{ ...poisoned, path: "openapi.yaml", change: "added" }] },
  }));
  const md = toMarkdown({ ...s, prompt: "secret prompt text" } as typeof s);
  assert.match(md, /^# What v2\.11 shipped \(v2\.10\.1 → v2\.11\.1, 10 commits\)\n\nv2\.10\.1 → v2\.11\.1: /);
  for (const title of ["Architecture", "Design", "Tests", "API", "Data", "Infra"]) assert.match(md, new RegExp(`^## ${title}`, "m"), title);
  assert.match(md, /^## Architecture: 0 → 1$/m);
  assert.match(md, /^- a cycle between src\/a\.ts and src\/b\.ts introduced in aaaaaaa \(aaaaaaa, AI \(Claude Code\)\): feat: a and b$/m);
  assert.match(md, /^## API: 0 → 0$/m, "its entities not read yet: its file still listed");
  assert.match(md, /^- added openapi\.yaml in ccccccc \(no AI mark\)/m);
  assert.ok(!/(?<!\\)[!<[\]]/.test(md.replace(/→/g, "")) && md.includes("\\!\\[x\\]"), "every !, <, [ and ] escaped");
  assert.ok(!md.includes(home) && md.includes("~/repo"), "home as ~");
  assert.ok(!md.includes("secret prompt text"));
  assert.ok(!/author|"Dev"/i.test(md));
});

// @req SNAP-6 ARCH-38
test("toMarkdown lists API's and Data's entities changed, each by its story, commit and mark, before their files, and says when the schema last changed", () => {
  const c = (k: string) => ({ sha: sha(k), subject: `feat: ${k} ![x](u)`, attribution: NONE });
  const ep = { eid: "e", kind: "endpoint" as const, key: "api:POST /x", label: "POST /x", source: "code" as const };
  const col = { eid: "c", kind: "column" as const, key: "db:sql:db.users.name", label: "users.name", source: null };
  const md = toMarkdown(summarize(input({
    files: { a: [], b: [], changed: [{ ...c("3"), path: "db/2.sql", change: "added" }] },
    entities: { a: [col], b: [ep], changes: [{ ...ep, class: "added", pos: 2, commit: c("2"), was: null }, { ...col, class: "removed", pos: 3, commit: c("3"), was: null }], last: c("3") },
  })));
  assert.match(md, /^## API: 0 → 1\n- endpoint POST \/x added in 2222222 \(2222222, no AI mark\): feat: 2 \\!\\\[x\\\]\(u\)$/m);
  assert.match(md, /^## Data: 0 → 0\n- column users\.name removed in 3333333: a Data event, by db\/2\.sql \(3333333, no AI mark\): feat: 3 .*\n- added db\/2\.sql in 3333333 \(no AI mark\): .*\nSchema last changed in 3333333 \(no AI mark\): feat: 3 /m);
});

// @req SNAP-6
test("toMarkdown stays within MD_MAX: past it, the rest of a long range's flags are counted, not listed", () => {
  const many = Array.from({ length: 2000 }, (_, i) => item({ subjects: [`src/${"deep/".repeat(10)}f${i}.ts`, `src/g${i}.ts`] }));
  const md = toMarkdown(summarize(input({ findings: many })));
  assert.ok(Buffer.byteLength(md) <= MD_MAX, `${Buffer.byteLength(md)} bytes`);
  assert.match(md, /^- \+\d+ more flags: open the range in Wit$/m);
  assert.equal(MD_MAX, 64 * 1024);
});

/** `n` endpoints a range added, each GET /<long><i> at its own commit 9…9 (its subject as given). */
function added(n: number, long: string, subject: string | null) {
  const b = Array.from({ length: n }, (_, i) => ({ eid: `e${i}`, kind: "endpoint" as const, key: `api:GET /${long}${i}`, label: `GET /${long}${i}`, source: "code" as const }));
  return { a: [], b, changes: b.map((e, i) => ({ ...e, class: "added" as const, pos: i, commit: { sha: sha("9"), subject, attribution: NONE }, was: null })), last: null };
}

// @req SNAP-6
test("toMarkdown with what a range may lack or have in plenty: a flag whose blame is pending names no commit, a commit with no subject read none, measured coverage its percent, and files past MD_MAX are counted", () => {
  const md = toMarkdown(summarize(input({
    findings: [item({ blame: "pending", commit: null }), item({ commit: { sha: sha("b"), subject: null, attribution: AI } })],
    coverage: { lines: { a: { value: 80, sha: sha("0"), before: 0 }, b: { value: 75, sha: sha("f"), before: 0 } }, changedCode: { value: 60, sha: sha("f"), before: 0 } },
    files: { a: [], b: [], changed: [...Array.from({ length: 3000 }, (_, i) => ({ sha: sha("d"), subject: "chore: schema", attribution: NONE, path: `db/migrations/${i}_${"x".repeat(20)}.sql`, change: "added" as const })), { sha: sha("e"), subject: null, attribution: NONE, path: "Dockerfile", change: "added" as const }] },
    entities: added(30, "", null),
  })));
  assert.match(md, /^- endpoint GET \/0 added in 9999999 \(9999999, no AI mark\)$/m, "an entity's commit with no subject reads none");
  assert.match(md, /^- \+\d+ more entities and files: open the range in Wit\n\n## Infra: 0 → 0$/m, "past MD_MAX, an entity section's files are counted with its entities, and the next section still starts");
  assert.match(md, /^- a cycle between src\/a\.ts and src\/b\.ts introduced \(blame pending\)$/m, "pending: no commit");
  assert.match(md, /^- a cycle between src\/a\.ts and src\/b\.ts introduced in bbbbbbb \(bbbbbbb, AI \(Claude Code\)\)$/m, "no subject");
  assert.match(md, /^Coverage: lines as of the report at A \(0000000\) \(80%\) → as of the report at B \(fffffff\) \(75%\); changed code \(A, B\], from the report at B \(fffffff\) \(60%\)$/m);
  assert.match(md, /^## Data: 0 → 0\n(?:- added .*\n)+- \+\d+ more entities and files: open the range in Wit$/m);
  const crowded = toMarkdown(summarize(input({ entities: added(3000, "y".repeat(20), "feat: many") })));
  assert.match(crowded, /^- \+\d+ more entities and files: open the range in Wit$/m, "and its entities past MD_MAX are counted");
  assert.ok(Buffer.byteLength(md) <= MD_MAX);
});

// @req SNAP-6 SNAP-5 PRIV-8
test("toMarkdown for an export: History still being read is said first, bounded blame names A as an export's, prompts kept only when asked, and each commit's author only from an authors map", () => {
  const s = summarize(input({ findings: [item({ blame: "bounded", commit: { sha: sha("c"), subject: "fix: the bug in `x`", attribution: NONE } }), item()] }));
  const plain = toMarkdown(s);
  assert.match(plain, /introduced at or before ccccccc /, "the page's own: as it was");
  const untagged = summarize(input({ range: { from: { sha: sha("0"), tag: null }, to: { sha: sha("f"), tag: "v2.11.1" }, rule: null, n: 10 }, findings: [item({ blame: "bounded" })] }));
  assert.match(toMarkdown(untagged, undefined, { exported: true }), /at or before 0000000 \(earlier history wasn't read for this export\)/, "A with no tag: its short SHA");
  const md = toMarkdown({ ...s, headline: { ...s.headline, text: "the headline" } }, undefined, { exported: true, reading: 37, authors: { [sha("a").slice(0, 12)]: "Ada [x](y)" } });
  assert.match(md, /^History was still being read: 37%\n\n# What v2\.11 shipped/);
  assert.match(md, /^- a cycle between src\/a\.ts and src\/b\.ts introduced at or before v2\.10\.1 \(earlier history wasn't read for this export\) \(ccccccc, no AI mark\)/m);
  assert.match(md, /\(aaaaaaa, AI \(Claude Code\), by Ada \\\[x\\\]\(y\)\)/, "an author named, escaped");
  assert.doesNotMatch(md, /ccccccc, no AI mark, by/, "none for a commit the map doesn't name");
  // With --with-prompts, each commit's prompt excerpt from an excerpts map, escaped; none without one.
  const ex = toMarkdown(s, undefined, { exported: true, excerpts: { [sha("a").slice(0, 12)]: "make *a* and b" } });
  assert.match(ex, /\(aaaaaaa, AI \(Claude Code\)\): feat: a and b; prompt “make \\\*a\\\* and b”$/m);
  assert.match(ex, /\(ccccccc, no AI mark\): fix: the bug in \\`x\\`$/m, "none for a commit the map doesn't name");
});
