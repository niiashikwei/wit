// The shared view model: for one view, everything Classic shows at levels 1–3 (headline, 3–4 key
// numbers, "Why?", details, actions) as plain values by metric id, derived from the same parts
// Classic renders (nav.js summaryParts). Every paradigm renders from it, so parity is checkable.
import { actionFor, codeInHistory, summaryParts, VIEWS } from "../nav.js";
import { esc } from "../format.js";
import { PIC_DEFAULT, picFor } from "../code/pics.js";
import { itemsSource } from "./items.js";
import { CERTAINTY, certaintyOf } from "./shared.js";
import { codeViewModel } from "../code/view.js";

/** The Code tab's structure pages' details: the packages and tables, and the churn hotspots. */
const CODE_TABLES = [{ key: "codetables", label: "Packages and tables" }, { key: "churn", label: "Churn hotspots" }];
/**
 * The detail sections each page's "Show details" reveals, in the page's order (shell.html
 * DETAIL_RENDER): by view, and on the Code tab by View (pic).
 */
export const DETAIL_SECTIONS = {
  // Status is in Right now, collapsed under the key numbers (OVER-1).
  overview: [{ key: "health", label: "SDLC health" }],
  code: {
    map: CODE_TABLES,
    deps: CODE_TABLES,
    matrix: CODE_TABLES,
    tests: [{ key: "tests", label: "Tests" }, { key: "changes", label: "Changed code" }, { key: "code", label: "Code analysis" }],
    // Delivery's page is its sections; its details are CI's critical paths and heat map (FLOW-14).
    delivery: [{ key: "cipaths", label: "CI critical paths" }],
  },
  cost: [{ key: "tokens", label: "Tokens and tasks" }, { key: "ai", label: "AI effectiveness" }, { key: "costprod", label: "Cost by product" }],
  // Practices' Views (2.16): Tools holds what Setup did (its tables, model fit, the Timeline and run-by-run tables), Products and Machine theirs.
  practices: {
    cards: [{ key: "practices", label: "Practices" }],
    tools: [{ key: "prtools", label: "Tools by scope" }, { key: "modelfit", label: "Agent model fit" }, { key: "trace", label: "Timeline and run-by-run tables" }],
    products: [{ key: "products", label: "Products and what changed" }],
    machine: [{ key: "machine", label: "Machine" }],
  },
  coach: [{ key: "coach", label: "Prompts" }],
  improvements: [{ key: "improvements", label: "Actions and backlog" }],
  glossary: [{ key: "glossary", label: "Glossary" }],
};

/**
 * A page's detail sections: a Code or Practices View's (an unknown one is the view's default's), else its view's.
 * @param {string} view
 * @param {string | null} [pic]
 */
export const detailSections = (view, pic = null) => (view === "code" || view === "practices" ? DETAIL_SECTIONS[view][Object.hasOwn(DETAIL_SECTIONS[view], pic) ? pic : PIC_DEFAULT[view]] : DETAIL_SECTIONS[view]);

/** The actions a view offers: Overview's briefing cards (Do this next, ACT-12), each key number's fix, the measured ones on Coach and Cost, all on Improvements. */
function viewActions(view, data, nums) {
  const d = data.wit_actions;
  const all = d?.actions ?? [];
  const out = new Map();
  const add = (a, metric) => { if (a && !out.has(a.id)) out.set(a.id, { id: a.id, what: a.what, status: a.status, do: a.do, impact: a.impact.text, metric }); };
  if (view === "overview") for (const x of data.wit_briefing?.items.slice(0, data.wit_briefing.top) ?? []) add(all.find((a) => a.id === x.id), null);
  for (const n of nums) add(actionFor(d, n.id), n.id);
  if (view === "coach" || view === "cost") for (const a of all.filter((x) => x.result)) add(a, null);
  if (view === "improvements") for (const a of all) add(a, null);
  return [...out.values()];
}

/**
 * One view's model. ctx is the page state Classic's renderSummary takes (metric, details, product,
 * canApply, discover, coachLine) plus `defs`, the metric registry.
 */
export function viewModel(view, data, ctx = {}) {
  const v = VIEWS.find((x) => x.key === view);
  const defs = ctx.defs ?? [];
  // The Code tab's View (UI-34): the page is (view, pic), the Map when none is named.
  const pic = view === "code" ? ctx.pic ?? PIC_DEFAULT.code : picFor(view, ctx.pic);
  // Where the view's items come from (a descriptor, not data): a paradigm asks for them through ctx.items.
  const src = itemsSource(view, null, pic);
  // The Code tab's level in plain values (code/view.js codeViewModel): null while it loads; only on the Code tab.
  // Code in History keeps its headline (and progress) out of the live regions: the stage's status region is the one (UX-26).
  const base = { view, pic, headlineLive: !codeInHistory(view, ctx), label: v.label, question: v.question, items: src ? { kind: src.kind, tool: src.tool } : null, answers: ctx.answers ?? [], ...(view === "code" ? { code: codeViewModel(data.wit_codebase, ctx) } : {}) };
  const details = { open: view === "glossary" || !!ctx.details, toggle: view !== "practices" && view !== "glossary", sections: detailSections(view, pic) };
  if (view === "glossary") return { ...base, loading: false, headline: v.question, headlineHtml: esc(v.question), lens: "", alert: "", coachLine: null, keyNumbers: [], why: { metric: null, html: "" }, details, actions: [], extraHtml: "", metrics: [] };
  // The model is the same whichever design shows it: Classic's words in extraHtml, and the briefing's parts for a design that lays it out its own way.
  const p = summaryParts(view, data, defs, { ...ctx, design: "classic" });
  if (p.loading) return { ...base, loading: true, headline: null, headlineHtml: "", lens: "", alert: "", coachLine: null, keyNumbers: [], why: { metric: null, html: "" }, details, actions: [], extraHtml: "", metrics: [] };
  const keyNumbers = p.nums.map((n) => ({ id: n.id, label: n.name, value: n.value, display: n.display, unit: n.def?.unit ?? null, verdict: n.status, trend: n.trend, why: n.def?.short ?? "", open: n.id === ctx.metric, related: (n.def?.related ?? []).filter((r) => r !== n.id), certainty: CERTAINTY[certaintyOf(n, n.def)], sub: n.sub ?? null, subHref: n.subHref ?? null, subWarn: n.subWarn ?? null, ...(n.pending ? { pending: true } : {}) }));
  return {
    ...base,
    loading: false,
    headline: p.headline,
    headlineHtml: p.headlineHtml,
    lens: p.lens,
    // CI on main's alert on Code › Delivery (FLOW-14): each design draws it under the headline.
    alert: p.alert,
    coachLine: ctx.coachLine ?? null,
    keyNumbers,
    why: { metric: p.why ? ctx.metric : null, html: p.why },
    details,
    actions: viewActions(view, data, p.nums),
    extraHtml: `${p.since}${p.extra}`,
    // Overview's one ranking (wit_briefing, in full), for a design that lays it out its own way.
    briefing: view === "overview" ? data.wit_briefing ?? null : null,
    // What a design needs to lay Overview's briefing out in its own look (briefing.js briefFor): the same items, no Ask (Classic's);
    // before wit_briefing answers too, so the design holds the briefing's placeholders where its parts will be (PERF-6).
    briefingParts: view === "overview" ? { since: p.since, data: { wit_briefing: data.wit_briefing, wit_actions: data.wit_actions, wit_status: data.wit_status }, state: { brief: ctx.brief, canApply: !!ctx.canApply, now: ctx.now } } : null,
    metrics: p.nums.map((n) => n.id),
  };
}
