// History's summary on the page (ARCH-27, SNAP-6; web/src/history/summary.js): the server's headline with its
// one action, the six sections in its order with its counts, each flag in its rank (never ranked again here),
// the drill section → item → commits → Show me, whose link sets the focus, the Map's filter and the selection;
// API and Data as entities (ARCH-38) with their files and Data's last schema change, every section but Infra
// "reading… k%" until complete; the same tree as a table; and Copy as Markdown, which reads the page's Markdown for the range and writes it
// with the clipboard it is given.
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderCodeDetails } from "../web/src/code/view.js";
import { hsCopy, hsPanel, hsShowOf, hsTable, hsToggle } from "../web/src/history/summary.js";
import { codeCtx } from "../web/src/nav.js";
import { CODEBASE } from "./helpers/paradigmFixture.ts";

const SHA = (c: string) => c.repeat(40).slice(0, 40);
const none = { mark: "none", label: "no AI mark", basis: null };
const commit = (c: string, subject: string | null, attribution: object = none, via?: string) => ({ sha: SHA(c), subject, attribution, ...(via ? { via: SHA(via) } : {}) });
const flag = (rank: number, fid: string, cls: string, family: string, story: string, subjects: string[], c: object | null, more: object = {}) => ({ rank, fid, class: cls, family, rule: "r", severity: 2, blame: "exact", event: false, subjects, commit: c, section: "x", story, ...more });
const billing = flag(1, "s2", "introduced", "cycles", "a cycle between src/billing/invoice.ts and src/billing/tax.ts introduced in aaaaaaa", ["src/billing/invoice.ts", "src/billing/tax.ts"], commit("a", "feat: tax <reads> invoices"));
const api = flag(6, "s1", "carried", "cycles", "a cycle between src/api/handler.ts and src/api/auth.ts introduced at or before bbbbbbb", ["src/api/handler.ts", "src/api/auth.ts"], commit("b", "chore: work 11"), { blame: "bounded" });
const noTest = flag(2, "22604789d67e5f2b", "introduced", "tdd", "code changed with no test in src/billing/tax.ts introduced in ccccccc", ["src/billing/tax.ts"], commit("c", "fix: tax", { mark: "ai", label: "AI (Claude Code)", basis: "trailer" }), { event: true });
const worse = flag(3, "f00d", "worse", "complexity", "complexity over 10 in src/a.ts#run worse since ddddddd", ["src/a.ts#run"], commit("e", null, { mark: "ai", label: "AI (Codex CLI)", basis: "linked session", confidence: 0.8 }), { worseSince: SHA("d"), muted: true });
const fixed = flag(7, "f1x", "fixed", "solid", "s fixed in fffffff", ["lib/big.ts"], commit("f", "refactor", { mark: "mixed", label: "AI (Claude Code) in 1 of 3 side commits", basis: "via merge", sides: { marked: 1, of: 3 } }, "9"));
const pending = flag(8, "p3nd", "reintroduced", "coupling", "a hub at src/core reintroduced (blame pending)", ["src/core"], null, { blame: "pending" });
const file = { sha: SHA("7"), subject: "feat: openapi", attribution: none, path: "openapi.yaml", change: "modified" };
const migration = { sha: SHA("8"), subject: "feat: amount", attribution: none, path: "db/4_amount.sql", change: "added" };
const entity = (key: string, kind: string, label: string, cls: string, story: string, c: object, more: object = {}) => ({ rank: 0, section: key.startsWith("api:") ? "api" : "data", key, kind, label, class: cls, sources: [], was: null, event: false, migrations: [], commit: c, story, ...more });
const postInvoices = entity("api:POST /invoices", "endpoint", "POST /invoices", "added", "endpoint POST /invoices added in 7777777 (code and OpenAPI)", commit("7", "feat: create <invoices>"), { sources: ["code", "openapi"] });
const dropName = entity("db:sql:db.customers.name", "column", "customers.name", "removed", "column customers.name removed in 8888888: a Data event, by db/4_amount.sql", commit("8", "feat: amount"), { event: true, migrations: ["db/4_amount.sql"] });
const renamed = entity("db:sql:db.invoices.amount", "column", "invoices.amount", "changed", "column invoices.amount renamed from total in 8888888", commit("8", "feat: amount", { mark: "ai", label: "AI (Claude Code)", basis: "trailer" }), { was: "invoices.total" });
const cov = (v: number | null, label: string) => ({ value: v, label });
const section = (id: string, title: string, change: string, items: object[], more: object = {}) => ({ id, title, a: 0, b: 0, muted: { a: 0, b: 0 }, change, items, events: 0, ...more });
/** A page answer as the server gives it: the frame, the range echo, the headline and the summary. Items arrive in rank order within a section (here deliberately not, to show none is re-ranked). */
const page = (readiness = "complete", read = readiness === "complete" ? 100 : 40) => ({
  ready: true,
  readiness,
  read,
  range: { from: { sha: SHA("1"), tag: "v2.10.1" }, to: { sha: SHA("2"), tag: "v2.11.1" }, label: "v2.10.1 → v2.11.1 (10 commits)" },
  headline: readiness === "complete" ? "v2.10.1 → v2.11.1: 5 more flags than were fixed; a cycle <between> them" : null,
  summary: {
    range: { label: "v2.10.1 → v2.11.1 (10 commits)" },
    sections: [
      section("architecture", "Architecture", "1 → 2", [api, billing, pending]),
      section("design", "Design", "1 (1 muted) → 2 (1 muted)", [worse, fixed]),
      section("tests", "Tests", "0 → 0", [noTest], { events: 1, coverage: { lines: { a: cov(80, "as of the report at A (1111111)"), b: cov(null, "not measured at B") }, changedCode: cov(null, "not measured") } }),
      section("api", "API", "1 → 2", [], { files: [file], entities: [postInvoices] }),
      section("data", "Data", "2 → 2", [], { events: 1, files: [migration], entities: [dropName, renamed], last: commit("8", "feat: amount") }),
      section("infra", "Infra", "No change", [], { files: [], entities: [] }),
    ],
  },
});
const href = (focus: string | null, to: { only?: string | null; sel?: string | null }) => `#code?focus=${focus ?? ""}&only=${to.only ?? ""}&sel=${to.sel ?? ""}`;
const attr = (html: string, id: string, name: string) => html.match(new RegExp(`id="${id}"[^>]*?\\s${name}="([^"]*)"`))?.[1] ?? html.match(new RegExp(`\\s${name}="([^"]*)"[^>]*?id="${id}"`))?.[1] ?? null;
const between = (html: string, from: string, to: string) => html.slice(html.indexOf(from), to ? html.indexOf(to, html.indexOf(from)) : undefined);

// @req ARCH-27
test("Show me: the focus is what holds every subject (a folder, or a function's file), the filter the flag's family when the Map draws it, the selection its first subject", () => {
  assert.deepEqual(hsShowOf(["src/billing/invoice.ts", "src/billing/tax.ts"], "cycles"), { focus: "src/billing", only: "cycles", sel: "src/billing/invoice.ts" });
  assert.deepEqual(hsShowOf(["src/api/x.ts", "src/store/deep/y.ts"], "coupling"), { focus: "src", only: "coupling", sel: "src/api/x.ts" });
  assert.deepEqual(hsShowOf(["src/api", "src/store"], "cycles"), { focus: "src", only: "cycles", sel: "src/api" }, "a module cycle's modules are selected in their parent");
  assert.deepEqual(hsShowOf(["src/a.ts#run"], "complexity"), { focus: "src/a.ts", only: "complexity", sel: "src/a.ts#run" }, "a function is selected among its file's functions");
  assert.deepEqual(hsShowOf(["lib/C#/x.cs#Owner.run", "lib/C#/y.cs"], "complexity"), { focus: "lib/C#", only: "complexity", sel: "lib/C#/x.cs#Owner.run" }, "a # in a folder's name is the folder's");
  assert.deepEqual(hsShowOf(["README.ts", "src/a.ts"], "tests"), { focus: null, only: null, sel: "README.ts" }, "the Map draws no glyph for a guardrail's tests family: no filter; the root is no focus");
  assert.deepEqual(hsShowOf(["src/a.ts"], "tdd").only, "tdd", "History's Map draws test-first (2.13)");
  assert.deepEqual(hsShowOf(["src/ab/x.ts", "src/abc/y.ts"], "solid"), { focus: "src", only: "solid", sel: "src/ab/x.ts" }, "folders compare by segment, not by letters");
  assert.deepEqual(hsShowOf([], "cycles"), { focus: null, only: "cycles", sel: null });
});

// @req ARCH-27
test("the drill's open set: a key toggles, the others kept in their order", () => {
  assert.deepEqual(hsToggle([], "s:architecture"), ["s:architecture"]);
  assert.deepEqual(hsToggle(["s:architecture", "i:s2"], "s:architecture"), ["i:s2"]);
  assert.deepEqual(hsToggle(undefined, "i:s2"), ["i:s2"]);
});

// @req ARCH-27 ARCH-38
test("the panel: the server's headline and its one action, ▶ Play the story, at the range's first commit; six sections in its order with its counts and events, closed; Copy as Markdown", () => {
  const html = hsPanel(page(), { open: [], play: "0123456789ab", href });
  assert.match(html, /<div class="hs-lead"><p class="hs-head">v2\.10\.1 → v2\.11\.1: 5 more flags than were fixed; a cycle &lt;between&gt; them<\/p><button type="button" id="hs-play" class="btn" data-at="0123456789ab">▶ Play the story<\/button><\/div>/);
  assert.deepEqual([...html.matchAll(/<span class="hs-t">([^<]+)<\/span> <span class="hs-c">([^<]+)</g)].map((m) => `${m[1]}: ${m[2]}`), [
    "Architecture: 1 → 2",
    "Design: 1 (1 muted) → 2 (1 muted)",
    "Tests: 0 → 0 · 1 event",
    "API: 1 → 2",
    "Data: 2 → 2 · 1 event · ",
    "Infra: No change",
  ]);
  assert.match(html, /<span class="hs-c">2 → 2 · 1 event · <span class="hs-last">schema last changed in <code>8888888<\/code><\/span><\/span>/, "Data says when the schema last changed");
  assert.deepEqual(["aria-expanded", "aria-controls", "data-hs"].map((k) => attr(html, "hs-d-architecture", k)), ["false", "hs-architecture", "s:architecture"]);
  assert.match(html, /<ul id="hs-architecture" class="hs-items plain" hidden><\/ul>/, "a closed section lists nothing");
  assert.match(html, /<button type="button" id="hs-copy" class="btn">Copy as Markdown<\/button>/);
  const events = hsPanel({ ...page(), summary: { ...page().summary, sections: [section("tests", "Tests", "0 → 0", [], { events: 4 })] } }, { open: [], play: null, href });
  assert.match(events, /0 → 0 · 4 events/);
  assert.ok(!events.includes("hs-play"), "no playhead to start from, no Play");
});

// @req ARCH-27 ARCH-38
test("a section opened: its flags in the server's order, each with its rank, class, story and muted state, closed; Tests its coverage; a file section its files; an empty one says so", () => {
  const html = hsPanel(page(), { open: ["s:architecture", "s:design", "s:tests", "s:api", "s:data"], play: null, href });
  const arch = between(html, 'id="hs-architecture"', "</ul></li>");
  assert.deepEqual([...arch.matchAll(/<span class="hs-rank">#(\d+)<\/span> <span class="hs-cls">(\w+)<\/span> <span class="hs-story">([^<]+)<\/span>/g)].map((m) => [m[1], m[2], m[3]]), [
    ["6", "carried", api.story],
    ["1", "introduced", billing.story],
    ["8", "reintroduced", pending.story],
  ], "the order given, never ranked again");
  assert.deepEqual(["aria-expanded", "aria-controls", "data-hs"].map((k) => attr(html, "hs-d-i-s2", k)), ["false", "hs-i-s2", "i:s2"]);
  assert.match(html, /<div id="hs-i-s2" class="hs-more" hidden><\/div>/);
  assert.match(between(html, 'id="hs-design"', "</ul></li>"), /<span class="hs-muted">muted<\/span>/);
  assert.match(html, /<li class="hs-cov meta">Coverage: lines as of the report at A \(1111111\) \(80%\) → not measured at B; changed code not measured<\/li>/);
  const files = between(html, 'id="hs-api"', "</ul></li>");
  assert.match(files, /<li class="hs-item hs-entity" data-key="api:POST \/invoices"><button type="button" class="hs-d" id="hs-d-e-api-0" data-hs="e:api:0" aria-expanded="false" aria-controls="hs-e-api-0"><span class="hs-cls">added<\/span> <span class="hs-story">endpoint POST \/invoices added in 7777777 \(code and OpenAPI\)<\/span><\/button>/, "an entity first");
  assert.match(files, /<li class="hs-item hs-file"><button type="button" class="hs-d" id="hs-d-f-api-0" data-hs="f:api:0" aria-expanded="false" aria-controls="hs-f-api-0"><span class="hs-cls">modified<\/span> <span class="hs-story">openapi\.yaml<\/span><\/button>/, "then its files");
  const data = between(html, 'id="hs-data"', "</ul></li>");
  assert.deepEqual([...data.matchAll(/data-key="([^"]+)"/g)].map((m) => m[1]), [dropName.key, renamed.key], "the server's order");
  assert.match(hsPanel(page(), { open: ["s:infra"], play: null, href }), /<li class="meta">No CI job, Docker stage, compose service, Terraform resource or file of this kind changed in this range\.<\/li>/, "Infra as entities (2.15, ARCH-41)");
  const job = { rank: 1, section: "infra", key: "ci:.github/workflows/ci.yml#test", kind: "job", label: ".github/workflows/ci.yml#test", class: "added", sources: [], was: null, event: false, migrations: [], commit: { sha: "7".repeat(40), subject: "ci", attribution: { mark: "none", label: "no AI mark", basis: null } }, story: "CI job .github/workflows/ci.yml#test added in 7777777" };
  const infra = hsPanel({ ...page(), summary: { ...page().summary, sections: [section("infra", "Infra", "1 → 2", [], { files: [], entities: [job] })] } }, { open: ["s:infra"], play: null, href });
  assert.match(infra, /<span class="hs-t">Infra<\/span> <span class="hs-c">1 → 2<\/span>/);
  assert.match(infra, /<li class="hs-item hs-entity" data-key="ci:\.github\/workflows\/ci\.yml#test">[^]*<span class="hs-story">CI job \.github\/workflows\/ci\.yml#test added in 7777777<\/span>/);
  const quiet = hsPanel({ ...page(), summary: { ...page().summary, sections: [section("api", "API", "No change", [], { files: [], entities: [] })] } }, { open: ["s:api"], play: null, href });
  assert.match(quiet, /<span class="hs-t">API<\/span> <span class="hs-c">No change<\/span>/);
  assert.match(quiet, /<li class="meta">No endpoint or file of this kind changed in this range\.<\/li>/);
  const noData = hsPanel({ ...page(), summary: { ...page().summary, sections: [section("data", "Data", "No change", [], { files: [], entities: [], last: null })] } }, { open: ["s:data"], play: null, href });
  assert.match(noData, /<li class="meta">No table, column or file of this kind changed in this range\.<\/li>/);
  assert.ok(!noData.includes("hs-last"), "no schema change to name");
  const empty = hsPanel({ ...page(), summary: { ...page().summary, sections: [section("design", "Design", "No change", [])] } }, { open: ["s:design"], play: null, href });
  assert.match(empty, /<li class="meta">No flags in this range\.<\/li>/);
});

// @req ARCH-27 ARCH-38 PRIV-8
test("an item opened: the commits it names (introduced, at or before, reintroduced, fixed, via merge, worse since, blame pending), each with its masked subject and AI mark with its basis, never an author; and Show me", () => {
  const html = hsPanel(page(), { open: ["s:architecture", "s:design", "s:tests", "s:api", "i:s2", "i:s1", "i:p3nd", "i:f00d", "i:f1x", "i:22604789d67e5f2b", "f:api:0"], play: null, href });
  const commits = (id: string) => [...between(html, `id="${id}"`, "</div>").matchAll(/<li class="hs-commit">(.*?)<\/li>/g)].map((m) => m[1]);
  assert.deepEqual(commits("hs-i-s2"), ["introduced in <code>aaaaaaa</code> “feat: tax &lt;reads&gt; invoices” · no AI mark"]);
  assert.deepEqual(commits("hs-i-s1"), ["introduced at or before <code>bbbbbbb</code> “chore: work 11” · no AI mark"]);
  assert.deepEqual(commits("hs-i-p3nd"), ["reintroduced: blame pending, History is still reading earlier commits"]);
  assert.deepEqual(commits("hs-i-f00d"), ["introduced in <code>eeeeeee</code> · AI (Codex CLI) (linked session, 80%)", "worse since <code>ddddddd</code>"]);
  assert.deepEqual(commits("hs-i-f1x"), ["fixed in <code>fffffff</code> (via merge of <code>9999999</code>) “refactor” · AI (Claude Code) in 1 of 3 side commits (via merge)"]);
  assert.deepEqual(commits("hs-i-22604789d67e5f2b"), ["introduced in <code>ccccccc</code> “fix: tax” · AI (Claude Code) (trailer)"]);
  assert.deepEqual(commits("hs-f-api-0"), ["modified in <code>7777777</code> “feat: openapi” · no AI mark"]);
  const ents = hsPanel(page(), { open: ["s:api", "s:data", "e:api:0", "e:data:1"], play: null, href });
  const eCommits = (id: string) => [...between(ents, `id="${id}"`, "</div>").matchAll(/<li class="hs-commit">(.*?)<\/li>/g)].map((m) => m[1]);
  assert.deepEqual(eCommits("hs-e-api-0"), ["added in <code>7777777</code> “feat: create &lt;invoices&gt;” · no AI mark"]);
  assert.deepEqual(eCommits("hs-e-data-1"), ["changed in <code>8888888</code> “feat: amount” · AI (Claude Code) (trailer)"]);
  assert.match(between(ents, 'id="hs-e-api-0"', "</div>"), /<a class="hs-show" href="#code\?focus=api:POST \/invoices&amp;only=&amp;sel=api:POST \/invoices">Show me<\/a>/, "Show me opens the entity's key on the Map, selected");
  assert.match(between(ents, 'id="hs-e-data-1"', "</div>"), /href="#code\?focus=db:sql:db\.invoices\.amount&amp;only=&amp;sel=db:sql:db\.invoices\.amount">Show me/);
  assert.match(between(html, 'id="hs-i-s2"', "</div>"), /<a class="hs-show" href="#code\?focus=src\/billing&amp;only=cycles&amp;sel=src\/billing\/invoice\.ts">Show me<\/a>/);
  assert.match(between(html, 'id="hs-i-22604789d67e5f2b"', "</div>"), /href="#code\?focus=src\/billing&amp;only=tdd&amp;sel=src\/billing\/tax\.ts">Show me/, "History's Map filters by test-first");
  assert.match(between(html, 'id="hs-f-api-0"', "</div>"), /href="#code\?focus=&amp;only=&amp;sel=openapi\.yaml">Show me/, "a file selects its own cell");
  assert.equal(attr(html, "hs-d-i-s2", "aria-expanded"), "true");
});

// @req ARCH-27 ARCH-38
test("before History has read the range: no headline, every section but Infra reads \"reading… k%\" and doesn't drill; no Copy; nothing with no summary", () => {
  const html = hsPanel(page("tier0"), { open: ["s:architecture"], play: "0123456789ab", href });
  assert.ok(!html.includes("hs-lead") && !html.includes("hs-play"), "no headline, no Play");
  assert.match(html, /<li class="hs-sec" data-section="architecture"><span class="hs-t">Architecture<\/span> <span class="hs-c">reading… 40%<\/span><\/li>/);
  assert.match(html, /<li class="hs-sec" data-section="api"><span class="hs-t">API<\/span> <span class="hs-c">reading… 40%<\/span><\/li>/, "API and Data read until the fold reaches B, never No change");
  assert.match(html, /<li class="hs-sec" data-section="data"><span class="hs-t">Data<\/span> <span class="hs-c">reading… 40%<\/span><\/li>/);
  assert.match(hsPanel(page("tier2", 0), { open: [], play: null, href }), /<span class="hs-c">reading… 0%<\/span>/);
  assert.match(hsPanel({ ...page("tier0"), read: undefined }, { open: [], play: null, href }), /<span class="hs-c">reading… 0%<\/span>/, "an answer from before 2.14 reads 0%");
  assert.ok(!html.includes("hs-copy"), "nothing whole to copy yet");
  assert.equal(hsPanel({ ...page(), summary: null }, { open: [], play: null, href }), "");
  assert.equal(hsPanel(undefined, { open: [], play: null, href }), "");
});

// @req ARCH-27 ARCH-38
test("As table: the same tree, every level open: a row per section, then a row per flag (rank, class, story, commit, mark, Show me), entity or file, by the server's order", () => {
  const html = hsTable(page(), { href });
  assert.match(html, /<table class="hs-tbl" id="hs-table"><caption>History, v2\.10\.1 → v2\.11\.1 \(10 commits\), as a table<\/caption>/);
  assert.match(html, /<thead><tr><th scope="col">Rank<\/th><th scope="col">Class<\/th><th scope="col">Flag or file<\/th><th scope="col">Commit<\/th><th scope="col">AI mark<\/th><th scope="col">Show me<\/th><\/tr><\/thead>/);
  const rows = [...html.matchAll(/<tr>(.*?)<\/tr>/g)].slice(1).map((m) => m[1]!.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|").replace(/^\||\|$/g, ""));
  assert.deepEqual(rows, [
    "Architecture: 1 → 2",
    `#6|carried|${api.story}|bbbbbbb “chore: work 11”|no AI mark|Show me`,
    `#1|introduced|${billing.story}|aaaaaaa “feat: tax &lt;reads&gt; invoices”|no AI mark|Show me`,
    `#8|reintroduced|${pending.story}|blame pending|–|Show me`,
    "Design: 1 (1 muted) → 2 (1 muted)",
    `#3|worse (muted)|${worse.story}|eeeeeee|AI (Codex CLI) (linked session, 80%)|Show me`,
    `#7|fixed|${fixed.story}|fffffff “refactor”|AI (Claude Code) in 1 of 3 side commits (via merge)|Show me`,
    "Tests: 0 → 0 · 1 event",
    `#2|introduced|${noTest.story}|ccccccc “fix: tax”|AI (Claude Code) (trailer)|Show me`,
    "API: 1 → 2",
    "–|added|endpoint POST /invoices added in 7777777 (code and OpenAPI)|7777777 “feat: create &lt;invoices&gt;”|no AI mark|Show me",
    "–|modified|openapi.yaml|7777777 “feat: openapi”|no AI mark|Show me",
    "Data: 2 → 2 · 1 event · schema last changed in 8888888",
    "–|removed|column customers.name removed in 8888888: a Data event, by db/4_amount.sql|8888888 “feat: amount”|no AI mark|Show me",
    "–|changed|column invoices.amount renamed from total in 8888888|8888888 “feat: amount”|AI (Claude Code) (trailer)|Show me",
    "–|added|db/4_amount.sql|8888888 “feat: amount”|no AI mark|Show me",
    "Infra: No change",
  ]);
  assert.match(html, /<a class="hs-show" href="#code\?focus=api:POST \/invoices&amp;only=&amp;sel=api:POST \/invoices">Show me<\/a>/);
  assert.match(html, /<tbody><tr><th scope="rowgroup" colspan="6">Architecture: 1 → 2<\/th><\/tr>/);
  const t0 = hsTable(page("tier0"), { href });
  assert.match(t0, /<th scope="rowgroup" colspan="6">Architecture: reading… 40%<\/th>/);
  assert.match(t0, /<th scope="rowgroup" colspan="6">Data: reading… 40%<\/th><\/tr><\/tbody>/, "no entity or file listed until read");
  assert.equal(hsTable({ ...page(), summary: null }, { href }), "");
});

// @req SNAP-6
test("Copy as Markdown reads the page's Markdown for the range's own commits and writes it with the clipboard it is given; it says what happened, a failure included", async () => {
  const asked: object[] = [];
  const written: string[] = [];
  const io = (md: string | null, fail?: Error) => ({ fetch: async (args: object) => { asked.push(args); if (fail) throw fail; return { markdown: md }; }, clip: async (t: string) => { written.push(t); } });
  const range = page().range;
  assert.equal(await hsCopy(io("# v2.10.1 → v2.11.1\n"), range), "Copied as Markdown.");
  assert.deepEqual([asked, written], [[{ detail: "markdown", from: SHA("1"), to: SHA("2") }], ["# v2.10.1 → v2.11.1\n"]]);
  assert.equal(await hsCopy(io(null), range), "Nothing to copy yet: History is still reading this range.");
  assert.equal(await hsCopy(io(null, new Error("offline")), range), "Couldn't copy: offline");
  const refused = { fetch: async () => ({ markdown: "x" }), clip: async () => { throw new Error("Write permission denied."); } };
  assert.equal(await hsCopy(refused, range), "Couldn't copy: Write permission denied.");
  assert.equal(written.length, 1, "nothing written when there was nothing to copy");
});

// @req ARCH-27 UX-26
test("As table in History: the Code tab's details lead with the summary's table (its Show me links keeping the page's scope); in Now, or before a summary, they don't; their reading line keeps quiet in History", () => {
  const scope = { view: "code", from: "v2.10.1", to: "v2.11.1" };
  const ctx = (s: Record<string, unknown>) => codeCtx({ scope: { ...scope, ...s }, ...s });
  const time = { history: true, page: page() };
  const html = renderCodeDetails(CODEBASE.system, ctx({ from: "v2.10.1", to: "v2.11.1", time }));
  assert.match(html, /^<section class="cv-more" id="code-tables" aria-labelledby="cv-more-h"><h2 id="cv-more-h">Packages and tables<\/h2><h3>History<\/h3><div class="ltbl hx-tblw"><table class="hs-tbl" id="hs-table">/);
  assert.match(html, /<a class="hs-show" href="#code\?focus=src%2Fbilling&amp;only=cycles&amp;from=v2\.10\.1&amp;to=v2\.11\.1&amp;sel=src%2Fbilling%2Finvoice\.ts">Show me<\/a>/);
  assert.ok(!renderCodeDetails(CODEBASE.system, ctx({ time: { history: false } })).includes("hs-table"), "Now has no History table");
  assert.ok(!renderCodeDetails(CODEBASE.system, ctx({ from: "v2.10.1", to: "v2.11.1", time: { history: true, page: undefined } })).includes("<h3>History"), "nothing before the page answers");
  assert.match(renderCodeDetails(undefined, ctx({ from: "v2.10.1", to: "v2.11.1", time })), /<p class="meta">Reading the code map…<\/p>/);
  assert.match(renderCodeDetails(undefined, ctx({})), /<p class="meta" role="status" aria-busy="true">Reading the code map…<\/p>/);
});

// @req ARCH-35 ARCH-38
test("the Data section, opened, says the schema replay's notes at B after its entities: what it couldn't read and where models and migrations disagree, each a line; none without", () => {
  const notes = ["alembic:migrations is partly read: execute in migrations/versions/b.py (line 7) aren't followed, so its tables may differ.", "django:shop's django models and its migrations disagree: only the models have shop_order.note."];
  const html = hsPanel({ ...page(), summary: { ...page().summary, sections: [section("data", "Data", "No change", [], { files: [], entities: [], last: null, notes })] } }, { open: ["s:data"], play: null, href });
  assert.deepEqual([...html.matchAll(/<li class="hs-note meta">([^<]*)<\/li>/g)].map((m) => m[1]!.replace(/&#39;/g, "'")), notes);
  assert.ok(!hsPanel({ ...page(), summary: { ...page().summary, sections: [section("data", "Data", "No change", [], { files: [], entities: [], last: null, notes: [] })] } }, { open: ["s:data"], play: null, href }).includes("hs-note"));
});
