// The items feed (UX-14): the rows behind each view's numbers, for a paradigm to load on demand
// (ctx.items). Which tool answers for a view and metric, how an answer becomes rows, and that a
// row never shows more than the view's Classic details do. Frozen answers from a seeded project:
// test/fixtures/items-data.json.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { esc, fmtMs, fmtNum } from "../web/src/format.js";
import { discoverExtra } from "../web/src/lens.js";
import { nextRows, nextView, trialsView } from "../web/src/improvements.js";
import { keyNumbersFor, renderActions, renderImprovements, VIEW_PAGES, VIEWS } from "../web/src/nav.js";
import { ITEM_LIMIT, ITEM_SOURCES, itemsOf, itemsSource } from "../web/src/paradigms/items.js";
import { viewModel } from "../web/src/paradigms/model.js";
import { renderDelivery } from "../web/src/code/delivery.js";
import { renderCi, renderCodeAnalysis, renderCoach, renderItems, renderPractices, renderQuality, renderStatus, renderTests, renderTokens, TASK_PAGE } from "../web/src/views.js";
import { CODEBASE, FIXTURES } from "./helpers/paradigmFixture.ts";
import { renderCodeDetails, renderCodeView } from "../web/src/code/view.js";
import { codeCtx } from "../web/src/nav.js";

const seeded = JSON.parse(readFileSync(join(FIXTURES, "items-data.json"), "utf8"));
const NOW: number = seeded.now;
const deepFreeze = <T>(o: T): T => { if (o && typeof o === "object") { for (const v of Object.values(o)) deepFreeze(v); Object.freeze(o); } return o; };
// The Code view's answer (wit_codebase) comes from the shared paradigm fixture.
const DATA: Record<string, any> = deepFreeze({ ...seeded.data, wit_codebase: structuredClone(CODEBASE.system) });
/** The answer a source's tool gives in the fixture. */
const answerFor = (src: { tool: string; input: Record<string, unknown> }) => DATA[src.input.kind ? `${src.tool}?${src.input.kind}` : src.tool];
const VIEW_KEYS: string[] = (VIEWS as any[]).map((v) => v.key);

// @req UX-14 UI-34
test("every page but the Glossary lists items from one of its own local tools; a metric may pick a closer list, an unknown one keeps the page's", () => {
  const defaults = Object.fromEntries(VIEW_KEYS.map((v) => [v, itemsSource(v)?.kind ?? null]));
  assert.deepEqual(defaults, { overview: "status", code: "code-insights", cost: "tasks", practices: "practices", coach: "prompts", improvements: "next", glossary: null });
  assert.equal(itemsSource("code", null, "delivery")?.kind, "deploys", "Code › Delivery lists the deploys Flow did");
  // Practices' Views (2.16): Tools lists every hook, skill and agent switch; Products and Machine the hook runs Setup listed.
  assert.deepEqual(["cards", "tools", "products", "machine"].map((pic) => itemsSource("practices", null, pic)?.kind), ["practices", "tool-switches", "hooks", "hooks"]);
  // Improvements' Views each list their own: Next the briefing's changes with their ranks, Trials the trials, Guardrails the rules, Catalogue the recommendations.
  assert.deepEqual(["next", "trials", "guardrails", "catalogue"].map((pic) => itemsSource("improvements", null, pic)?.kind), ["next", "trials", "guardrails", "recommendations"]);
  const next = itemsOf(itemsSource("improvements", null, "next"), DATA.wit_briefing, NOW);
  assert.deepEqual([next.columns, next.rows.map((r: any) => r.cells[0])], [["#", "Change", "Kind"], nextRows(DATA.wit_briefing).map((x: any) => String(x.rank))], "Next's rows keep their briefing rank");
  assert.deepEqual(next.rows[0], { id: "ci-e2e", cells: ["3", "Shorten the e2e stage of CI", "Fix"], href: "#improvements" });
  const trials = itemsOf(itemsSource("improvements", null, "trials"), DATA.wit_discover, NOW);
  assert.deepEqual([trials.columns, trials.rows[0]], [["Trial", "Status", "Sessions"], { id: "2", cells: ["Zod", "Running", "4 sessions before, 2 since"], href: "#improvements?pic=trials" }]);
  const by = (v: string, m: string) => itemsSource(v, m)?.kind;
  const dl = (m: string) => itemsSource("code", m, "delivery")?.kind;
  assert.equal(dl("ci.criticalPath"), "ci-runs");
  assert.equal(dl("dora.leadTime"), "deploys");
  // The Code tab's Views: Tests lists what the Quality tab listed; the Map the hotspot files and functions too.
  const at = (pic: string | null, m: string | null) => itemsSource("code", m, pic)?.kind;
  assert.deepEqual(["map", "deps", "matrix", "tests", null, "pie"].map((pic) => at(pic, null)), ["code-insights", "code-insights", "code-insights", "tests-unstable", "code-insights", "code-insights"], "no View, or an unknown one, is the Map");
  assert.equal(at("tests", "coverage.lines"), "changed-coverage");
  assert.equal(at("tests", "guardrails.ok"), "guardrails");
  assert.equal(at("tests", "tests.duration"), "tests-slowest");
  assert.equal(at("map", "code.hotspots"), "code-hotspots");
  assert.equal(at("map", "code.complexity"), "code-functions");
  assert.equal(at("deps", "code.hotspots"), "code-insights", "Dependencies keeps its insights");
  for (const pic of ["map", "deps", "matrix"]) {
    assert.equal(at(pic, "arch.modules"), "code-modules");
    assert.equal(at(pic, "arch.cycles"), "code-cycles");
    assert.equal(at(pic, "arch.ruleBreaks"), "code-breaks");
  }
  assert.equal(itemsSource("practices", "agents.runs", "tools")?.kind, "agents");
  assert.equal(itemsSource("practices", "hints.followed", "tools")?.kind, "skills");
  assert.equal(itemsSource("practices", "hooks.p95", "tools")?.kind, "hooks");
  assert.equal(itemsSource("setup"), null, "Setup is no page of its own (2.16)");
  assert.equal(by("overview", "health.score"), "backlog");
  assert.equal(by("improvements", "improvements.score"), "backlog");
  assert.equal(by("improvements", "guardrails.ok"), "guardrails");
  assert.equal(by("improvements", "savings.developerHours"), "experiments");
  assert.equal(by("cost", "no.such.metric"), "tasks");
  assert.equal(itemsSource("bogus"), null);
  for (const p of VIEW_PAGES as any[]) {
    for (const m of [null, ...keyNumbersFor(p.view, p.pic).map((k: any) => k.id)]) {
      const src = itemsSource(p.view, m, p.pic);
      if (!src) continue;
      assert.ok(p.tools.includes(src.tool) || src.tool === "wit_items", `${p.key} ${m}: ${src.tool} is one of the page's own tools (or Setup's hook, skill and agent table)`);
      assert.equal(src, (ITEM_SOURCES as any)[src.kind], "the descriptor is the registry's entry");
    }
  }
});

// @req UX-14
test("each list has a title, its columns, and rows of plain-text cells with a unique id; at most ITEM_LIMIT rows, `more` says how many were left out", () => {
  const sizes: Record<string, number> = {};
  for (const [kind, src] of Object.entries(ITEM_SOURCES as Record<string, any>)) {
    const out = itemsOf(src, answerFor(src), NOW);
    assert.ok(out.title && out.columns.length >= 2, kind);
    assert.equal(new Set(out.rows.map((r: any) => r.id)).size, out.rows.length, `${kind}: unique ids`);
    for (const r of out.rows) {
      assert.equal(typeof r.id, "string");
      assert.equal(r.cells.length, out.columns.length, `${kind}: a cell per column`);
      for (const c of r.cells) assert.equal(typeof c, "string", `${kind}: cells are plain text (the paradigm escapes them)`);
      if (r.href) assert.match(r.href, /^#[a-z]+(\?|$)/, `${kind}: a link inside the dashboard`);
      if (r.why != null) assert.equal(typeof r.why, "string");
    }
    sizes[kind] = out.rows.length;
  }
  assert.deepEqual(sizes, { status: 3, deploys: 4, "ci-runs": 2, "tests-unstable": 2, "tests-slowest": 2, "changed-coverage": 2, "code-hotspots": 2, "code-functions": 2, "code-insights": 4, "code-modules": 4, "code-cycles": 1, "code-breaks": 1, guardrails: 2, tasks: TASK_PAGE, practices: DATA.wit_practices.cards.length, "tool-switches": DATA.wit_practices.items.total, hooks: 1, skills: 1, agents: 1, prompts: DATA.wit_prompts.prompts.length, recommendations: DATA.wit_discover.recommendations.length, trials: DATA.wit_discover.trials.length, actions: DATA.wit_actions.actions.length, backlog: 1, experiments: 1, next: 6 });
  const tasks = itemsOf((ITEM_SOURCES as any).tasks, DATA.wit_tasks, NOW);
  assert.equal(tasks.more, DATA.wit_tasks.list.length - TASK_PAGE, "the tasks past the first page, as Classic's Show more");
  assert.equal(itemsOf((ITEM_SOURCES as any).deploys, DATA.wit_dora, NOW).more, 0);
  const many = { ...DATA.wit_prompts, prompts: Array.from({ length: ITEM_LIMIT + 5 }, (_, i) => ({ ...DATA.wit_prompts.prompts[0], at: i })) };
  const p = itemsOf((ITEM_SOURCES as any).prompts, many, NOW);
  assert.deepEqual([p.rows.length, p.more], [ITEM_LIMIT, 5]);
});

// @req UX-14
test("rows link to where Classic shows them, and carry the reason Classic gives", () => {
  const t = itemsOf((ITEM_SOURCES as any).tasks, DATA.wit_tasks, NOW).rows[0];
  assert.equal(t.href, `#cost?session=${DATA.wit_tasks.list[0].session}&details=1`);
  assert.equal(t.why, DATA.wit_tasks.list[0].fit.why);
  const p = itemsOf((ITEM_SOURCES as any).prompts, DATA.wit_prompts, NOW).rows[0];
  assert.equal(p.href, "#coach?details=1");
  assert.equal(p.id, `${DATA.wit_prompts.prompts[0].session}:${DATA.wit_prompts.prompts[0].at}`);
  const r = itemsOf((ITEM_SOURCES as any).recommendations, DATA.wit_discover, NOW).rows[0];
  assert.equal(r.why, DATA.wit_discover.recommendations[0].why);
  const a = itemsOf((ITEM_SOURCES as any).actions, DATA.wit_actions, NOW).rows[0];
  assert.equal(a.why, DATA.wit_actions.actions[0].why);
  const b = itemsOf((ITEM_SOURCES as any).backlog, DATA.wit_improvements, NOW).rows[0];
  assert.equal(b.why, DATA.wit_improvements.backlog.ranked[0].evidence);
  assert.deepEqual(itemsOf((ITEM_SOURCES as any).deploys, DATA.wit_dora, NOW).rows[0].cells.slice(1, 3), [DATA.wit_dora.recent[0].sha, DATA.wit_dora.recent[0].subject]);
});

/** The Code view as Classic shows it with its details open: the level and the tables. */
const CODE_PAGE = (a: any) => renderCodeView(a, codeCtx({ discover: { now: NOW } })) + renderCodeDetails(a, codeCtx({}));
/** Classic's own details for the tool behind each list: a row's text must already be on that page. */
const CLASSIC: Record<string, (d: Record<string, any>) => string> = {
  status: (d) => renderStatus(d.wit_status, NOW),
  deploys: (d) => renderDelivery({ wit_dora: d.wit_dora }, ""),
  "ci-runs": (d) => renderCi(d.wit_ci),
  "tests-unstable": (d) => renderTests(d.wit_tests),
  "tests-slowest": (d) => renderTests(d.wit_tests),
  "changed-coverage": (d) => renderQuality(d.wit_quality),
  "code-hotspots": (d) => renderCodeAnalysis(d.wit_quality.code, { now: NOW }),
  "code-functions": (d) => renderCodeAnalysis(d.wit_quality.code, { now: NOW }),
  "code-insights": (d) => CODE_PAGE(d.wit_codebase),
  "code-modules": (d) => CODE_PAGE(d.wit_codebase),
  "code-cycles": (d) => CODE_PAGE(d.wit_codebase),
  "code-breaks": (d) => CODE_PAGE(d.wit_codebase),
  guardrails: (d) => renderImprovements(d.wit_improvements),
  tasks: (d) => renderTokens(d.wit_tasks),
  practices: (d) => renderPractices(d.wit_practices),
  "tool-switches": (d) => renderItems(d.wit_practices.items, {}),
  prompts: (d) => renderCoach(d.wit_prompts, { now: NOW }),
  recommendations: (d) => discoverExtra(d.wit_discover, { dismissed: [], now: NOW }),
  trials: (d) => trialsView(d.wit_discover, { now: NOW }),
  next: (d) => nextView(d, { open: [], kind: null, canApply: false, dismissed: [] }),
  actions: (d) => renderActions(d.wit_actions),
  backlog: (d) => renderImprovements(d.wit_improvements),
  experiments: (d) => renderImprovements(d.wit_improvements),
};
/** Setup's hook, skill and agent table is drawn by the page itself: name, runs, p50 and p95 in every kind (shell.html columns()). */
const SETUP_TABLE = (r: any) => [r.name, fmtNum(r.runs), fmtMs(r.p50), fmtMs(r.p95)];

// @req UX-14 PRAC-28
test("an item never shows more than its view's Classic details: every cell (and each part of one) is already on Classic's page", () => {
  for (const [kind, src] of Object.entries(ITEM_SOURCES as Record<string, any>)) {
    const out = itemsOf(src, answerFor(src), NOW);
    if (["hooks", "skills", "agents"].includes(kind)) {
      out.rows.forEach((r: any, i: number) => assert.deepEqual(r.cells, SETUP_TABLE(answerFor(src)[i]), kind));
      continue;
    }
    const html = CLASSIC[kind]!(DATA);
    if (kind === "practices") {
      // On or off is the card's switch, not a word on the page.
      const a = answerFor(src);
      assert.equal(out.rows.length, a.cards.length);
      out.rows.forEach((r: any, i: number) => {
        const c = a.cards[i];
        assert.deepEqual(r.cells, [c.label, c.group, c.on ? "On" : "Off"]);
        assert.ok(html.includes(`role="switch" aria-checked="${c.on}" aria-label="${esc(c.label)}"`), c.id);
        assert.ok(html.includes(esc(c.label)) && html.includes(esc(c.group)), c.id);
      });
      continue;
    }
    if (kind === "tool-switches") {
      // Every hook, skill and agent switch on Practices › Tools (PRAC-28), its state and whether it is read-only as Classic shows it.
      const a = answerFor(src);
      const its = a.items.groups.flatMap((g: any) => g.kinds.flatMap((k: any) => k.items.map((i: any) => ({ i, g }))));
      assert.equal(out.rows.length, its.length);
      out.rows.forEach((r: any, n: number) => {
        const { i, g } = its[n];
        assert.equal(r.id, i.id);
        assert.deepEqual(r.cells, [i.name, g.label, `${i.on ? "On" : "Off"}${g.readOnly ? " (read-only)" : ""}`]);
        // The list under the scope tables names each; its switch is in its scope table's row (PRAC-23, practices-page.test.ts).
        assert.ok(html.includes(`<li class="it-row" data-id="${esc(i.id)}">`), i.id);
      });
      continue;
    }
    for (const r of out.rows) for (const c of r.cells) for (const part of c.split(/ › | · /)) assert.ok(html.includes(esc(part)), `${kind}: "${part}" is not on Classic's page`);
    for (const r of out.rows) if (r.why) assert.ok(html.includes(esc(r.why)) || (kind === "tasks" && html.includes(`title="${esc(r.why)}"`)), `${kind}: its reason is Classic's`);
  }
  const text = JSON.stringify(itemsOf((ITEM_SOURCES as any).prompts, DATA.wit_prompts, NOW));
  for (const p of DATA.wit_prompts.prompts) assert.ok(text.includes(JSON.stringify(p.excerpt).slice(1, -1)), "Coach rows are the excerpts it already shows");
  assert.doesNotMatch(text, /"text"/, "never a prompt's full text");
});

// @req UX-14 UX-10
test("no answer yet, or an empty one, is an empty list; shaping never writes to the answer", () => {
  for (const [kind, src] of Object.entries(ITEM_SOURCES as Record<string, any>)) {
    for (const a of [undefined, null, {}, []]) {
      const out = itemsOf(src, a, NOW);
      assert.deepEqual([out.rows, out.more], [[], 0], `${kind} ${JSON.stringify(a)}`);
      assert.equal(out.title, src.title);
    }
  }
  assert.deepEqual(itemsOf(null), { title: "", columns: [], rows: [], more: 0 }, "the Glossary has no items");
  // DATA is frozen: had a shaper written to it, the calls above would have thrown.
  assert.ok(Object.isFrozen(DATA.wit_tasks.list[0]));
});

// @req UX-14
test("a failed deploy, a pending one, a CI job's waits and a running job in GitHub read as Classic words them", () => {
  const dora = { recent: [{ id: "x", at: NOW, sha: null, subject: null, leadMs: 1000, status: "pending", failed: null }, { id: "y", at: NOW, sha: "abc", subject: "s", leadMs: 2000, status: "failure", failed: { cause: "revert", restoreMs: 60000 } }, { id: "z", at: NOW, sha: "def", subject: "t", leadMs: 3000, status: "failure", failed: { cause: "incident", restoreMs: null } }] };
  assert.deepEqual(itemsOf((ITEM_SOURCES as any).deploys, dora, NOW).rows.map((r: any) => [r.cells[1], r.cells[2], r.cells[4]]), [["x", "", "pending"], ["abc", "s", "revert · fixed in 1 min"], ["def", "t", "incident"]]);
  const html = renderDelivery({ wit_dora: { ...DATA.wit_dora, recent: dora.recent } }, "");
  for (const w of ["pending", "revert · fixed in 1 min", "incident"]) assert.ok(html.includes(w), w);
  const st = itemsOf((ITEM_SOURCES as any).status, DATA.wit_status, NOW).rows;
  assert.deepEqual(st.map((r: any) => r.cells[1]), ["Plan to approve", "Command", "CI"]);
  assert.deepEqual(st.map((r: any) => r.cells[2]), ["s1abcdef", "Parser work", "GitHub"]);
  const odd = itemsOf((ITEM_SOURCES as any).status, { waiting: [{ kind: "new-kind", since: NOW }], inFlight: [{ kind: "odd", session: "s", startedAt: NOW }] }, NOW).rows;
  assert.deepEqual(odd.map((r: any) => r.cells.slice(0, 3)), [["", "new-kind", "–"], ["–", "odd", "s"]]);
  const slow = itemsOf((ITEM_SOURCES as any)["tests-slowest"], DATA.wit_tests, NOW).rows[0];
  assert.deepEqual(slow.cells, ["end to end", "13 s"]);
  const prompts = itemsOf((ITEM_SOURCES as any).prompts, { prompts: [{ session: "s", at: 1, intent: "reply", score: null, excerpt: "yes" }] }, NOW).rows[0];
  assert.deepEqual(prompts.cells.slice(0, 3), ["yes", "reply (not scored)", "–"]);
  const p = itemsOf((ITEM_SOURCES as any).practices, { cards: [{ id: "a", label: "A", group: "Cost", on: false }] }, NOW).rows[0];
  assert.deepEqual(p.cells, ["A", "Cost", "Off"]);
});

// @req UX-14 UX-2
test("the view model names its items' source (a descriptor, never the data), loaded only when a paradigm asks", () => {
  for (const v of VIEW_KEYS) {
    const m = viewModel(v, DATA, { defs: [] });
    const src = itemsSource(v);
    assert.deepEqual(m.items, src ? { kind: src.kind, tool: src.tool } : null, v);
  }
  const loading = viewModel("cost", {}, { defs: [] });
  assert.deepEqual(loading.items, { kind: "tasks", tool: "wit_tasks" }, "known before any answer");
});

// @req UX-14
test("rows cope with the optional parts of an answer: no id, no fit or an unknown one, an unknown intent, a practice on, an experiment's detail or none", () => {
  const S = ITEM_SOURCES as any;
  const rows = (k: string, a: unknown) => itemsOf(S[k], a, NOW).rows;
  assert.equal(rows("ci-runs", { paths: [{ workflow: "CI", startedAt: 7, totalMs: 1000, segments: [] }] })[0].id, "7", "no run id: its start");
  assert.deepEqual(rows("tests-unstable", { failing: [{ name: "a", file: "f" }], flaky: [] }).map((r: any) => r.id), ["failing:a"]);
  assert.equal(rows("tests-slowest", { slowest: [{ name: "b", durationMs: 5 }] })[0].id, "b");
  const task = { ...DATA.wit_tasks.list[0] };
  assert.equal(rows("tasks", { list: [{ ...task, fit: { ...task.fit, verdict: "unknown" } }] })[0].why, undefined, "an unknown fit has no reason, as Classic shows none");
  assert.equal(rows("tasks", { list: [{ ...task, fit: null }] })[0].why, undefined);
  assert.equal(rows("practices", { cards: [{ id: "a", label: "A", group: "Cost", on: true }] })[0].cells[2], "On");
  assert.deepEqual(rows("prompts", { prompts: [{ session: "s", at: 1, intent: "new", score: 80, excerpt: "e" }] })[0].cells.slice(1, 3), ["new", "80"]);
  assert.equal(rows("backlog", { backlog: { ranked: [{ title: "T", area: "a", score: 1, minutesPerWeek: 2 }] } })[0].id, "T");
  assert.deepEqual(rows("experiments", { experiments: [{ name: "x", verdict: { kind: "adopt", reasons: ["d", "e"] } }, { name: "y", verdict: { kind: "reject", reasons: [] } }] }).map((r: any) => r.cells.slice(1)), [["adopt", "d; e"], ["reject", ""]]);
});
