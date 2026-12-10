// The paradigm registry: ways to present the same views (Classic, Samsara, Google Earth, Hybrid).
// A paradigm changes presentation only, never the data. The contract each one meets:
//   { id, label, blurb,
//     tokens: { light: {"--var": value}, dark: {same keys} },  CSS variables, scoped by cssFor
//     css: string,                                              its own rules, scoped to :root[data-paradigm="<id>"]
//     frame(view, contentHtml, ctx) -> html,                    wraps a view's content
//     nav(views, ctx) -> html,                                  the view tabs: one <a role="tab" id="tab-<key>" data-view="<key>" href="#<key>"> each
//     present(view, model, ctx) -> html | null }                a view from viewModel(); null falls back to Classic's
// ctx = the page state (metric, details, product, canApply, discover, coachLine) + defs + view.
// test/paradigm-parity.test.ts is the gate: every paradigm offers everything Classic offers.
import { PARADIGM_IDS, parseHash, renderSummary } from "../nav.js";
import { esc } from "../format.js";
import { classicParadigm } from "./classic.js";
import { earthParadigm } from "./earth.js";
import { hybridParadigm } from "./hybrid.js";
import { viewModel } from "./model.js";
import { samsaraParadigm } from "./samsara.js";

export const PARADIGMS = [classicParadigm, samsaraParadigm, earthParadigm, hybridParadigm];
export const DEFAULT_PARADIGM = "classic";

/** The paradigm with this id; anything unknown is Classic. */
export const paradigmOf = (id) => PARADIGMS.find((p) => p.id === id) ?? PARADIGMS[0];

const TOKEN_NAME = /^--[a-z][a-z0-9-]*$/;
const TOKEN_VALUE = /^[^;{}<>]*$/;
const decls = (t) =>
  Object.entries(t)
    .map(([k, v]) => {
      if (!TOKEN_NAME.test(k) || !TOKEN_VALUE.test(String(v))) throw new Error(`bad paradigm token ${k}`);
      return `${k}:${v}`;
    })
    .join(";");
/** A paradigm's stylesheet: its tokens for light, dark (system) and dark (toggle), then its own CSS. */
export function cssFor(p) {
  const sel = `:root[data-paradigm="${p.id}"]`;
  const light = decls(p.tokens.light);
  const dark = decls(p.tokens.dark);
  return [
    light && `${sel}{${light}}`,
    dark && `@media (prefers-color-scheme: dark){${sel}:not([data-theme="light"]){${dark}}}\n${sel}[data-theme="dark"]{${dark}}`,
    p.css,
  ].filter(Boolean).join("\n");
}

/** A view's summary in a paradigm: its own presentation of the view model, else Classic's, in its frame. */
export function presentView(p, view, data, defs, s = {}) {
  const ctx = { ...s, defs, view };
  const html = p.present(view, viewModel(view, data, ctx), ctx) ?? renderSummary(view, data, defs, s);
  return p.frame(view, html, ctx);
}

/** The paradigm a page opens in: the link's, when it names one (a bad one is Classic), else the saved choice. */
export function paradigmFrom(hash, saved) {
  const query = String(hash ?? "").split("?")[1] ?? "";
  return new URLSearchParams(query).has("paradigm") ? parseHash(hash).paradigm : paradigmOf(saved).id;
}

/** The switcher: a labelled radiogroup, one radio per paradigm, only the checked one in the tab order. */
export function paradigmSwitcher(current) {
  const on = paradigmOf(current).id;
  return `<div class="paradigm-pick"><span class="meta" id="paradigm-l">Design</span><div class="seg" role="radiogroup" aria-labelledby="paradigm-l" id="paradigms">${PARADIGMS.map((p) => `<button type="button" role="radio" data-paradigm="${p.id}" aria-checked="${p.id === on}" tabindex="${p.id === on ? 0 : -1}" title="${esc(p.blurb)}">${esc(p.label)}</button>`).join("")}</div></div>`;
}

/** The radio an arrow, Home or End key moves to from `current` (wrapping), or null for any other key. */
export function nextParadigm(current, key) {
  const ids = PARADIGM_IDS;
  const i = ids.indexOf(paradigmOf(current).id);
  const j = key === "ArrowRight" || key === "ArrowDown" ? i + 1 : key === "ArrowLeft" || key === "ArrowUp" ? i - 1 : key === "Home" ? 0 : key === "End" ? ids.length - 1 : null;
  return j == null ? null : ids[(j + ids.length) % ids.length];
}
