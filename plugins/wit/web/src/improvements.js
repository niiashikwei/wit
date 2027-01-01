// Improvements, Discover's home since 2.16 (DISC-7, TRIAL-4, UI-35): its four Views as pure functions over
// the tools' answers. Next is the briefing's changes in its order, each row keeping its briefing rank;
// Trials the trials with the comparison so far; Guardrails the rules once, at the latest report's commit,
// with Held back; Catalogue what the project needs, the scan and the benchmarks.
import { esc, fmtNum, fmtPct, fmtMoney, pill } from "./format.js";
import { briefAssume, briefCounted, briefHref, briefInstead, briefItemHref, briefKeep, briefNoPrice, briefPageLabel, briefPriced, briefSure, briefUsd } from "./briefing.js";
import { decisionCard, PERIOD_CONFOUNDER, renderBench, renderNeeds, renderTrials, scanPanel, valueText } from "./lens.js";
import { actionButton, skeleton } from "./nav.js";
import { PICS, picFor } from "./code/pics.js";

// ---------------------------------------------------------------- the Views nav

/** Next · Trials · Guardrails · Catalogue as links, the one shown marked as the page, and that View's question (its ⌘K hint). */
export function impNav(pic, href) {
  const links = PICS.improvements.map(({ key, label }) => `<a href="${esc(href(key))}" data-pic="${key}"${key === pic ? ' aria-current="page"' : ""}>${esc(label)}</a>`).join("");
  return `<nav class="cv-lens imp-views" aria-label="Improvements views">${links}</nav><p class="meta imp-note">${esc(PICS.improvements.find((p) => p.key === pic).hint)}</p>`;
}

// ---------------------------------------------------------------- Next

/** The briefing's changes (the items the server marks so), in its order: one item, one row (the briefing already shows a wrapped improvement once). */
export const nextRows = (b) => b.items.filter((x) => x.change);
/** Every kind the server names with its count (0 too), in its order, then any other kind the rows show. */
export function nextKinds(rows, kinds = []) {
  const m = new Map(kinds.map((k) => [k, 0]));
  for (const x of rows) m.set(x.kind, (m.get(x.kind) ?? 0) + 1);
  return [...m];
}
const impPlural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Next's headline: after the critical items, the first priced change with its assumption; the changes and what the priced ones are worth, as the briefing counts them (one switch). */
export function nextHeadline(b) {
  const rows = nextRows(b);
  if (!rows.length) return "Nothing to change next: the briefing has no change ranked.";
  const crit = b.items.filter((x) => x.tier === 1).length;
  const priced = rows.filter(briefPriced);
  if (!priced.length) return `${impPlural(rows.length, "change")}, none priced yet: start with “${rows[0].title}”.`;
  const first = priced[0];
  const lead = `${crit ? `After the ${impPlural(crit, "critical item")}, start` : "Start"} with “${first.title}” (≈${briefUsd(first.expectedUsdMonth)}/month expected${briefAssume(first)})`;
  const counted = priced.filter(briefCounted);
  const worth = `priced worth ≈${briefUsd(counted.reduce((s, x) => s + x.expectedUsdMonth, 0))}/month expected`;
  return `${lead}; ${impPlural(rows.length, "change")}, ${counted.length === priced.length ? `the ${priced.length} ${worth}` : `${counted.length} of the ${priced.length} ${worth} (only one switch counts)`}.`;
}

/** The critical items pinned above the list, as not changes, in briefing order, each with its page. */
export function nextCritical(b) {
  const crit = b.items.filter((x) => x.tier === 1);
  if (!crit.length) return "";
  const li = crit.map((x) => `<li data-item="${esc(x.id)}">${esc(x.title)} (<a href="${esc(briefHref(x.page))}">${esc(briefPageLabel(x.page))} →</a>)</li>`).join("");
  return `<section class="nx-crit" id="next-critical" aria-labelledby="nxc-h"><h2 id="nxc-h">${crit.length} critical first, not changes</h2><ul class="plain">${li}</ul></section>`;
}

/** The note under the critical line: rows carry their briefing rank; the ranks between them are flagged, not changes. */
export function nextFlagged(b, rows) {
  const ids = new Set(rows.map((x) => x.id));
  const flagged = b.items.filter((x) => x.tier === 2 && !ids.has(x.id));
  const base = "Rows carry their rank in Overview's briefing.";
  if (!flagged.length) return `<p class="meta nx-note">${base}</p>`;
  const ranks = flagged.map((x) => `#${x.rank}`);
  const list = ranks.length === 1 ? ranks[0] : `${ranks.slice(0, -1).join(", ")} and ${ranks.at(-1)}`;
  const verb = ranks.length === 1 ? "is flagged, not a change" : "are flagged, not changes";
  return `<p class="meta nx-note">${base} ${list} ${verb} (<a href="${esc(briefItemHref(flagged[0].id))}">Overview</a>).</p>`;
}

/** Already earning: the Keep, apart, never ranked or counted. */
export function nextKeep(b) {
  const keep = briefKeep(b);
  return keep ? `<section class="nx-keep" id="next-keep" aria-labelledby="nxk-h"><h2 id="nxk-h">Already earning</h2>${keep}</section>` : "";
}

const nxDl = (dt, dd) => `<div><dt>${esc(dt)}</dt><dd>${esc(dd)}</dd></div>`;
/** A row's figures: Expected a month · Worth if it works · Sure · Effort · undo; an unpriced row says why, and a switch instead of another (`instead`) that it isn't in the total. */
function nxFigures(x, instead) {
  const priced = briefPriced(x);
  const range = priced ? (x.valueUsdMonth.low === x.valueUsdMonth.high ? briefUsd(x.valueUsdMonth.low) : `${briefUsd(x.valueUsdMonth.low)}–${briefUsd(x.valueUsdMonth.high)} (unweighted)`) : "–";
  const sure = x.confidence == null ? "–" : briefSure(x);
  return `<dl class="nx-dl">${nxDl("Expected a month", priced ? `≈${briefUsd(x.expectedUsdMonth)}${briefAssume(x)}${instead && `. ${instead}`}` : briefNoPrice(x))}${nxDl("Worth if it works", range)}${nxDl("Sure", sure)}${nxDl("Effort · undo", [x.effort, x.undo].filter(Boolean).join(" · ") || "–")}</dl>`;
}

/** What a row opens to: Discover's decision card for a recommendation, else its evidence and how to do and undo it. */
function nxMore(x, recs, ctx) {
  const r = recs.find((y) => y.id === x.id);
  if (r) return decisionCard(r, { canChange: ctx.canApply });
  return `<h4>Evidence</h4><p>${esc(x.why)}</p>${x.basis ? `<p class="meta">${esc(x.basis)}</p>` : ""}<h4>How to do it, and how to undo it</h4><p>${esc(x.act.how)}</p>${x.undo ? `<p>Undo: ${esc(x.undo)}</p>` : ""}`;
}

/** One row: its rank (the briefing's), kind, title, evidence link, figures, Apply… where it applies, and Details opening it in place; a link naming it focuses it (tabindex -1). */
export function nextRow(x, ctx, recs, actions, instead = "") {
  const open = ctx.open.includes(x.id);
  const hidden = ctx.kind && ctx.kind !== x.kind;
  const by = `aria-describedby="nh-${esc(x.id)}"`;
  const a = actions.find((y) => y.id === x.id && y.status === "suggested");
  const apply = a && ctx.canApply ? actionButton(a, { canApply: true }).replace("<button ", `<button ${by} `) : "";
  return `<li id="next-${esc(x.id)}" class="nx-row" data-kind="${esc(x.kind)}" tabindex="-1"${hidden ? " hidden" : ""}>
    <div class="nx-top"><span class="nx-rank" aria-hidden="true">${x.rank}</span><span class="nx-kind">${esc(x.kind)}</span></div>
    <h3 id="nh-${esc(x.id)}"><span class="sr">${x.rank}. </span>${esc(x.title)}</h3>
    <p class="meta nx-ev">evidence: <a href="${esc(briefHref(x.evidence.page))}">${esc(briefPageLabel(x.evidence.page))}</a></p>
    ${nxFigures(x, instead)}
    <p class="nx-acts">${apply}<button type="button" class="nx-open" data-act="next-open" data-id="${esc(x.id)}" aria-expanded="${open}" aria-controls="nx-${esc(x.id)}" ${by}>Details</button></p>
    <div class="nx-more" id="nx-${esc(x.id)}"${open ? "" : " hidden"}>${open ? nxMore(x, recs, ctx) : ""}</div>
  </li>`;
}

/** The Kind filter: All and each kind with its count, as buttons, and as a 44 px select on a phone. */
function nxKindFilter(rows, kind, order) {
  const kinds = [["", rows.length], ...nextKinds(rows, order)];
  const label = (k, n) => `${k || "All"} ${n}`;
  const btns = kinds.map(([k, n]) => `<button type="button" class="brief-f" data-act="next-kind" data-kind="${esc(k)}" aria-pressed="${(kind ?? "") === k}">${esc(label(k, n))}</button>`).join("");
  const opts = kinds.map(([k, n]) => `<option value="${esc(k)}"${(kind ?? "") === k ? " selected" : ""}>${esc(label(k, n))}</option>`).join("");
  return `<div class="nx-kinds" id="next-kinds"><div class="brief-filter nx-kinds-btns" role="group" aria-label="Kind">${btns}</div><select id="next-kind-select" data-act="next-kind-select" aria-label="Kind">${opts}</select></div>`;
}

/** Next: the critical line, the note on ranks, the Kind filter, the ranked list, Show dismissed, and Already earning. */
export function nextView(data, ctx) {
  const b = data.wit_briefing;
  if (!b) return skeleton();
  const recs = data.wit_discover?.recommendations ?? [];
  const dismissed = ctx.dismissed ?? [];
  const all = nextRows(b);
  const rows = all.filter((x) => !dismissed.includes(x.id));
  const hidden = all.length - rows.length;
  const undo = hidden ? `<button type="button" class="link" data-act="rec-undismiss">Show ${hidden} dismissed</button>` : "";
  const list = `<h2 class="sr" id="next-h">Every next step, ranked</h2><ol role="list" id="next-list" aria-labelledby="next-h">${rows.map((x) => nextRow(x, ctx, recs, data.wit_actions?.actions ?? [], briefInstead(x, b))).join("")}</ol>`;
  return `${nextCritical(b)}${nextFlagged(b, all)}${nxKindFilter(rows, ctx.kind, b.changeKinds)}${list}${undo}${nxRate(b.rate)}${nextKeep(b)}`;
}
/** What turns minutes into dollars, and where to set it: in full, and short on a phone. */
function nxRate(r) {
  const at = `$${r.usdPerHour}/h, ${r.isDefault ? "the default" : "your rate"}`;
  return `<p class="meta nx-rate" id="next-rate"><span class="nx-rate-long">Minutes are turned into dollars at ${esc(at)}. <a href="#practices">Set your rate in Practices</a></span><span class="nx-rate-short">Dollars at ${esc(at)} · <a href="#practices">set yours</a></span></p>`;
}

// ---------------------------------------------------------------- Trials

/** A running trial's day and its sessions since, against the trial's own rules: never "51 of 5". */
export const trialDay = (t) => (t.day ? `day ${t.day} of ${t.days}` : "");
export const trialSessions = (t) => (t.sessions.since >= t.minSessions ? `${t.sessions.since}, past the ${t.minSessions} needed` : `${t.sessions.since} of ${t.minSessions}`);
const IMP_UNIT_FMT = { usd: (v) => fmtMoney(v), pct: (v) => fmtPct(v, 1), tokens: fmtNum, count: (v) => String(Math.round(v * 10) / 10) };
const impFmt = (unit, v) => (v == null ? "–" : (IMP_UNIT_FMT[unit] ?? fmtNum)(v));
/** A trial's measures: before → since, the change and its 90% interval, and whether it is clear yet. */
function impTrialRows(t) {
  if (!t.rows?.length) return "";
  const rows = t.rows.map((r) => `<tr><th scope="row">${esc(r.name)}</th><td class="num">${esc(`${impFmt(r.unit, r.before)} → ${impFmt(r.unit, r.since)}`)}</td><td class="num">${esc(r.lo == null ? "too few sessions for an interval" : `90%: ${impFmt(r.unit, r.lo)} to ${impFmt(r.unit, r.hi)}`)}</td><td>${esc(r.label)}</td></tr>`).join("");
  return `<table class="nx-trial"><caption>${t.status === "ended" ? "The figures when it ended" : "The comparison so far"}</caption><thead><tr><th scope="col">Measure</th><th scope="col">Before → since</th><th scope="col">Interval</th><th scope="col">Clear yet?</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/** What the finished trials were: kept and reverted. */
export const impDecided = (ended) => `kept ${ended.filter((t) => t.decision === "keep").length} · reverted ${ended.filter((t) => t.decision === "revert").length}`;
/** Trials: running and finished, a running one with its day and the comparison so far, a finished one with its saved verdict; and Compare anything. */
export function trialsView(d, ui = {}) {
  if (!d) return skeleton();
  const ended = d.trials.filter((t) => t.status === "ended");
  const head = d.trials.length ? `<p class="meta" id="trials-count">${impPlural(d.trials.length - ended.length, "trial")} open · finished: ${impDecided(ended)}</p>` : "";
  const extra = d.trials.map((t) => {
    const day = t.status === "running" || t.status === "ready" ? `<p class="meta">${[trialDay(t), `Sessions since: ${trialSessions(t)}${t.sessions.since >= t.minSessions ? "" : ", needed on each side before a verdict"}`].filter(Boolean).join(" · ")}</p>` : "";
    const saved = t.status === "ended" && t.verdict ? `<p>${pill(t.verdict.advice === "keep" ? "good" : t.verdict.advice === "revert" ? "bad" : "unknown", t.verdict.label)} ${esc(t.verdict.headline)}</p><p class="meta">Confounders: ${esc(PERIOD_CONFOUNDER)}</p>` : "";
    const body = `${day}${saved}${impTrialRows(t)}`;
    return body ? `<div class="nx-trial-more" data-trial="${esc(t.id)}"><h3 class="sub">${esc(t.name)}</h3>${body}</div>` : "";
  }).join("");
  const compare = `<p class="nx-compare"><button type="button" class="btn ghost" data-act="compare-open" aria-haspopup="dialog">Compare anything…</button> <span class="meta">Any two products, a tool with and without, or before and after a moment: a change, its 90% interval and a verdict.</span></p>`;
  return `${head}${renderTrials(d.trials, { canChange: ui.canChange })}${extra}${compare}`;
}
/** Trials' headline: how many run, how many finished and what was impDecided. */
export function trialsHeadline(d) {
  if (!d?.trials.length) return "No trials yet: start one from a Try row in Next.";
  const ended = d.trials.filter((t) => t.status === "ended");
  return `${impPlural(d.trials.length - ended.length, "trial")} running; ${ended.length} finished (${impDecided(ended)}).`;
}

// ---------------------------------------------------------------- Guardrails

const impSha7 = (s) => s.slice(0, 7);
/** Where the guardrails were checked: the latest report's commit, and whether that is HEAD. */
export const guardAt = (g) => (g.at ? `${impSha7(g.at)}, the latest report${g.head ? " (HEAD)" : ""}` : "the latest report");
/** The line pinned above Guardrails' headline while CI on main fails, which the rules don't check. */
const impCiLine = (b) => {
  const ci = b.items.find((x) => x.tier === 1 && x.source === "ci");
  return ci ? `<p class="nx-crit-line" id="guard-ci">${pill("bad", "CI on main fails")} ${esc(ci.title)} (<a href="${esc(briefHref(ci.page))}">${esc(briefPageLabel(ci.page))} →</a>)</p>` : "";
};
/** Guardrails: the rules once by name, at the latest report's commit (ids in a tooltip), then Held back or the line saying when it appears. */
export function guardView(b, imp) {
  const g = b?.guardrails;
  if (!g) return `<p class="meta">No guardrail checked yet: they compare the latest test and coverage report with the one before.</p>`;
  const rules = g.results.map((r) => `<li title="${esc(r.rule)}">${pill(r.ok ? "good" : "bad", r.ok ? "Holds" : "Broken")} <b>${esc(r.name)}</b> <span class="meta">${esc(r.detail || (r.ok ? "holds" : "broken"))}</span></li>`).join("");
  const held = imp?.backlog.held ?? [];
  const heldHtml = held.length
    ? `<section id="held-back" aria-labelledby="held-h"><h2 id="held-h">Held back</h2><ul class="plain">${held.map((h) => `<li><b>${esc(h.title)}</b> <span class="meta">${esc((h.problems ?? [h.why]).join("; "))}</span></li>`).join("")}</ul></section>`
    : `<p class="meta" id="held-note">Held back appears only when the small-batch rule keeps an improvement out of Next.</p>`;
  return `<p class="meta" id="guard-at">At ${esc(guardAt(g))}</p><ul class="plain" id="guard-rules">${rules}</ul>${heldHtml}`;
}
/** Guardrails' headline: what holds, and what the rules don't cover while CI on main fails. */
export function guardHeadline(b) {
  const g = b?.guardrails;
  if (!g) return "No guardrail checked yet.";
  const at = g.at ? ` at ${impSha7(g.at)}` : "";
  const ci = b.items.some((x) => x.tier === 1 && x.source === "ci") ? "; CI on main is failing, which guardrails don't check" : "";
  const broken = g.results.filter((r) => !r.ok).length;
  return `${broken ? `${impPlural(broken, "guardrail")} broken${at}` : `The guardrails hold${at}`}${ci}.`;
}

// ---------------------------------------------------------------- Catalogue

/** Catalogue: what the project could use, where the catalogue stands with Scan, and the benchmarks. */
export function catalogueView(d, bench, ui = {}) {
  if (!d) return skeleton();
  return `${renderNeeds(d.needs)}${scanPanel(d.catalog, ui)}${renderBench(bench, ui)}`;
}
/** Catalogue's top priced change: never a Keep, which is not a change. */
export const catalogueTop = (d) => (d?.recommendations ?? []).find((r) => r.kind !== "keep" && r.value.monthly != null) ?? null;
/** Catalogue's headline: how many recommendations, and the top priced change. */
export function catalogueHeadline(d) {
  const n = d?.recommendations.length ?? 0;
  if (!n) return "Nothing to recommend yet: scan the registries, or come back after more sessions.";
  const top = catalogueTop(d);
  const needs = d.needs.length ? `${impPlural(d.needs.length, "need")} (${d.needs.map((x) => x.label).join(", ")}); ` : "";
  return `${needs}${impPlural(n, "recommendation")}; ${top ? `the top priced change is “${top.title}” (${top.evidence.grade} evidence, ${valueText(top).toLowerCase()})` : "none has a value yet"}.`;
}

// ---------------------------------------------------------------- the page

/**
 * Each View of Improvements, keyed as `PICS.improvements` is: its headline (null when it has none of its
 * own, so the page falls back to the backlog's sentence), its body under the key numbers, and what it adds
 * above the headline after the Views nav (Guardrails' red CI line). A new View is one entry here.
 */
export const IMP_VIEWS = {
  next: {
    headline: (data) => (data.wit_briefing ? nextHeadline(data.wit_briefing) : null),
    body: (data, s) => nextView(data, { open: s.improvements?.open ?? [], kind: s.improvements?.kind ?? null, canApply: !!s.canApply, dismissed: s.discover?.dismissed ?? [] }),
  },
  trials: { headline: (data) => trialsHeadline(data.wit_discover), body: (data, s, ui) => trialsView(data.wit_discover, ui) },
  guardrails: {
    headline: (data) => guardHeadline(data.wit_briefing),
    body: (data) => guardView(data.wit_briefing, data.wit_improvements),
    top: (data) => (data.wit_briefing ? impCiLine(data.wit_briefing) : ""),
  },
  catalogue: {
    headline: (data) => catalogueHeadline(data.wit_discover),
    body: (data, s, ui) => catalogueView(data.wit_discover, s.bench, { ...ui, scanning: s.discover?.scanning, running: s.benchRunning }),
  },
};
/** The View shown: the one named when it is Improvements', else Next. */
const impView = (pic) => IMP_VIEWS[picFor("improvements", pic)];

/** What goes above Improvements' headline: the Views nav, the View's question, and what the View adds there. */
export function improvementsTop(pic, data, s = {}) {
  const href = s.href ?? ((key) => `#improvements${key === "next" ? "" : `?pic=${key}`}`);
  return `${impNav(pic, href)}${impView(pic).top?.(data) ?? ""}`;
}
/** Improvements' extras for the View shown, under the key numbers. */
export function improvementsExtra(pic, data, s = {}) {
  return impView(pic).body(data, s, { canChange: !!s.canApply, now: s.now ?? s.discover?.now });
}
/** Improvements' headline for the View shown, or null for the page's own fallback. */
export const improvementsHeadline = (pic, data) => impView(pic).headline(data);
