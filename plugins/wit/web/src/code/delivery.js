// Code › Delivery (FLOW-14, 2.16): Flow's page as Code's fifth View. How fast and safely code ships,
// from wit_dora (deploys, their commits and figures, CI on main, review, the local pipeline), wit_ci
// (the critical path and its bottlenecks, CI-9) and wit_quality (waiting, hook wait by hook, FLOW-9).
// Pure functions: data in, HTML or plain values out. Its key numbers are nav.js's KEY_NUMBERS.code.delivery.
import { hbars, histogram, stackedBars } from "../charts.js";
import { esc, fmtAgo, fmtCount, fmtDate, fmtMoney, fmtMs, fmtNum, fmtPct } from "../format.js";
import { toHash } from "../nav.js";

/** The View's question, under the View nav. */
export const DL_NOTE = "How fast and safely does code ship?";
/** A file this risky to change or worse reads as risky (analyze/code/risk.ts RISK_LIMIT). */
export const DL_RISKY = 30;
const DL_RANGE_WORDS = { "1h": "the last 7 days", today: "the last 7 days", "7d": "7 days", "30d": "30 days", "90d": "90 days", all: "everything recorded" };
/** A range in words, as a sentence's "over …". */
export const dlRange = (r) => DL_RANGE_WORDS[r] ?? r ?? "the range chosen";
const dlPlural = (n, one, many = `${one}s`) => `${fmtNum(n)} ${n === 1 ? one : many}`;
const dlShort = (sha) => String(sha).slice(0, 7);
/** History from one commit to another (ARCH-25): the range between them, or the one commit when there is no start. */
const dlHistory = (from, to) => toHash({ view: "code", from: from ?? null, to });
/** How long since a time, as "2 h" (fmtAgo without "ago"). */
export const dlFor = (since, now = Date.now()) => fmtAgo(since, now).replace(/ ago$/, "");
/** The warn mark and its reason: a figure below its mark (FLOW-14), never colour alone. */
const dlWarn = (text) => `<span class="sub-warn"><span aria-hidden="true">!</span> ${esc(text)}</span>`;

/** The workflows failing on main, the longest failing first. */
export const dlFailing = (d) => (d?.ciMain ?? []).filter((c) => c.failing).sort((a, b) => a.since - b.since);

/**
 * The headline (FLOW-14): the most severe item first. While CI on main fails, a release now would
 * likely ship a failing build: inferred, as Wit doesn't know deploys are gated on CI, so never
 * "nothing can deploy". Then the delivery number that needs a look most. Null with neither (nav.js
 * says it the usual way).
 */
export function deliveryHeadline(data, nums, now = Date.now()) {
  const f = dlFailing(data.wit_dora)[0];
  const known = nums.filter((n) => n.value != null);
  const worst = known.find((n) => n.status === "bad") ?? known.find((n) => n.status === "warn");
  const tail = worst ? `${worst.name.toLowerCase()} ${worst.status === "bad" ? "needs attention" : "needs a look"} at ${worst.display}` : null;
  if (!f) return null;
  return `CI on main has failed for ${dlFor(f.since, now)}, so a release now would likely ship a failing build (inferred)${tail ? `; ${tail}` : ""}.`;
}

/** The failed jobs in words: "the integration job", "the unit and e2e jobs", or the workflow. */
const dlJobsText = (c) => (c.jobs.length ? `the ${c.jobs.length === 1 ? c.jobs[0] : `${c.jobs.slice(0, -1).join(", ")} and ${c.jobs.at(-1)}`} job${c.jobs.length === 1 ? "" : "s"}` : `the ${c.workflow} workflow`);

/**
 * CI on main's alert (FLOW-14), under the headline and above the key numbers: per failing workflow,
 * its failed jobs, the first failing commit after the last green run, the commits waiting behind it and,
 * only when local results map to that commit, how many tests fail there. A panel line, not a live region.
 */
export function deliveryAlert(d, s = {}) {
  const f = dlFailing(d);
  if (!f.length) return "";
  const line = (c) => {
    const first = `<code>${esc(dlShort(c.sha))}</code>${c.subject ? ` “${esc(c.subject)}”` : ""}`;
    const after = c.green ? `, the first failing commit after the last green one (<code>${esc(dlShort(c.green))}</code>)` : ", the first failing run Wit read";
    const behind = c.behind ? `; ${dlPlural(c.behind, "commit")} waiting behind it` : "";
    const tests = c.tests ? `; ${dlPlural(c.tests, "test")} failing at that commit in local results` : "";
    return `<p><b>CI on main fails: ${esc(dlJobsText(c))}</b>, since ${first}${after}, ${esc(dlFor(c.since, s.now))} ago${behind}${tests}. <a href="${esc(dlHistory(c.green, c.sha))}">See it in History</a></p>`;
  };
  return `<div class="dl-alert" id="dl-alert">${f.map(line).join("")}</div>`;
}

/**
 * Deploy frequency's subtitle (FLOW-7, FLOW-14): cost per deploy (≈, an estimate) and the last deploy.
 * The cost is of priced usage only, so tokens with no price are said beside it, never as $0 (PRICE-3).
 */
export function deploySub(d) {
  if (!d) return null;
  const last = d.recent?.[0];
  return [
    d.cost?.perDeploy != null ? `≈${fmtMoney(d.cost.perDeploy)} per deploy` : null,
    d.deploys && d.cost?.unpriced ? `${fmtCount(d.cost.unpriced, "token")} unpriced` : null,
    last ? `last ${fmtAgo(last.at)}` : "no deploys in range",
  ].filter(Boolean).join(" · ");
}
/** Its warn part, only while CI on main fails. */
export const deploySubWarn = (d) => {
  const f = dlFailing(d)[0];
  return f ? `CI on main failing for ${dlFor(f.since)}` : null;
};

/**
 * wit_dora with what an older or partial answer leaves out filled in (a saved snapshot, a fixture):
 * the page reads every part without guarding each one.
 */
const dlFill = (d) => ({
  rule: "main", source: "git", recent: [], weeks: [], leadHistogram: [], restore: {}, ci: { runs: 0 }, ...d,
  failureRate: { failed: 0, ...d.failureRate },
  leadTime: { samples: (d.leadHistogram ?? []).reduce((n, b) => n + b.count, 0), ...d.leadTime },
});
const DL_RULE_WORDS = (d) => (d.rule === "main" ? "each commit landed on main" : d.rule.startsWith("tag:") ? `each release tag matching ${d.rule.slice(4)}` : d.source === "gh" ? "GitHub's deploys" : d.rule);
/** The footnote under the tiles: the figures are the range's, not one commit's, and where deploys come from. */
export const deliveryFoot = (raw) => {
  if (!raw) return "";
  const d = dlFill(raw);
  return `<p class="meta dl-foot" id="dl-foot">These figures are for the whole range (${esc(dlRange(d.range))}), not one commit. A deploy is ${esc(DL_RULE_WORDS(d))} (rule <code>${esc(d.rule)}</code>${d.ruleDetected ? ", picked from this project's tags and branches; set <code>\"deploy\"</code> in <code>.claude/wit.json</code> to choose" : ""}).</p>`;
};

const dlSec = (id, title, body, note = "") => `<section class="dl-sec" id="${id}" aria-labelledby="${id}-h"><h2 id="${id}-h">${esc(title)}</h2>${note ? `<p class="meta">${note}</p>` : ""}${body}</section>`;
/** A wide table, in a region a keyboard can reach and scroll sideways on a phone. */
const dlTable = (cls, label, table) => `<div class="ltbl${cls}" role="region" aria-label="${esc(`${label}, scrolls sideways`)}" tabindex="0">${table}</div>`;
const dlNone = (text) => `<p class="meta">${text}</p>`;
/** A chart that keeps its width on a phone, in a sideways scroller (FLOW-14), so its text stays legible. */
const dlScroller = (label, svg) => `<div class="dl-scroll" role="region" aria-label="${esc(`${label}, scrolls sideways`)}" tabindex="0"><div class="dl-chart">${svg}</div></div>`;
const DL_HATCH = '<defs><pattern id="dl-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="var(--s8)" opacity=".35"/><line x1="0" y1="0" x2="0" y2="6" stroke="var(--s8)" stroke-width="3"/></pattern></defs>';

/** Deploys per week, those that needed a fix hatched (not colour alone), and time to restore with its values. */
function dlDeploys(d) {
  const weeks = d.weeks.map((w) => ({ label: fmtDate(w.week).slice(5), values: { ok: w.deploys - w.failed, failed: w.failed } }));
  const chart = d.deploys
    ? dlScroller("Deploys per week", stackedBars(weeks, ["ok", "failed"], { label: "Deploys per week, those that needed a fix hatched", defs: DL_HATCH, color: (k) => (k === "ok" ? "var(--s1)" : "url(#dl-hatch)"), keyLabel: (k) => (k === "ok" ? "Deploys" : "Needed a fix") }))
    : dlNone("No deploys in this range.");
  const key = `<p class="meta dl-key"><span class="dl-sw dl-sw-ok" aria-hidden="true"></span> Deploys <span class="dl-sw dl-sw-fix" aria-hidden="true"></span> Needed a fix (hatched): ${esc(dlPlural(d.failureRate.failed, "deploy"))} of ${esc(fmtNum(d.deploys))}</p>`;
  const r = d.restore;
  const restore = r.values?.length
    ? `<p>Time to restore: median <b>${esc(fmtMs(r.p50))}</b> <span class="meta">(${esc(r.values.map(fmtMs).join(", "))}), from the deploy that needed a fix to the successful deploy that ships it</span></p>`
    : dlNone(d.failureRate.failed ? "Time to restore: no deploy has shipped the fix yet." : "Time to restore: no deploy needed a fix in this range.");
  return dlSec("dl-deploys", "Deploys per week", `${chart}${d.deploys ? key : ""}${restore}`);
}

/** The bucket a lead time falls in, by the buckets' upper bounds (an older answer has none: -1). */
const dlBucketOf = (buckets, ms) => (ms == null || buckets.some((b) => b.upTo === undefined) ? -1 : buckets.findIndex((b) => b.upTo == null || ms < b.upTo));
/** The median and p90 of deploys as marks over their buckets; one mark naming both when they share one. */
function dlLeadMarks(d) {
  const at = [["median", dlBucketOf(d.leadHistogram, d.leadTime.p50)], ["p90", dlBucketOf(d.leadHistogram, d.leadTime.p90)]].filter(([, i]) => i >= 0);
  const by = new Map();
  for (const [label, i] of at) by.set(i, [...(by.get(i) ?? []), label]);
  return [...by].map(([index, labels]) => ({ index, label: labels.join(" · ") }));
}

/** Lead time in dora.ts's five buckets, counting each deploy's median commit lead time, with the median and p90 of deploys marked. */
function dlLead(d) {
  const n = d.leadTime.samples;
  const marks = dlLeadMarks(d);
  const where = marks.flatMap((m) => m.label.split(" · ").map((l) => `${l} in ${d.leadHistogram[m.index].label}`)).join(", ");
  const label = `Deploys by their median commit lead time${where ? `; ${where}` : ""}`;
  const body = n
    ? `${dlScroller("Lead time", histogram(d.leadHistogram, { label, marks }))}<p class="meta dl-cap">Each deploy's median commit lead time (${esc(dlPlural(n, "deploy"))}). Median of deploys <b>${esc(fmtMs(d.leadTime.p50))}</b> · p90 <b>${esc(fmtMs(d.leadTime.p90))}</b>.</p>`
    : dlNone("No deploy in this range has a lead time: its commits aren't in the history Wit read.");
  return dlSec("dl-lead", "Lead time", body);
}

/** CI (CI-9): runs passing and the median run, then the critical path's minutes a week by stage, queue its own bar, adding up. */
function dlCi(d, c, s) {
  const ci = d.ci;
  const pass = ci.runs
    ? `<p>Runs passing: <b>${esc(fmtPct(ci.passRate))}</b> of ${esc(dlPlural(ci.runs, "run"))}${ci.passRate < 1 ? ` ${dlWarn(`below 100%: ${ci.runs - Math.round(ci.passRate * ci.runs)} failed`)}` : ""} · median run <b>${esc(fmtMs(ci.p50))}</b></p>`
    : dlNone('No CI runs read. Add <code>"gh": true</code> to <code>.claude/wit.json</code> to read GitHub Actions with the <code>gh</code> CLI.');
  if (!c?.runs || !c.bottlenecks.length) return dlSec("dl-ci", "CI", pass);
  const over = dlRange(c.range);
  const total = Math.round(((c.meanPathMs / 60_000) * c.runsPerWeek) * 10) / 10;
  const head = `<p>Critical-path min/wk over ${esc(over)}, all branches: <b>${esc(fmtNum(total))} min</b> (${esc(fmtCount(Math.round(c.runsPerWeek * 10) / 10, "run"))} a week, ${esc(fmtNum(Math.round((c.meanPathMs / 60_000) * 10) / 10))} min average)</p>`;
  const bars = hbars(c.bottlenecks.map((b) => ({ label: b.stage, value: b.minutesPerWeek, sub: `${fmtNum(b.minutesPerWeek)} min/wk · ${b.trend}`, color: b.stage === "queue" ? "var(--s4)" : b.trend === "rising" ? "var(--s8)" : "var(--s1)" })));
  const top = c.bottlenecks.find((b) => b.stage !== "queue") ?? c.bottlenecks[0];
  const recent = c.week?.find((b) => b.stage === top.stage)?.minutesPerWeek ?? 0;
  const impr = toHash({ ...(s.scope ?? {}), view: "improvements", pic: "next", metric: null, details: false, alt: null, item: null });
  const sentence = `<p>${esc(`${top.stage} averages ${fmtNum(top.minutesPerWeek)} of ${fmtNum(total)} min a week over ${over}, and is ${top.trend}: ${fmtNum(recent)} min a week in the last 7 days, the window Improvements reads.`)} <a class="dl-impr" href="${esc(impr)}">Shortening it, in Improvements</a></p>`;
  return dlSec("dl-ci", "CI", `${pass}${head}<div class="dl-bars">${bars}</div>${sentence}`, "Each bar is a stage's minutes a week on the critical path; queue is the wait for a runner. The median critical path is the key number above, never these sums' basis.");
}

/** Lines covered as text, ≈ (an estimate), with the warn mark and its reason below 100%. */
const dlCovered = (v) => (v == null ? '<span class="meta">not measured</span>' : `≈${esc(fmtPct(v))}${v < 1 ? ` ${dlWarn("below 100%")}` : ""}`);
const dlWorst = (w) => (w ? `<code>${esc(w.path)}</code> CRAP ${esc(w.score)}${w.score >= DL_RISKY ? ` ${dlWarn(`risky ≥${DL_RISKY}`)}` : ""}` : '<span class="meta">not measured</span>');
const dlResult = (r) => {
  // The cause and restore time worded as every design's deploy list words them (paradigms/items.js); the fixing commit links to History from the deploy to it.
  if (r.failed) return `<span class="sub-warn"><span aria-hidden="true">✕</span> needed a fix</span>: ${esc(`${r.failed.cause}${r.failed.restoreMs != null ? ` · fixed in ${fmtMs(r.failed.restoreMs)}` : ""}`)}${r.failed.by ? `, fixed by <a href="${esc(dlHistory(r.sha, r.failed.by))}"><code>${esc(dlShort(r.failed.by))}</code></a>` : ""}`;
  return r.status === "pending" ? "pending" : "ok";
};

/** Recent deploys, newest first: a table, and on a phone the same as cards (FLOW-14). */
function dlRecent(d, s) {
  if (!d.recent.length) return dlSec("dl-recent", "Recent deploys", dlNone("No deploys in this range."));
  const map = (r) => (r.worst && s.href ? `<a href="${esc(s.href(r.worst.path, { pic: "map" }))}">On the Map</a>` : "");
  const name = (r) => r.id.replace(/^(tag|git|gh):/, "");
  const rows = d.recent
    .map((r) => `<tr data-deploy="${esc(r.id)}"><td>${esc(fmtDate(r.at))}</td><td><span class="mono">${esc(name(r))}</span>${r.sha ? ` <code class="meta">${esc(r.sha)}</code>` : ""}</td><td>${esc(r.subject ?? "")}</td><td class="num">${esc(fmtNum(r.files ?? 0))}</td><td>${dlWorst(r.worst)}</td><td>${dlCovered(r.covered)}</td><td class="num">${esc(fmtMs(r.leadMs))}</td><td>${dlResult(r)}</td><td>${map(r)}</td></tr>`)
    .join("");
  const table = dlTable(" dl-table", "Recent deploys", `<table><caption class="sr">Recent deploys, newest first</caption><thead><tr><th scope="col">When</th><th scope="col">Deploy</th><th scope="col">What</th><th scope="col" class="num">Files</th><th scope="col">Worst file</th><th scope="col">Lines covered</th><th scope="col" class="num">Lead time</th><th scope="col">Result</th><th scope="col">Map</th></tr></thead><tbody>${rows}</tbody></table>`);
  const cards = `<ul class="plain dl-cards">${d.recent
    .map((r) => `<li data-deploy="${esc(r.id)}"><p class="dl-card-h"><b class="mono">${esc(name(r))}</b> <span class="meta">${esc(fmtDate(r.at))}</span> · ${dlResult(r)}</p><p>Worst file: ${dlWorst(r.worst)}</p><p>Lines covered: ${dlCovered(r.covered)} · lead time ${esc(fmtMs(r.leadMs))}</p>${map(r) ? `<p>${map(r)}</p>` : ""}</li>`)
    .join("")}</ul>`;
  return dlSec("dl-recent", "Recent deploys", `${table}${cards}`, "Lines covered is ≈, estimated from each touched file's line rate in today's report; the worst file is the touched file riskiest to change (CRAP).");
}

/** Review per landing (FLOW-14), in the registry's names, each n of m. */
function dlReview(d, defs = []) {
  const r = d.review;
  if (!r?.commits) return dlSec("dl-review", "Review", dlNone("No changes landed in this range."));
  const name = (id, fallback) => defs.find((x) => x.id === id)?.name ?? fallback;
  const row = (id, fallback, n, m, what) => `<li><b>${esc(name(id, fallback))}</b>: ${esc(`${fmtNum(n)} of ${dlPlural(m, what)}`)}</li>`;
  return dlSec(
    "dl-review",
    "Review",
    `<ul class="plain dl-review">${row("review.prShare", "Changes landed by merge or PR", r.viaPr, r.commits, "change")}${row("review.agentApproval", "Landings approved by a review agent", Math.min(r.approvals, r.batches), r.batches, "landing")}${row("review.landedReviewed", "Landings reviewed by either route", r.reviewedLandings, r.batches, "landing")}</ul>`,
    "A landing is the commits that reach main within ten minutes of each other.",
  );
}

/**
 * The Local pipeline (localPipeline, FLOW-6): background runs, the share failing and the time lost to
 * failed runs, then each step's runs · failed · stopped, usual time and time lost, and an All row.
 */
function dlPipeline(d) {
  const p = d.pipeline;
  const note = "Practices › Machine counts a different set: every command timed on this machine, not only the background runs Claude started.";
  if (!p?.runs) return dlSec("dl-pipeline", "Local pipeline", dlNone("No background commands in this range. Steps appear when Claude runs tests, checks or builds with <code>run_in_background</code>."), esc(note));
  const row = (label, x) => `<tr><th scope="row">${label}</th><td class="num">${esc(`${fmtNum(x.runs)} · ${fmtNum(x.failed)} · ${fmtNum(x.stopped)}`)}</td><td class="num">${esc(x.p50 != null ? fmtMs(x.p50) : "–")}</td><td class="num">${esc(x.lostMs ? fmtMs(x.lostMs) : "–")}</td></tr>`;
  const rows = p.steps.map((x) => row(`<code>${esc(x.step)}</code>${x.label ? ` <span class="meta">${esc(x.label)}</span>` : ""}`, x)).join("");
  return dlSec(
    "dl-pipeline",
    "Local pipeline",
    `<p>Background runs: <b>${esc(fmtNum(p.runs))}</b> · failing <b>${esc(fmtPct(p.failRate))}</b> <span class="meta">(runs stopped by hand count as neither)</span> · time lost to failed runs: <b>${esc(fmtMs(p.lostMs))}</b></p>${dlTable("", "Background runs by step", `<table><caption class="sr">Background runs by step</caption><thead><tr><th scope="col">Step</th><th scope="col" class="num">Runs · failed · stopped</th><th scope="col" class="num">Usual time</th><th scope="col" class="num">Time lost</th></tr></thead><tbody>${rows}${row("All", p)}</tbody></table>`)}`,
    esc(note),
  );
}

/** Waiting (FLOW-3, FLOW-9): in all, on hooks split by hook (each call's wait to its longest hook), and on you. */
function dlWaiting(q) {
  if (!q) return dlSec("dl-waiting", "Waiting", dlNone("Loading…"));
  const hooks = q.process?.hookWaitMs ?? 0;
  const you = q.waiting?.totalMs ?? 0;
  const by = Object.entries(q.process?.hookWait?.byHook ?? {}).sort((a, b) => b[1] - a[1]);
  const split = by.length ? `<ul class="plain dl-hooks">${by.map(([h, ms]) => `<li><code>${esc(h)}</code> ${esc(fmtMs(ms))}</li>`).join("")}</ul>` : "";
  return dlSec(
    "dl-waiting",
    "Waiting",
    `<ul class="plain dl-wait"><li>In all: <b>${esc(fmtMs(hooks + you))}</b></li><li>On hooks: <b>${esc(fmtMs(hooks))}</b>${split}</li><li>On you: <b>${esc(fmtMs(you))}</b> <span class="meta">${esc(dlPlural(q.waiting?.answered ?? 0, "answer"))}</span></li></ul>`,
    "Hooks on one call run side by side, so each call's wait is given to its longest hook and the hooks add up to the time on hooks.",
  );
}

/**
 * The page below the key numbers: the footnote, the View nav (with the View's question), then Deploys
 * per week, Lead time, CI, Recent deploys, Review, the Local pipeline and Waiting. `nav` is the View nav's
 * HTML; s carries the defs, the page's scope and its href(focus, to) for Map links.
 */
export function renderDelivery(data, nav, s = {}) {
  const raw = data.wit_dora;
  const top = `${deliveryFoot(raw)}${nav}<p class="meta dl-note">${esc(DL_NOTE)}</p>`;
  if (!raw) return `${top}<p class="meta">Loading…</p>`;
  const d = dlFill(raw);
  return `${top}<div class="dl-page">${dlDeploys(d)}${dlLead(d)}${dlCi(d, data.wit_ci, s)}${dlRecent(d, s)}${dlReview(d, s.defs)}${dlPipeline(d)}${dlWaiting(data.wit_quality)}</div>`;
}
