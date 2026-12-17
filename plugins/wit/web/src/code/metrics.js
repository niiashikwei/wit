// The Code view's metrics scorecard (ARCH-17): the DORA four and the common static-analysis, quality and
// design metrics, each with its value now, a rating, what it is and how Wit measures it. The words come
// from the metric registry; DORA is rated by its own bands (elite to low), the rest by the registry's.
import { BAND_LABEL, STATUS_LABEL, bandOf, bandStatus, esc, fmtMs, fmtNum, fmtPct, fmtUnit, pill } from "../format.js";

export const CV_METRIC_IDS = [
  "dora.deployFrequency", "dora.leadTime", "dora.changeFailureRate", "dora.timeToRestore",
  "code.complexity", "code.cognitive", "code.maintainability", "code.duplication", "code.nesting", "code.size",
  "coverage.lines", "coverage.branches", "code.churn", "arch.instability", "code.hotspots", "arch.cycles",
];

const pct = (v) => fmtPct(v, v < 0.1 && v > 0 ? 1 : 0);
const NO_SCAN = "No code scan yet.";
const NO_FNS = "No functions scanned.";

/** Each code metric: its value, how it is shown, and why it is empty. */
const CODE = {
  "code.complexity": { get: (m) => m.complexity, show: pct, empty: NO_FNS },
  "code.cognitive": { get: (m) => m.cognitive, show: pct, empty: NO_FNS },
  "code.maintainability": { get: (m) => m.maintainability, show: (v) => v.toFixed(1), empty: NO_FNS },
  "code.duplication": { get: (m) => m.duplication.share, show: (v, m) => `${pct(v)} · ${fmtNum(m.duplication.lines)} lines`, empty: "No code lines scanned." },
  "code.nesting": { get: (m) => m.nesting, show: pct, empty: NO_FNS },
  "code.size": { get: (m) => m.size.nloc, show: (v, m) => `${fmtNum(v)} lines · ${fmtNum(m.size.files)} files · ${fmtNum(m.size.functions)} functions`, empty: NO_SCAN },
  "coverage.lines": { get: (m) => m.coverageLines, show: pct, empty: "No coverage report has measured these files." },
  "coverage.branches": { get: (m) => m.coverageBranches, show: pct, empty: "No coverage report has measured branches in these files." },
  "code.churn": { get: (m) => m.churnPerWeek, show: (v) => `${fmtNum(Math.round(v))} lines/wk`, empty: "The range has no length." },
  "arch.instability": { get: (m) => m.instability, show: (v) => v.toFixed(2), empty: "No imports between modules." },
  "code.hotspots": { get: (m) => m.hotspots, show: fmtNum, empty: NO_SCAN },
  "arch.cycles": { get: (m) => m.cycles, show: fmtNum, empty: NO_SCAN },
};

const NO_DEPLOYS = "No deploys in the range.";

/** Each DORA metric: its part of wit_dora, how it is shown, and why it is empty when deploys exist. */
const DORA = {
  "dora.deployFrequency": { part: (d) => d.frequency, value: (p) => p.perWeek, show: (v) => fmtUnit(v, "perWeek"), empty: NO_DEPLOYS },
  "dora.leadTime": { part: (d) => d.leadTime, value: (p) => p.p50, show: fmtMs, empty: "No lead time measured: no deploy linked to its commits." },
  "dora.changeFailureRate": { part: (d) => d.failureRate, value: (p) => p.rate, show: pct, empty: NO_DEPLOYS },
  "dora.timeToRestore": { part: (d) => d.restore, value: (p) => p.p50, show: fmtMs, empty: "No failed deploy in the range, so nothing to restore." },
};

function doraRow(id, dora) {
  const r = DORA[id];
  if (!dora) return { shown: "–", status: "unknown", word: null, why: "Reading the delivery data…" };
  if (!dora.deploys) return { shown: "–", status: "unknown", word: null, why: NO_DEPLOYS };
  const p = r.part(dora);
  const v = r.value(p);
  if (v == null) return { shown: "–", status: "unknown", word: null, why: r.empty };
  return { shown: r.show(v), status: bandStatus(p.band), word: BAND_LABEL[p.band], why: null };
}

function codeRow(id, m, def) {
  const r = CODE[id];
  const v = m ? r.get(m) : null;
  if (v == null) return { shown: "–", status: "unknown", word: null, why: m ? r.empty : NO_SCAN };
  const status = bandOf(def, v);
  return { shown: r.show(v, m), status, word: status === "unknown" ? null : STATUS_LABEL[status], why: null };
}

/** The scorecard's rows, in CV_METRIC_IDS order: m is wit_codebase's metrics, dora wit_dora's answer (either may not be here yet). */
export function cvMetricRows(m, dora, defs) {
  return CV_METRIC_IDS.map((id) => {
    const def = (defs ?? []).find((d) => d.id === id) ?? null;
    const row = id in DORA ? doraRow(id, dora) : codeRow(id, m, def);
    return { id, dora: id in DORA, name: def?.name ?? id, what: def?.short ?? "", how: def ? `${def.formula}. From ${def.source}.` : "", ...row };
  });
}

/** The scorecard as a table; ctx.flowHref links each DORA row to Flow's charts. */
export function cvMetrics(rows, ctx) {
  const rating = (r) => (r.word ? pill(r.status, r.word) : r.why ? pill("unknown") : '<span class="meta">Not rated</span>');
  const now = (r) => `${esc(r.shown)}${r.why ? ` <span class="meta">${esc(r.why)}</span>` : ""}`;
  const how = (r) => `${esc(r.how)}${r.dora ? ` <a href="${esc(ctx.flowHref)}">See it over time in Flow</a>` : ""}`;
  const body = rows.map((r) => `<tr><th scope="row"><a href="#glossary?metric=${esc(r.id)}">${esc(r.name)}</a></th><td class="num">${now(r)}</td><td>${rating(r)}</td><td>${esc(r.what)}</td><td class="meta">${how(r)}</td></tr>`).join("");
  return `<section class="cv-metrics" aria-labelledby="cv-met-h"><h3 id="cv-met-h">Metrics</h3><div class="tablewrap"><table class="cv-met-table"><caption>The DORA delivery metrics and the common code metrics: the value now, its rating, what it is and how Wit measures it</caption><thead><tr><th scope="col">Metric</th><th scope="col" class="num">Now</th><th scope="col">Rating</th><th scope="col">What it is</th><th scope="col">How Wit measures it</th></tr></thead><tbody>${body}</tbody></table></div></section>`;
}

/** The duplicated copies (ARCH-15), largest first: each place a link to its file, with its lines. */
export function cvCopies(copies, href) {
  const place = (p) => `<a href="${esc(href(p.path))}" data-focus="${esc(p.path)}">${esc(p.path)}</a> lines ${esc(p.startLine)}–${esc(p.endLine)}`;
  const size = (g) => g.reduce((t, p) => t + p.endLine - p.startLine + 1, 0);
  const items = copies.map((g) => `<li>${g.map(place).join(", ")} <span class="meta">${esc(`${fmtNum(size(g))} lines in ${g.length} ${g.length === 1 ? "place" : "places"}`)}</span></li>`).join("");
  return `<section class="cv-dups" aria-labelledby="cv-dup-h"><h3 id="cv-dup-h">Duplicated code</h3>${items ? `<ol class="plain">${items}</ol>` : '<p class="meta">No duplicated code: no run of 50 tokens appears twice.</p>'}</section>`;
}
