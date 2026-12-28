// The Code view's metrics scorecard (ARCH-17): two groups, Pipeline (the DORA four, build duration and
// success, commits to main) and Code (the common static-analysis, testing and design metrics), each row
// with its value now, a rating, what it is and how Wit measures it. The words come from the metric
// registry; DORA is rated by its own bands (elite to low), the rest by the registry's.
import { BAND_LABEL, STATUS_LABEL, bandOf, bandStatus, esc, fmtMs, fmtNum, fmtPct, fmtUnit, pill } from "../format.js";

export const CV_METRIC_GROUPS = [
  { name: "Pipeline", ids: ["dora.deployFrequency", "dora.leadTime", "dora.changeFailureRate", "dora.timeToRestore", "ci.buildDuration", "ci.buildSuccess", "git.commitsToMain"] },
  {
    name: "Code",
    ids: [
      "code.complexity", "code.cognitive", "code.maintainability", "code.duplication", "code.nesting", "code.size",
      "coverage.lines", "coverage.branches", "tests.testedness", "code.changeRisk", "code.churn",
      "arch.instability", "arch.coupling", "code.cohesion", "code.hotspots", "arch.cycles",
    ],
  },
];
export const CV_METRIC_IDS = CV_METRIC_GROUPS.flatMap((g) => g.ids);
const GROUP_OF = Object.fromEntries(CV_METRIC_GROUPS.flatMap((g) => g.ids.map((id) => [id, g.name])));
const plural = (n, one, many = `${one}s`) => `${fmtNum(n)} ${n === 1 ? one : many}`;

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
  "tests.testedness": { get: (m) => m.testedness, show: (v) => `${v.toFixed(1)} per 100 lines`, empty: "No source lines scanned." },
  "code.changeRisk": { get: (m) => m.changeRisk.share, show: (v, m) => `${pct(v)} · ${fmtNum(m.changeRisk.risky)} of ${plural(m.changeRisk.measured, "file")}`, empty: "No coverage report has measured these files." },
  "arch.instability": { get: (m) => m.instability, show: (v) => v.toFixed(2), empty: "No imports between modules." },
  "arch.coupling": { get: (m) => m.coupling.median, show: (v, m) => `${plural(v, "file")}${m.coupling.share == null ? "" : ` · ${pct(m.coupling.share)} of the others`}`, empty: "No source files scanned." },
  "code.cohesion": { get: (m) => m.cohesion.share, show: (v, m) => `${pct(v)} · ${plural(m.cohesion.classes, "class", "classes")}`, empty: "No class with two or more methods." },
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

/** Each pipeline metric: its value in wit_dora's delivery part, how it is shown, and why it is empty. */
const noRuns = (p) => `No CI runs on ${p.mainBranch ?? "the main branch"} read: turn on GitHub reading, or nothing has run.`;
const PIPE = {
  "ci.buildDuration": { get: (p) => p.buildDurationP50, show: fmtMs, empty: (p) => (p.builds ? "No green build with a duration in the range." : noRuns(p)) },
  "ci.buildSuccess": { get: (p) => p.buildSuccess, show: (v, p) => `${pct(v)} · ${plural(p.builds, "build")}`, empty: noRuns },
  "git.commitsToMain": { get: (p) => p.commitsToMainPerWeek, show: (v) => `${v}/wk`, empty: () => "No git history read." },
};

function pipeRow(id, dora, def) {
  const r = PIPE[id];
  const p = dora?.delivery;
  if (!p) return { shown: "–", status: "unknown", word: null, why: "Reading the delivery data…" };
  return rated(r.get(p), def, (v) => r.show(v, p), () => r.empty(p));
}

/** A value rated by the registry's bands; empty (with the reason) when there is none. */
function rated(v, def, show, empty) {
  if (v == null) return { shown: "–", status: "unknown", word: null, why: empty() };
  const status = bandOf(def, v);
  return { shown: show(v), status, word: status === "unknown" ? null : STATUS_LABEL[status], why: null };
}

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
  return rated(m ? r.get(m) : null, def, (v) => r.show(v, m), () => (m ? r.empty : NO_SCAN));
}

/** The scorecard's rows, in CV_METRIC_IDS order: m is wit_codebase's metrics, dora wit_dora's answer (either may not be here yet). */
export function cvMetricRows(m, dora, defs) {
  return CV_METRIC_IDS.map((id) => {
    const def = (defs ?? []).find((d) => d.id === id) ?? null;
    const row = id in DORA ? doraRow(id, dora) : id in PIPE ? pipeRow(id, dora, def) : codeRow(id, m, def);
    return { id, group: GROUP_OF[id], dora: id in DORA, name: def?.name ?? id, what: def?.short ?? "", how: def ? `${def.formula}. From ${def.source}.` : "", ...row };
  });
}

/** The scorecard as a table; ctx.deliveryHref links each DORA row to Code › Delivery's charts (FLOW-14). */
export function cvMetrics(rows, ctx) {
  const rating = (r) => (r.word ? pill(r.status, r.word) : r.why ? pill("unknown") : '<span class="meta">Not rated</span>');
  const now = (r) => `${esc(r.shown)}${r.why ? ` <span class="meta">${esc(r.why)}</span>` : ""}`;
  const how = (r) => `${esc(r.how)}${r.dora ? ` <a href="${esc(ctx.deliveryHref)}">See delivery</a>` : ""}`;
  const row = (r) => `<tr><th scope="row"><a href="#glossary?metric=${esc(r.id)}">${esc(r.name)}</a></th><td class="num">${now(r)}</td><td>${rating(r)}</td><td>${esc(r.what)}</td><td class="meta">${how(r)}</td></tr>`;
  const groups = [...new Set(rows.map((r) => r.group))];
  const body = groups.map((g) => `<tbody><tr class="cv-met-group"><th scope="rowgroup" colspan="5">${esc(g)}</th></tr>${rows.filter((r) => r.group === g).map(row).join("")}</tbody>`).join("");
  return `<section class="cv-metrics" aria-labelledby="cv-met-h"><h3 id="cv-met-h">Metrics</h3><div class="tablewrap"><table class="cv-met-table"><caption>The delivery pipeline's metrics (DORA among them) and the common code metrics: the value now, its rating, what it is and how Wit measures it</caption><thead><tr><th scope="col">Metric</th><th scope="col" class="num">Now</th><th scope="col">Rating</th><th scope="col">What it is</th><th scope="col">How Wit measures it</th></tr></thead>${body}</table></div></section>`;
}

/** The duplicated copies (ARCH-15), largest first: each place a link to its file, with its lines. */
export function cvCopies(copies, href) {
  const place = (p) => `<a href="${esc(href(p.path))}" data-focus="${esc(p.path)}">${esc(p.path)}</a> lines ${esc(p.startLine)}–${esc(p.endLine)}`;
  const size = (g) => g.reduce((t, p) => t + p.endLine - p.startLine + 1, 0);
  const items = copies.map((g) => `<li>${g.map(place).join(", ")} <span class="meta">${esc(`${fmtNum(size(g))} lines in ${g.length} ${g.length === 1 ? "place" : "places"}`)}</span></li>`).join("");
  return `<section class="cv-dups" aria-labelledby="cv-dup-h"><h3 id="cv-dup-h">Duplicated code</h3>${items ? `<ol class="plain">${items}</ol>` : '<p class="meta">No duplicated code: no run of 50 tokens appears twice.</p>'}</section>`;
}

/** A short list of files (the riskiest to change, the least cohesive classes): each a link to its file at a line,
 *  with what is there and its figure; `none` when the list is empty. */
export function cvFiles(id, title, items, href, none) {
  const item = (f) => `<li><a href="${esc(href(f.path))}" data-focus="${esc(f.path)}">${esc(f.path)}</a> line ${esc(f.line)} <code>${esc(f.label)}</code> <span class="meta">${esc(f.figure)}</span></li>`;
  return `<section class="cv-files" aria-labelledby="${esc(id)}"><h3 id="${esc(id)}">${esc(title)}</h3>${items.length ? `<ol class="plain">${items.map(item).join("")}</ol>` : `<p class="meta">${esc(none)}</p>`}</section>`;
}
