// What the paradigms word the same way: a trend's size, a band's word, how much a verdict needs a
// look, and verdicts tallied in words. Samsara, Matrix and Hybrid read these instead of
// keeping their own copies. Plain names (no paradigm prefix): the page bundle shares one scope.

/** A trend's size in words: a whole percentage either way round, or "sharply" past 300%. */
export const pctText = (p) => (Math.abs(p) > 3 ? "sharply" : `${Math.round(Math.abs(p) * 100)}%`);

/** A judged band's word. */
export const BAND_WORD = { good: "Good", warn: "Needs a look", bad: "Bad" };

/** How much a verdict needs a look: bad most, then warn and good; unknown (not judged) least. */
export const SEVERITY = { bad: 3, warn: 2, good: 1, unknown: 0 };

/**
 * Verdicts counted in words, in the order of `words`, zeros left out: [[verdict, "2 helping"], …].
 * A word may be a function of the count, to agree with it ("1 needs a look", "2 need a look").
 */
export function tallyOf(verdicts, words) {
  return Object.entries(words)
    .map(([k, w]) => [k, verdicts.filter((v) => v === k).length, w])
    .filter(([, n]) => n)
    .map(([k, n, w]) => [k, `${n} ${typeof w === "function" ? w(n) : w}`]);
}

/** What a number can rest on, least sure first: no data yet, early (still calibrating), an estimate, measured. */
export const CERTAINTY = ["none", "early", "estimate", "measured"];
const CERTAINTY_ESTIMATE = /≈|estimat|would|likely/i;
/**
 * How sure a key number is, as an index into CERTAINTY: calibrating is early, no value is none, a
 * display or definition that says it is estimated (≈, estimated, would, likely) is an estimate, else measured.
 */
export function certaintyOf(n, def) {
  if (/^Calibrating/.test(n.display)) return 1;
  if (n.value == null) return 0;
  return CERTAINTY_ESTIMATE.test(`${n.display} ${def?.short} ${def?.definition}`) ? 2 : 3;
}

/**
 * A view's extra content as a design shows it: the Code view's (the shared renderers, code/*.js) in
 * the design's own frame, `<div class="cv-frame cv-frame-<design>">`, which its CSS dresses with its
 * own tokens (cvFrameCss); every other view's as it is.
 */
export const cvFramed = (design, m) => (m.view === "code" && m.extraHtml ? `<div class="cv-frame cv-frame-${design}" data-cv-design="${design}" data-cv-level="${m.code?.level ?? "none"}">${m.extraHtml}</div>` : m.extraHtml);

/**
 * A design's dress for the shared Code view: its tokens mapped onto the renderers' variables (nodes,
 * edges, cycles, the five colour steps of a treemap) and any rules of its own for the frame, all
 * scoped to the design. vars: { node, nodeInk, edge, cycle, heat: [5], none }; rules: [selector-in-frame, body][].
 */
export function cvFrameCss(design, vars, rules = []) {
  const sel = `:root[data-paradigm="${design}"] .cv-frame`;
  const decl = [["--cv-node", vars.node], ["--cv-node-ink", vars.nodeInk], ["--cv-edge", vars.edge], ["--cv-cycle", vars.cycle], ...vars.heat.map((h, i) => [`--cv-heat-${i}`, h]), ["--cv-heat-none", vars.none]].map(([k, v]) => `${k}:${v}`).join(";");
  // The picked picture in the lens switch takes the node pair, which each design keeps at AA.
  const lens = `${sel} .cv-lens a[aria-current="true"]{background:var(--cv-node-ink);color:var(--cv-node)}`;
  return [`${sel}{${decl}}`, lens, ...rules.map(([s, body]) => `${sel} ${s}{${body}}`)].join("\n");
}
