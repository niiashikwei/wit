// The paradigm registry: ways to present the same views (Classic, Samsara, Matrix; Bleach, Stormlight and Hybrid
// were removed in 2.12, and a link or saved choice that names one lands on Classic, paradigms/removed.js).
// A paradigm changes presentation only, never the data. It is the only list of paradigms: the URL,
// the design bar and the arrow keys all read it, so a new paradigm is one entry here. The contract:
//   { id, label, blurb,                                         blurb: one line, shown on its lens in the design bar
//     tokens: { light: {"--var": value}, dark: {same keys} },  CSS variables, scoped by cssFor
//     css: string,                                              its own rules, scoped to :root[data-paradigm="<id>"]
//     nav(views, { view, defs }) -> html,                       the view tabs: one <a role="tab" id="tab-<key>" data-view="<key>" href="#<key>"> each;
//                                                               a pure string function (navFor builds its ctx)
//     present(view, model, ctx) -> html | null,                 a view from viewModel(); null falls back to Classic's
//     frame?(view, contentHtml, ctx, model) -> html,            optional: wraps a view's content (default: as it is);
//                                                               model.loading says the content is Classic's skeleton
//     mount?(doc, win, page) -> dispose(),                      optional: wires the page while the paradigm is shown;
//                                                               paradigmStage calls the previous one's dispose first
//     ask?(text, ctx) -> { answer, evidence } | null,           optional: answers a plain question from the data (sync or a
//                                                               Promise); answer is html, evidence [{ view, metric? }]. With it,
//                                                               ⌘K offers "Ask: <text>" first and Enter asks; the shell keeps
//                                                               the answers (addAnswer) and hands them back in ctx.answers
//     askSlot?(ctx) -> html }                                   optional: what the shell puts in the page's #ask slot (above
//                                                               the views) on every render; without it #ask stays empty
// present's, frame's, ask's and askSlot's ctx = the page state (metric, details, product, canApply, discover,
// coachLine) plus defs and view, and the hooks:
//   items(view, metric?) -> Promise<{ title, columns, rows, more }>   the rows behind a view's numbers, read on demand
//                                                               from Wit's own tools (paradigms/items.js); rows are
//                                                               { id, cells: [plain text], href?, why? }
//   answers: [{ q, answer, evidence, at }]                      this design's Ask answers, newest first (also model.answers)
//   alt: string | null                                          the paradigm's own place in the URL (`alt=`, e.g. Matrix's depth)
// ask's ctx also has `data`, the tool answers by name. model.items names the view's source ({ kind, tool }), never data.
// mount's page = { items, go(patch), state(), rerender(), ask(text) }: go changes the URL state (view, metric,
// details, alt, ...; alt alone reads no data again), state() is the current one, rerender() draws the view again.
// nav's ctx is only { view, defs }.
// test/paradigm-parity.test.ts is the gate: every paradigm offers everything Classic offers.
import { parseHash, renderSummary, VIEWS } from "../nav.js";
import { PICS } from "../code/pics.js";
import { esc } from "../format.js";
import { classicParadigm } from "./classic.js";
import { matrixParadigm } from "./matrix.js";
import { viewModel } from "./model.js";
import { isRemoved } from "./removed.js";
import { samsaraParadigm } from "./samsara.js";

export const PARADIGMS = [classicParadigm, samsaraParadigm, matrixParadigm];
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

/** A view's summary in a paradigm: its own presentation of the view model, else Classic's, in its frame (if it has one). */
export function presentView(p, view, data, defs, s = {}) {
  const ctx = { ...s, defs, view };
  const model = viewModel(view, data, ctx);
  const html = p.present(view, model, ctx) ?? renderSummary(view, data, defs, s);
  return p.frame ? p.frame(view, html, ctx, model) : html;
}

/** A paradigm's view tabs for the page state: nav gets only the current view and the metric registry. */
export const navFor = (p, views, state) => p.nav(views, { view: state.view, defs: state.defs ?? [] });

/**
 * The one paradigm wired to the page: show(p) disposes the one shown before and mounts p (when it
 * has a mount) with the page's hooks, so no paradigm's listeners outlive it. Showing the same paradigm again does nothing
 * and returns false.
 */
export function paradigmStage(doc, win, page) {
  let shown = null;
  let dispose = null;
  return {
    show(p) {
      if (p === shown) return false;
      dispose?.();
      shown = p;
      dispose = p.mount?.(doc, win, page) ?? null;
      return true;
    },
  };
}

/** The design a page was asked for, as named: the hash's, when it names one, else a `?paradigm=` before the #, else the saved choice. */
function askedFor(hash, saved, search) {
  const query = String(hash ?? "").split("?")[1] ?? "";
  if (new URLSearchParams(query).has("paradigm")) return parseHash(hash).paradigm;
  const outer = new URLSearchParams(search);
  return outer.has("paradigm") ? outer.get("paradigm") : saved;
}

/** The paradigm a page opens in: the one it was asked for (askedFor), a bad or removed one being Classic. */
export const paradigmFrom = (hash, saved, search = "") => paradigmOf(askedFor(hash, saved, search)).id;

/** The removed design (UX-29) a page was asked for, by the same rule as paradigmFrom, or null: the page opens Classic and says so. */
export function removedFrom(hash, saved, search = "") {
  const id = askedFor(hash, saved, search);
  return isRemoved(id) ? id : null;
}

/**
 * Each lens's glyph, drawn in a 32×32 box with currentColor: a plain grid (Classic), a wheel
 * (Samsara), falling glyph columns (Matrix). A paradigm without one gets the grid.
 */
const LENS_GLYPH = {
  classic: '<rect x="4" y="4" width="10" height="10" rx="2"/><rect x="18" y="4" width="10" height="10" rx="2"/><rect x="4" y="18" width="10" height="10" rx="2"/><rect x="18" y="18" width="10" height="10" rx="2"/>',
  samsara: '<circle cx="16" cy="16" r="12"/><circle cx="16" cy="16" r="3.5"/><path d="M16 4v8.5M16 19.5V28M4 16h8.5M19.5 16H28M7.5 7.5l6 6M18.5 18.5l6 6M24.5 7.5l-6 6M13.5 18.5l-6 6"/>',
  matrix: '<path d="M8 4v3M8 11v2M8 17v5M16 3v5M16 12v4M16 20v2M24 5v2M24 11v5M24 20v3"/><rect x="13.5" y="25" width="5" height="4" rx="1" fill="currentColor"/><rect x="5.5" y="25" width="5" height="4" rx="1" opacity=".55"/><rect x="21.5" y="26" width="5" height="3" rx="1" opacity=".55"/>',
};
const glyph = (id) => `<svg class="lens-g" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${LENS_GLYPH[id] ?? LENS_GLYPH.classic}</g></svg>`;

/**
 * The design bar's switcher: a labelled radiogroup of lens tiles (glyph, name, one line), only the
 * checked one in the tab order, and one indicator that slides under it (--i of --n). Its look is
 * the shell's .dbar, which takes no paradigm token, so it is the same in every design and theme.
 */
export function paradigmSwitcher(current) {
  const on = paradigmOf(current).id;
  const i = PARADIGMS.findIndex((p) => p.id === on);
  const tiles = PARADIGMS.map((p) => `<button type="button" role="radio" class="lens" data-paradigm="${p.id}" aria-checked="${p.id === on}" tabindex="${p.id === on ? 0 : -1}" aria-describedby="lens-d-${p.id}">${glyph(p.id)}<span class="lens-t"><span class="lens-n">${esc(p.label)}</span><span class="lens-d" id="lens-d-${p.id}" aria-hidden="true">${esc(p.blurb)}</span></span></button>`).join("");
  return `<div class="dbar-in"><p class="dbar-l" id="paradigm-l">Design</p><div class="lenses" role="radiogroup" aria-labelledby="paradigm-l" id="paradigms" style="--n:${PARADIGMS.length};--i:${i}">${tiles}<span class="lens-ind" aria-hidden="true"></span></div></div>`;
}

/** The radio an arrow, Home or End key moves to from `current` (wrapping), or null for any other key. */
export function nextParadigm(current, key) {
  const ids = PARADIGMS.map((p) => p.id);
  const i = ids.indexOf(paradigmOf(current).id);
  const j = key === "ArrowRight" || key === "ArrowDown" ? i + 1 : key === "ArrowLeft" || key === "ArrowUp" ? i - 1 : key === "Home" ? 0 : key === "End" ? ids.length - 1 : null;
  return j == null ? null : ids[(j + ids.length) % ids.length];
}

/** The most Ask answers kept, newest first. */
export const ANSWER_LIMIT = 20;
const VIEW_KEYS_ASK = new Set(VIEWS.map((v) => v.key));
/**
 * The answers with a paradigm's new one first: its question, its html and its evidence (known views,
 * on Code with its View when it names a known one, with a metric id or none; anything else is left out). Null, a malformed answer or an empty question leaves the list as it is.
 */
export function addAnswer(list, q, a, at) {
  const text = String(q ?? "").trim();
  if (!text || typeof a?.answer !== "string" || !a.answer) return list;
  const evidence = (Array.isArray(a.evidence) ? a.evidence : []).filter((e) => VIEW_KEYS_ASK.has(e?.view) && (e.metric === undefined || typeof e.metric === "string")).map((e) => ({ view: e.view, ...(e.view === "code" && PICS.code.some((p) => p.key === e.pic) ? { pic: e.pic } : {}), ...(e.metric === undefined ? {} : { metric: e.metric }) }));
  return [{ q: text, answer: a.answer, evidence, at }, ...list].slice(0, ANSWER_LIMIT);
}
