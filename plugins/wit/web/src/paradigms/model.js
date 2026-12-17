// The shared view model: for one view, everything Classic shows at levels 1–3 (headline, 3–4 key
// numbers, "Why?", details, actions) as plain values by metric id, derived from the same parts
// Classic renders (nav.js summaryParts). Every paradigm renders from it, so parity is checkable.
import { actionFor, summaryParts, VIEWS } from "../nav.js";
import { itemsSource } from "./items.js";
import { CERTAINTY, certaintyOf } from "./shared.js";
import { codeViewModel } from "../code/view.js";

/** The detail sections each view's "Show details" reveals, in the page's order (shell.html DETAIL_RENDER). */
export const DETAIL_SECTIONS = {
  overview: [{ key: "status", label: "Status" }, { key: "health", label: "SDLC health" }],
  flow: [{ key: "delivery", label: "Delivery and CI" }],
  quality: [{ key: "tests", label: "Tests" }, { key: "quality", label: "Quality" }, { key: "code", label: "Code analysis" }],
  code: [{ key: "codetables", label: "Packages and tables" }],
  cost: [{ key: "tokens", label: "Tokens and tasks" }, { key: "ai", label: "AI effectiveness" }, { key: "costprod", label: "Cost by product" }],
  practices: [{ key: "practices", label: "Practices" }],
  setup: [{ key: "products", label: "Products and what changed" }, { key: "modelfit", label: "Agent model fit" }, { key: "resources", label: "Resources" }],
  coach: [{ key: "coach", label: "Prompts" }],
  discover: [{ key: "discover", label: "Needs, trials and benchmarks" }],
  improvements: [{ key: "improvements", label: "Actions and backlog" }],
  glossary: [{ key: "glossary", label: "Glossary" }],
};

/** The actions a view offers: Overview's next ones, each key number's fix, the measured ones on Coach and Cost, all on Improvements. */
function viewActions(view, data, nums) {
  const d = data.wit_actions;
  const all = d?.actions ?? [];
  const out = new Map();
  const add = (a, metric) => { if (a && !out.has(a.id)) out.set(a.id, { id: a.id, what: a.what, status: a.status, do: a.do, impact: a.impact.text, metric }); };
  if (view === "overview") for (const id of d?.next ?? []) add(all.find((a) => a.id === id), null);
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
  // Where the view's items come from (a descriptor, not data): a paradigm asks for them through ctx.items.
  const src = itemsSource(view);
  // The Code view's level in plain values (code/view.js codeViewModel): null while it loads; only on the Code view.
  const base = { view, label: v.label, question: v.question, items: src ? { kind: src.kind, tool: src.tool } : null, answers: ctx.answers ?? [], ...(view === "code" ? { code: codeViewModel(data.wit_codebase, ctx) } : {}) };
  const details = { open: view === "glossary" || !!ctx.details, toggle: view !== "practices" && view !== "glossary", sections: DETAIL_SECTIONS[view] };
  if (view === "glossary") return { ...base, loading: false, headline: v.question, lens: "", coachLine: null, keyNumbers: [], why: { metric: null, html: "" }, details, actions: [], extraHtml: "", metrics: [] };
  const p = summaryParts(view, data, defs, ctx);
  if (p.loading) return { ...base, loading: true, headline: null, lens: "", coachLine: null, keyNumbers: [], why: { metric: null, html: "" }, details, actions: [], extraHtml: "", metrics: [] };
  const keyNumbers = p.nums.map((n) => ({ id: n.id, label: n.name, value: n.value, display: n.display, unit: n.def?.unit ?? null, verdict: n.status, trend: n.trend, why: n.def?.short ?? "", open: n.id === ctx.metric, related: (n.def?.related ?? []).filter((r) => r !== n.id), certainty: CERTAINTY[certaintyOf(n, n.def)] }));
  return {
    ...base,
    loading: false,
    headline: p.headline,
    lens: p.lens,
    coachLine: ctx.coachLine ?? null,
    keyNumbers,
    why: { metric: p.why ? ctx.metric : null, html: p.why },
    details,
    actions: viewActions(view, data, p.nums),
    extraHtml: p.extra,
    metrics: p.nums.map((n) => n.id),
  };
}
