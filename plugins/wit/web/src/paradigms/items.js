// The items feed: the rows behind a view's numbers (sessions and tasks, deploys and CI runs,
// failing and slow tests, prompts, hook runs, recommendations, actions), for a paradigm to list
// when asked (ctx.items, loaded on demand by the page). Pure: a source says which local tool to
// read; itemsOf shapes its answer. A row shows only what the view's Classic details already show
// (test/paradigm-items.test.ts checks every cell against Classic's page). Cells are plain text:
// the paradigm escapes them. Names here are item-prefixed: the page bundle shares one scope.
import { countOf, fmtAgo, fmtCount, fmtDate, fmtMoney, fmtMs, fmtNum, fmtPct } from "../format.js";
import { DEFAULTS, pageKey, toHash } from "../nav.js";
import { ASK_LABEL, INTENT_LABEL, KIND_LABEL, TASK_PAGE } from "../views.js";
import { cvName } from "../code/treemap.js";
import { TRIAL_STATUS } from "../lens.js";

/** Where a Code analysis row leads: Code › Tests with its details open (the section is there). */
const ITEM_CODE_HREF = "#code?pic=tests&details=1";

/** An insight's verdict, in the Code view's words. */
const ITEM_SEVERITY = { bad: "Bad", warn: "Needs a look", info: "Information" };
/** Where a Code view row leads: its level. */
const itemCodeHref = (focus) => toHash({ view: "code", focus: focus || null });

/** The most rows one list returns; `more` counts the rest. */
export const ITEM_LIMIT = 50;

const itemWho = (x) => x.title ?? (x.session ? x.session.slice(0, 8) : "–");
const itemList = (v) => (Array.isArray(v) ? v : []);
/** Setup's hook, skill and agent table (wit_items): the columns every kind of it shows. */
const itemRuns = (kind, title) => ({
  tool: "wit_items",
  input: { kind },
  title,
  columns: ["Name", "Runs", "p50", "p95"],
  rows: (a) => itemList(a).map((r) => ({ id: r.name, cells: [r.name, fmtNum(r.runs), fmtMs(r.p50), fmtMs(r.p95)] })),
});

/**
 * Every list a view can show, by kind: the tool that answers (and its input beyond the page's
 * scope), a title, the columns, and how an answer becomes rows { id, cells, href?, why? }.
 */
export const ITEM_SOURCES = Object.fromEntries(Object.entries({
  status: {
    tool: "wit_status",
    title: "Waiting on you and running now",
    columns: ["What", "Kind", "Session", "Since"],
    rows: (a, now) => [
      ...itemList(a?.waiting).map((w, i) => ({ id: `wait:${i}:${w.since}`, cells: [w.text ?? "", ASK_LABEL[w.kind] ?? w.kind, itemWho(w), fmtAgo(w.since, now)] })),
      ...itemList(a?.inFlight).map((f, i) => ({ id: `run:${i}:${f.startedAt}`, cells: [f.label ?? "–", KIND_LABEL[f.kind] ?? f.kind, f.session ? itemWho(f) : "GitHub", fmtAgo(f.startedAt, now)] })),
    ],
  },
  deploys: {
    tool: "wit_dora",
    title: "Recent deploys",
    columns: ["When", "Change", "What", "Lead time", "Result"],
    rows: (a) => itemList(a?.recent).map((r) => ({
      id: r.id,
      cells: [fmtDate(r.at), r.sha ?? r.id, r.subject ?? "", fmtMs(r.leadMs), r.failed ? `${r.failed.cause}${r.failed.restoreMs != null ? ` · fixed in ${fmtMs(r.failed.restoreMs)}` : ""}` : r.status === "pending" ? "pending" : "ok"],
    })),
  },
  "ci-runs": {
    tool: "wit_ci",
    title: "CI runs and their critical path",
    columns: ["When", "Workflow", "Critical path", "Jobs"],
    rows: (a) => itemList(a?.paths).map((p) => ({ id: String(p.runId ?? p.startedAt), cells: [fmtDate(p.startedAt), p.workflow, fmtMs(p.totalMs), p.segments.map((s) => `${s.job} ${fmtMs(s.ms)}`).join(" › ")] })),
  },
  "tests-unstable": {
    tool: "wit_tests",
    title: "Failing and flaky tests",
    columns: ["Test", "File", "Result"],
    rows: (a) => [...itemList(a?.failing).map((t) => [t, "failing"]), ...itemList(a?.flaky).map((t) => [t, "flaky"])].map(([t, result]) => ({ id: `${result}:${t.id ?? t.name}`, cells: [t.name, t.file, result] })),
  },
  "tests-slowest": {
    tool: "wit_tests",
    title: "Slowest tests",
    columns: ["Test", "Time"],
    rows: (a) => itemList(a?.slowest).map((t) => ({ id: t.id ?? t.name, cells: [t.name, fmtMs(t.durationMs)] })),
  },
  "changed-coverage": {
    tool: "wit_quality",
    title: "Changed code, least covered first",
    columns: ["File", "Lines covered"],
    rows: (a) => itemList(a?.changedCoverage?.lowest).map((l) => ({ id: l.path, cells: [l.path, fmtPct(l.lines)] })),
  },
  "code-hotspots": {
    tool: "wit_quality",
    title: "Code hotspots",
    columns: ["File", "Churn", "Max complexity", "Coverage"],
    rows: (a) => itemList(a?.code?.hotspots).map((h) => ({ id: h.path, cells: [h.path, fmtNum(h.churn), fmtNum(h.maxCyclomatic), h.coverage == null ? "not measured" : fmtPct(h.coverage)], href: ITEM_CODE_HREF })),
  },
  "code-functions": {
    tool: "wit_quality",
    title: "Most complex functions",
    columns: ["Function", "Where", "Cyclomatic", "Cognitive (approx.)", "Nesting"],
    rows: (a) => itemList(a?.code?.complexity?.worst).map((f) => ({ id: `${f.path}:${f.line}:${f.name}`, cells: [f.name, `${f.path}:${f.line}`, fmtNum(f.cyclomatic), fmtNum(f.cognitive), fmtNum(f.nesting)], href: ITEM_CODE_HREF })),
  },
  // The Code view (wit_codebase): its insights, modules, cycles and rule breaks, each leading to its level.
  "code-insights": {
    tool: "wit_codebase",
    title: "What to look at in the code",
    columns: ["Insight", "Evidence", "Verdict"],
    rows: (a) => itemList(a?.insights).map((i, n) => ({ id: `${i.kind}:${n}:${i.focus}`, cells: [i.title, i.evidence, ITEM_SEVERITY[i.severity] ?? ITEM_SEVERITY.info], href: itemCodeHref(i.focus) })),
  },
  "code-modules": {
    tool: "wit_codebase",
    title: "Modules",
    columns: ["Module", "Code lines", "Files", "Hotspots"],
    rows: (a) => itemList(a?.modules).map((m) => ({ id: m.path, cells: [cvName(m), fmtNum(m.nloc), fmtNum(m.files), fmtNum(m.hotspots)], href: itemCodeHref(m.path) })),
  },
  "code-cycles": {
    tool: "wit_codebase",
    title: "Import cycles",
    columns: ["Modules in the cycle", "Imports"],
    rows: (a) => itemList(a?.cycles).map((c) => ({ id: c.members.join(","), cells: [c.members.join(" › "), fmtCount(c.edges, "import")], href: itemCodeHref(c.members[0]) })),
  },
  "code-breaks": {
    tool: "wit_codebase",
    title: "Layering rule breaks",
    columns: ["Rule", "Where", "Import"],
    rows: (a) => itemList(a?.ruleBreaks).map((b) => ({ id: `${b.from}:${b.line}:${b.spec}`, cells: [b.rule, `${b.from}:${b.line}`, b.spec], href: itemCodeHref(b.from) })),
  },
  guardrails: {
    tool: "wit_improvements",
    title: "Guardrails",
    columns: ["Rule", "State", "Detail"],
    rows: (a) => itemList(a?.guardrails?.results).map((r) => ({ id: r.rule, cells: [r.rule, r.ok ? "holds" : "broken", r.detail] })),
  },
  tasks: {
    tool: "wit_tasks",
    title: "Tasks",
    columns: ["When", "Category", "Prompt", "Cost", "Time"],
    limit: TASK_PAGE,
    rows: (a) => itemList(a?.list).map((x) => ({
      id: x.id,
      cells: [new Date(x.at).toLocaleString([], { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }), x.category, x.prompt, fmtMoney(x.cost), fmtMs(x.durationMs)],
      href: toHash({ ...DEFAULTS, view: "cost", session: x.session, details: true }),
      ...(x.fit && x.fit.verdict !== "unknown" ? { why: x.fit.why } : {}),
    })),
  },
  practices: {
    tool: "wit_practices",
    title: "Practices",
    columns: ["Practice", "Group", "State"],
    rows: (a) => itemList(a?.cards).map((c) => ({ id: c.id, cells: [c.label, c.group, c.on ? "On" : "Off"], href: "#practices" })),
  },
  // Every hook, skill and agent switch, Wit's, the project's and the home folder's (read-only): Practices › Tools (2.16).
  "tool-switches": {
    tool: "wit_practices",
    title: "Hooks, skills and agents",
    columns: ["Name", "Where", "State"],
    rows: (a) => itemList(a?.items?.groups).flatMap((g) => g.kinds.flatMap((k) => k.items.map((i) => ({ id: i.id, cells: [i.name, g.label, `${i.on ? "On" : "Off"}${g.readOnly ? " (read-only)" : ""}`], href: "#practices?pic=tools" })))),
  },
  hooks: itemRuns("hook", "Hook runs"),
  skills: itemRuns("skill", "Skill loads"),
  agents: itemRuns("agent", "Agent runs"),
  prompts: {
    tool: "wit_prompts",
    title: "Your prompts, newest first",
    columns: ["Prompt", "For", "Score", "When"],
    rows: (a, now) => itemList(a?.prompts).map((p) => ({ id: `${p.session}:${p.at}`, cells: [p.excerpt, INTENT_LABEL[p.intent] ?? p.intent, p.score == null ? "–" : String(p.score), fmtAgo(p.at, now)], href: "#coach?details=1" })),
  },
  // Improvements › Next: the briefing's changes (read in full), each keeping its briefing rank.
  next: {
    tool: "wit_briefing",
    title: "Every next step, ranked",
    columns: ["#", "Change", "Kind"],
    rows: (a) => itemList(a?.items).filter((x) => x.change).map((x) => ({ id: x.id, cells: [String(x.rank), x.title, x.kind], href: "#improvements" })),
  },
  recommendations: {
    tool: "wit_discover",
    title: "Recommendations",
    columns: ["Recommendation", "Evidence"],
    rows: (a) => itemList(a?.recommendations).map((r) => ({ id: r.id, cells: [r.title, r.evidence.label], why: r.why, href: "#improvements" })),
  },
  trials: {
    tool: "wit_discover",
    title: "Trials",
    columns: ["Trial", "Status", "Sessions"],
    rows: (a) => itemList(a?.trials).map((t) => ({ id: String(t.id), cells: [t.name, TRIAL_STATUS[t.status][1], `${countOf(t.sessions.before, "session")} before, ${t.sessions.since} since`], href: "#improvements?pic=trials" })),
  },
  actions: {
    tool: "wit_actions",
    title: "Actions",
    columns: ["Action", "Worth", "Confidence"],
    rows: (a) => itemList(a?.actions).map((x) => ({ id: x.id, cells: [x.what, x.impact.text, `${Math.round(x.confidence * 100)}% sure`], why: x.why, href: "#improvements?details=1" })),
  },
  backlog: {
    tool: "wit_improvements",
    title: "Improvement backlog",
    columns: ["Improvement", "Area", "Score", "Min/wk"],
    rows: (a) => itemList(a?.backlog?.ranked).map((i) => ({ id: i.id ?? i.title, cells: [i.title, i.area, String(Math.round(i.score)), fmtNum(i.minutesPerWeek)], why: i.evidence, href: "#improvements?details=1" })),
  },
  experiments: {
    tool: "wit_improvements",
    title: "Experiments",
    columns: ["Experiment", "Verdict", "What changed"],
    rows: (a) => itemList(a?.experiments).map((e) => ({ id: e.name, cells: [e.name, e.verdict.kind, e.verdict.reasons.join("; ")] })),
  },
}).map(([kind, s]) => [kind, { kind, input: {}, ...s }]));

/** The Code tab's structure lists, by metric. */
const ITEM_ARCH = { "arch.modules": "code-modules", "arch.cycles": "code-cycles", "arch.ruleBreaks": "code-breaks" };
/** Each page's list (a view's, a Code View's), and the metrics whose "Why?" is closer to another of its lists. */
const ITEM_VIEWS = {
  overview: ["status", { "health.score": "backlog", "targets.met": "backlog" }],
  "code:map": ["code-insights", { "code.hotspots": "code-hotspots", "code.complexity": "code-functions", ...ITEM_ARCH }],
  "code:deps": ["code-insights", ITEM_ARCH],
  "code:matrix": ["code-insights", ITEM_ARCH],
  // Delivery (FLOW-14): Flow's lists.
  "code:delivery": ["deploys", { "ci.criticalPath": "ci-runs", "ci.runs": "ci-runs", "ci.bottleneckShare": "ci-runs" }],
  "code:tests": ["tests-unstable", { "tests.duration": "tests-slowest", "tests.slowest": "tests-slowest", "coverage.lines": "changed-coverage", "coverage.changedCode": "changed-coverage", "guardrails.ok": "guardrails" }],
  cost: ["tasks", {}],
  // Practices' Views (2.16): By practice the cards; Tools every hook, skill and agent switch (the runs for its
  // key numbers); Products and Machine the hook runs Setup listed.
  "practices:cards": ["practices", {}],
  "practices:tools": ["tool-switches", { "hooks.p95": "hooks", "hooks.blocks": "hooks", "agents.runs": "agents", "hints.followed": "skills" }],
  "practices:products": ["hooks", {}],
  "practices:machine": ["hooks", {}],
  coach: ["prompts", {}],
  // Improvements' Views (2.16): Next the briefing's changes, Trials the trials, Guardrails the rules, Catalogue Discover's recommendations.
  "improvements:next": ["next", { "improvements.score": "backlog", "improvements.minutesPerWeek": "backlog", "guardrails.ok": "guardrails", "savings.developerHours": "experiments" }],
  "improvements:trials": ["trials", { "savings.developerHours": "experiments" }],
  "improvements:guardrails": ["guardrails", {}],
  "improvements:catalogue": ["recommendations", {}],
};

/**
 * Where a page's items come from (for its open "Why?" metric, when it has a closer list), or null (the
 * Glossary). On the Code tab the View (pic) picks the page; none is the Map.
 * @param {string} view
 * @param {string | null} [metric]
 * @param {string | null} [pic]
 */
export function itemsSource(view, metric = null, pic = null) {
  const v = ITEM_VIEWS[pageKey(view, pic)];
  return v ? ITEM_SOURCES[v[1][metric] ?? v[0]] : null;
}

/** A tool's answer as a list: { title, columns, rows, more }. No source (the Glossary) is an empty list. */
export function itemsOf(src, answer, now = Date.now()) {
  if (!src) return { title: "", columns: [], rows: [], more: 0 };
  const all = src.rows(answer, now);
  const limit = src.limit ?? ITEM_LIMIT;
  return { title: src.title, columns: src.columns, rows: all.slice(0, limit), more: Math.max(0, all.length - limit) };
}
