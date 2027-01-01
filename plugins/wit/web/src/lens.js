// Wit 2.0's vendor-neutral surfaces: the product lens, Discover's decision card, Scan's disclosure,
// trials, benchmarks, the Compare drawer, Wit's own budget, products and their ranking, "What
// changed" and the project switcher. Pure functions (tool data in, HTML out), unit-tested like the
// rest; the page wires their data-act buttons.
import { countOf, esc, fmtAgo, fmtCount, fmtDate, fmtMoney, fmtNum, fmtPct, fmtSpan, pill, scopeLabel } from "./format.js";

// ---------- products: identity and the lens ----------
/** Every product in a fixed order: its identity colour is its slot, never its rank (validated CVD-safe). */
export const PRODUCT_ORDER = ["claude-code", "codex", "gemini-cli", "aider", "copilot", "cursor", "windsurf"];
export const PRODUCT_NAMES = { "claude-code": "Claude Code", codex: "Codex CLI", "gemini-cli": "Gemini CLI", aider: "Aider", copilot: "GitHub Copilot", cursor: "Cursor", windsurf: "Windsurf" };
export const productLabel = (f) => PRODUCT_NAMES[f] ?? f;
export function productColor(f) {
  const i = PRODUCT_ORDER.indexOf(f);
  return i < 0 ? "var(--muted)" : `var(--s${i + 1})`;
}
/** A product's identity swatch; its name always sits beside it, so colour is never the only cue. */
export const swatch = (f) => `<i class="sw" style="background:${productColor(f)}" aria-hidden="true"></i>`;

/** The products worth a chip: every one with sessions in the range, in the fixed order, then any other. One only set up here gets none (Setup lists it). */
export function lensProducts(d) {
  const seen = new Set((d?.products ?? []).filter((p) => p.sessions > 0).map((p) => p.family));
  return [...PRODUCT_ORDER.filter((f) => seen.has(f)), ...[...seen].filter((f) => !PRODUCT_ORDER.includes(f)).sort()];
}

/** The scope bar's product chips (All · Claude Code · Codex …); none while there is only one product. */
export function lensChips(list, current) {
  const all = current && !list.includes(current) ? [...list, current] : list;
  if (all.length < 2) return "";
  const chip = (f, label) => `<button type="button" class="lchip" data-act="lens" data-product="${esc(f)}" aria-pressed="${(current ?? "") === f}">${f ? swatch(f) : ""}${esc(label)}</button>`;
  return `<div class="lens" role="group" aria-label="AI product">${chip("", "All")}${all.map((f) => chip(f, productLabel(f))).join("")}</div>`;
}

/** The views whose numbers follow the product lens; the rest say so when a product is chosen. */
export const LENS_VIEWS = ["cost", "practices"];
export function lensNote(view, product) {
  if (!product || LENS_VIEWS.includes(view)) return "";
  return `<p class="note lens-note">Showing every product here: this view reads git, CI, tests and settings, which aren't split by product. Cost and Practices follow the ${esc(productLabel(product))} lens.</p>`;
}

/** A cost told honestly: ≈ when part was priced by family, "unpriced" when nothing had a price, never $0 for unknown. */
export function honestCost(p) {
  if (p.cost == null) return p.tokens == null ? "tokens not recorded" : "unpriced";
  return `${p.approx ? "≈" : ""}${fmtMoney(p.cost)}${p.unpriced ? ` + ${fmtCount(p.unpriced, "token")} unpriced` : ""}`;
}

const box = (title, how) => `<div class="empty" role="status"><b>${esc(title)}</b><p>${how}</p></div>`;
const wait = `<p class="meta">Waiting for the first numbers…</p>`;
const sec = (id, title, body, note = "") => `<section aria-labelledby="${id}"><h2 id="${id}">${esc(title)}</h2>${note ? `<p class="note">${note}</p>` : ""}${body}</section>`;
/** A table in a sideways-scrolling box: the box is a named region in the tab order, so the keyboard can scroll it. */
const table = (caption, head, rows) => `<div class="ltbl" tabindex="0" role="region" aria-label="${esc(caption)}"><table><caption class="sr">${esc(caption)}</caption><thead><tr>${head.map((h) => `<th scope="col"${h.startsWith("#") ? ' class="num"' : ""}>${esc(h.replace(/^#/, ""))}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;

/** Each product's activity, and the products set up here (Setup and Cost details). */
export function renderProducts(d) {
  if (!d) return wait;
  const rows = d.products.map((p) => `<tr><th scope="row">${swatch(p.family)}${esc(p.label)}</th><td class="num">${fmtNum(p.sessions)}</td><td class="num">${fmtNum(p.prompts)}</td><td class="num">${p.tokens == null ? "not recorded" : fmtNum(p.tokens)}</td><td class="num">${esc(honestCost(p))}</td></tr>`).join("");
  const active = new Set(d.products.filter((p) => p.sessions > 0).map((p) => p.family));
  const found = d.found.map((f) => `<li>${swatch(f.family)}<b>${esc(f.label)}</b> <span class="meta">${esc(scopeLabel(f.scope))}${active.has(f.family) ? "" : " · set up, no sessions yet"}${f.standingTokens ? ` · about ${fmtCount(f.standingTokens, "token")} of rules in every session` : ""}</span></li>`).join("");
  return sec("prod-h", "AI products", `${rows ? table("Each AI product's activity", ["Product", "#Sessions", "#Prompts", "#Tokens", "#Cost"], rows) : box("No AI product worked here in this range", "Sessions from Claude Code, Codex, Gemini CLI, Aider, Copilot and Cursor show up as soon as they run in this project.")}${found ? `<h3 class="sub">Set up here</h3><ul class="plain">${found}</ul>` : ""}`, `Last ${esc(countOf(d.days, "day"))}. ≈ marks a cost partly priced by model family; unpriced tokens are never counted as $0.`);
}

const USED_KIND = { tool: "Built-in tool", mcp: "MCP server", skill: "Skill", agent: "Agent", hook: "Hook" };
/** One ranking of everything used, across products and kinds (Setup). */
export function renderRanking(d, now = Date.now()) {
  if (!d) return "";
  const rows = (d.ranking ?? []).map((u, i) => `<tr><td class="num">${i + 1}</td><th scope="row">${esc(u.name)}</th><td>${esc(USED_KIND[u.kind] ?? u.kind)}</td><td>${u.products.map((f) => `<span class="pchip">${swatch(f)}${esc(productLabel(f))}</span>`).join(" ")}</td><td class="num">${fmtNum(u.uses)}</td><td>${esc(fmtAgo(u.lastAt, now))}</td></tr>`).join("");
  return sec("rank-h", "Most used", rows ? table("Everything used, most first", ["#Rank", "Name", "Kind", "Used from", "#Uses", "Last used"], rows) : box("Nothing used in this range", "Tools, MCP servers, skills, agents and hooks are ranked here once any product uses them."), "Built-in tools, MCP servers (their tools together), skills, agents and hooks, across every product.");
}

const CHANGE_WORD = { added: "Added", updated: "Updated", removed: "Removed", "first-use": "First used", tuned: "Tuned", "practice-on": "Practice on" };
/** "What changed": the toolset's timeline, each with a before/after comparison one click away. */
export function renderChanges(d, limit = 30) {
  if (!d) return "";
  const items = d.events.slice(0, limit).map((e) => `<li><span class="tag">${esc(CHANGE_WORD[e.kind] ?? e.kind)}</span> <b>${esc(e.label)}</b>${e.detail ? ` <span class="meta">${esc(e.detail)}</span>` : ""} <span class="meta">${esc(fmtDate(e.at))}</span> <button type="button" class="link" data-act="compare-at" data-at="${esc(e.at)}" data-label="${esc(`${CHANGE_WORD[e.kind] ?? e.kind} ${e.label}`)}">Before/after</button></li>`).join("");
  return sec("chg-h", "What changed", items ? `<ol class="plain changes">${items}</ol>${d.total > limit ? `<p class="meta">${countOf(d.total - limit, "older change")} not shown.</p>` : ""}` : box("No changes recorded yet", "Wit notes the toolset each time it reads the project; additions, updates and removals appear from the second look on."), "Installs, updates, removals, first uses, the tuner's changes and practices switched on, newest first.");
}

// ---------- Targets (Overview) ----------
/** "3 of 5", or a dash when no target has data yet. */
export const targetsShow = (t) => (t?.measured ? `${t.met} of ${t.measured}` : "–");
/** The headline's opening: how many targets are met. */
export const targetsLead = (t) => (t?.measured ? `${t.met} of ${t.measured} targets met` : null);
/** The targets' "Why?": which are missed, and how to change them. */
export function targetsDriver(t) {
  if (!t) return "";
  const missed = t.missed.length ? `<p>Missed: ${t.missed.map((m) => `<b>${esc(m)}</b>`).join(", ")}.</p>` : `<p class="meta">No target is missed.</p>`;
  return `${missed}<p class="meta">${esc(t.sentence)} Targets live in <code>.claude/wit/goals.yml</code>; <code>wit targets init</code> writes the defaults to edit.</p>`;
}

// ---------- Wit's own budget (Cost) ----------
const PERIOD_WORD = { day: "day", week: "week", month: "month", year: "year" };
/** Wit's own spend by part, the budget's state, and (on Wit's own page) setting or clearing it. */
export function budgetCard(b, ui = {}) {
  if (!b) return "";
  const st = b.budget;
  const parts = b.parts.filter((p) => p.count).map((p) => `<li>${esc(p.label)} <span class="meta">${fmtNum(p.count)} ${esc(p.unit)}${p.count === 1 ? "" : "s"}${p.cost || !p.unpriced ? ` · ${esc(fmtMoney(p.cost))}` : ""}${p.unpriced ? ` · ${p.unpriced} unpriced` : ""}</span></li>`).join("");
  const state = st
    ? `<p>${pill(st.over ? "bad" : st.warn ? "warn" : "good", st.over ? "Over budget: benchmark runs are blocked" : st.warn ? "Past 80% of the budget" : "Within budget")} ${esc(fmtMoney(st.spent))} of ${esc(fmtMoney(st.amount))} a ${esc(st.period)} · ${esc(fmtMoney(Math.max(0, st.left)))} left</p><div class="meter" role="meter" aria-label="Budget used" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(Math.min(1, st.share) * 100)}" aria-valuetext="${esc(fmtPct(st.share))} used"><i class="s-${st.over ? "bad" : st.warn ? "warn" : "good"}" style="width:${Math.round(Math.min(1, st.share) * 100)}%"></i></div>`
    : `<p class="meta">No budget set: Wit spends only when you ask (a judge, a benchmark, a scan).</p>`;
  const form = ui.canChange
    ? `<div class="bud-form"><label>Budget, dollars <input type="number" id="bud-amt" min="0" step="1" inputmode="decimal" value="${esc(st?.amount ?? "")}"></label><label>Per <select id="bud-per">${Object.keys(PERIOD_WORD).map((p) => `<option value="${p}"${(st?.period ?? "month") === p ? " selected" : ""}>${p}</option>`).join("")}</select></label><button type="button" class="btn" data-act="budget-set">Set budget</button>${st ? `<button type="button" class="btn ghost" data-act="budget-clear">Clear</button>` : ""}</div>`
    : `<p class="meta">Set one with <code>wit budget 10 month</code>.</p>`;
  return `<section class="budget" aria-labelledby="bud-h"><h2 id="bud-h">Wit's own spend</h2><p class="meta">Last ${esc(countOf(b.days, "day"))}: ${esc(fmtMoney(b.cost))}</p>${parts ? `<ul class="plain">${parts}</ul>` : ""}${state}${form}</section>`;
}

// ---------- Discover ----------
const REC_KIND = { remove: "Remove", keep: "Keep", reconsider: "Reconsider", switch: "Switch to", try: "Try" };
const CHECK_ICON = { pass: ["✓", "passed"], fail: ["✕", "failed"], unknown: ["?", "unknown"] };
/** The evidence grade as a badge: the letter and its words; C and D are muted (weak evidence). */
export const gradeBadge = (e) => `<span class="grade g-${esc(e.grade)}${e.grade === "C" || e.grade === "D" ? " low" : ""}" title="${esc(e.basis)}"><b>${esc(e.grade)}</b> ${esc(e.label)}</span>`;
/** What acting is worth a month: always ≈, since every value is a counterfactual (what acting would change), even measured here; "not known yet" rather than $0. */
export function valueText(r) {
  const v = r.value;
  if (v.monthly == null) return "Not known yet";
  const span = v.low != null && v.high != null ? fmtSpan(v.low, v.high, fmtMoney) : "";
  const range = span && span !== fmtMoney(v.monthly) ? ` (${span})` : "";
  return `≈${fmtMoney(v.monthly)} a month${range}`;
}

/** One recommendation as a decision card: what, why, evidence, worth, switching cost, trust, and the two choices. */
export function decisionCard(r, ui = {}, primary = false) {
  const id = `dc-${esc(r.id.replace(/[^\w-]/g, "-"))}`;
  const trial = r.trial
    ? pill("warn", "Trial running")
    : r.listing && (r.kind === "try" || r.kind === "switch")
      ? ui.canChange
        ? `<button type="button" class="btn${primary ? " solid" : ""}" data-act="trial-start" data-listing="${esc(r.listing.id)}">Start a 14-day trial</button>`
        : `<span class="meta">Start a trial with <code>wit trial start ${esc(r.listing.id)}</code></span>`
      : "";
  const steps = (list) => `<ol>${list.map((s) => `<li><code>${esc(s)}</code></li>`).join("")}</ol>`;
  const trust = r.trust
    ? `<details class="trust"><summary>Trust ${esc(r.trust.score)}/100 · ${esc(r.trust.known)} of ${r.trust.checks.length} checks known</summary><ul class="plain">${r.trust.checks.map((c) => `<li class="ck ck-${esc(c.status)}"><span aria-hidden="true">${CHECK_ICON[c.status][0]}</span> ${esc(c.label)} <span class="meta">${CHECK_ICON[c.status][1]}</span></li>`).join("")}</ul></details>`
    : "";
  return `<article class="dcard${primary ? " primary" : ""}" aria-labelledby="${id}">
    <div class="dc-top"><span class="rkind">${esc(REC_KIND[r.kind] ?? r.kind)}</span>${gradeBadge(r.evidence)}</div>
    <h3 id="${id}">${esc(r.title)}</h3><p>${esc(r.why)}</p>
    <dl class="dc-facts"><div><dt>Worth</dt><dd>${esc(valueText(r))}</dd></div><div><dt>Switching cost</dt><dd>${esc(r.switching.label)}</dd></div>${r.trust ? `<div><dt>Trust</dt><dd>${esc(r.trust.score)}/100</dd></div>` : ""}</dl>
    <details><summary>How to do it, and how to undo it</summary>${steps(r.switching.steps)}<p class="meta">To undo:</p>${steps(r.switching.undo)}<p class="meta">${esc(r.value.basis)} ${esc(r.evidence.basis)}</p></details>${trust}
    <div class="dc-acts">${trial}<button type="button" class="btn ghost" data-act="rec-dismiss" data-id="${esc(r.id)}">Dismiss</button></div></article>`;
}

/** Discover's summary extras: one primary recommendation, the rest under "More", and Scan. */
export function discoverExtra(d, ui = {}) {
  if (!d) return "";
  const dismissed = ui.dismissed ?? [];
  const [top, ...rest] = d.recommendations.filter((r) => !dismissed.includes(r.id));
  const primary = top
    ? decisionCard(top, ui, true)
    : box("Nothing to recommend right now", "Recommendations come from this project's own sessions and what it uses. Scan the registries for listings that meet its needs, or come back after more sessions.");
  const more = rest.length ? `<details class="more-recs"${ui.moreOpen ? " open" : ""}><summary>More recommendations (${rest.length})</summary><div class="recs">${rest.map((r) => decisionCard(r, ui)).join("")}</div></details>` : "";
  const hidden = dismissed.filter((id) => d.recommendations.some((r) => r.id === id)).length;
  const undo = hidden ? `<button type="button" class="link" data-act="rec-undismiss">Show ${hidden} dismissed</button>` : "";
  return `${primary}${more}${undo}${scanPanel(d.catalog, ui)}`;
}

/** The hosts a scan may contact: shown before it runs, the only network Wit uses. */
export const SCAN_HOSTS = ["registry.modelcontextprotocol.io", "registry.npmjs.org", "api.npmjs.org", "api.github.com"];
/** Where the catalog stands, and the Scan button (Wit's own page only). */
export function scanPanel(cat, ui = {}) {
  const when = cat.fetchedAt
    ? `Catalog: ${fmtCount(cat.listings, "listing")}, scanned ${fmtAgo(cat.fetchedAt, ui.now)}${cat.stale ? " (older than 7 days)" : ""}.`
    : `Catalog: ${fmtCount(cat.listings, "listing")} from this machine only. Nothing has been asked of the registries yet.`;
  const btn = ui.canChange
    ? `<button type="button" class="btn" data-act="scan-open" aria-haspopup="dialog"${ui.scanning ? " disabled" : ""}>${ui.scanning ? "Scanning…" : "Scan the registries…"}</button>`
    : `<span class="meta">Run <code>wit scan</code> to ask the registries.</span>`;
  return `<div class="scan"><p class="meta">${esc(when)}</p>${btn}</div>`;
}
/** Scan's disclosure, read before anything is sent: which hosts, what is asked, what never leaves. */
export function scanDisclosure(topics = []) {
  return `<h2 id="scan-h">Scan the public registries?</h2><p id="scan-d">Wit asks these four hosts, over HTTPS GET only, with no credentials:</p><ul class="plain">${SCAN_HOSTS.map((h) => `<li><code>${esc(h)}</code></li>`).join("")}</ul>
    <p>It sends only Wit's own topic words${topics.length ? `: ${topics.map((t) => `<code>${esc(t)}</code>`).join(", ")}` : ""}. Never your project's name, paths, code or prompts. At most 30 GitHub requests; answers are kept 7 days.</p>`;
}

export const TRIAL_STATUS = { waiting: ["unknown", "Waiting for it to show up"], running: ["warn", "Running"], ready: ["good", "Ready to decide"], ended: ["unknown", "Ended"] };
const ADVICE = { keep: "good", revert: "bad", inconclusive: "unknown" };
export const PERIOD_CONFOUNDER = "Before and since are different periods: anything else that changed then may explain some of the difference.";
/** Trials with where each stands, its verdict and confounders, and (on Wit's own page) keep or revert. */
export function renderTrials(list, ui = {}) {
  if (!list.length) return sec("tri-h", "Trials", box("No trials yet", "Start one from a recommendation. You install the tool; Wit compares your sessions before and since, and after 14 days (or 5 sessions a side) says keep, revert or inconclusive."));
  const items = list.map((t) => {
    const v = t.verdict ? `<p>${pill(ADVICE[t.verdict.advice], `${t.verdict.advice[0].toUpperCase()}${t.verdict.advice.slice(1)}`)} ${esc(t.verdict.headline)}</p><p class="meta">Confounders: ${esc(PERIOD_CONFOUNDER)}</p>` : "";
    const end = t.status !== "ended" && ui.canChange ? `<div class="dc-acts"><button type="button" class="btn" data-act="trial-end" data-id="${esc(t.id)}" data-decision="keep">Keep it</button><button type="button" class="btn ghost" data-act="trial-end" data-id="${esc(t.id)}" data-decision="revert">Revert</button></div>` : "";
    const ended = t.decision ? ` · you chose to ${esc(t.decision)}` : "";
    return `<li class="trial"><div><b>${esc(t.name)}</b> ${pill(...TRIAL_STATUS[t.status])}</div><p class="meta">Started ${esc(fmtDate(t.startedAt))}${t.arrived ? ` · arrived ${esc(fmtDate(t.arrived.at))}` : ""} · ${countOf(t.sessions.before, "session")} before, ${t.sessions.since} since${ended}</p>${v}${end}</li>`;
  }).join("");
  return sec("tri-h", "Trials", `<ul class="plain trials">${items}</ul>`);
}

/** What Discover saw this project needs. */
export function renderNeeds(needs) {
  return sec("need-h", "What this project could use", needs.length ? `<ul class="plain">${needs.map((n) => `<li><b>${esc(n.label)}</b> <span class="meta">${esc(n.evidence)} · ${n.candidates} listing${n.candidates === 1 ? "" : "s"} fit</span></li>`).join("")}</ul>` : box("No gaps found", "Needs come from this project's files and sessions: languages read without a language server, TDD below target, low cache use, services it depends on."));
}

const verdictPill = (c) => (c ? pill(CMP_STATUS[c.verdict], c.label) : `<span class="meta">baseline</span>`);
const CMP_STATUS = { helping: "good", none: "unknown", hurting: "bad", early: "unknown" };
/** Benchmarks: the plan, its likely cost against the budget, the run button behind a confirm, and results. */
export function renderBench(b, ui = {}) {
  if (b === undefined) return sec("bench-h", "Benchmarks", `<p class="meta">Benchmarks run from Wit's own page (<code>wit serve</code>) or <code>wit bench run</code>.</p>`);
  if (!b.suite) return sec("bench-h", "Benchmarks", box("No benchmark suite", "<code>wit bench init</code> writes an example to <code>.claude/wit/bench.json</code>: tasks (a prompt and a check command) and arms (a product, model or files) to run each with."));
  const p = b.plan;
  const est = p.estimate == null ? "Cost not known yet: no earlier runs to go by." : `About ${fmtMoney(p.estimate)}${p.unknown ? `, plus ${countOf(p.unknown, "run")} with no estimate` : ""}.`;
  const budget = b.budget ? `${fmtMoney(Math.max(0, b.budget.left))} left of Wit's ${fmtMoney(b.budget.amount)} a ${b.budget.period}.` : "No budget set for Wit's own spend.";
  const btn = p.blocked
    ? `<p>${pill("bad", "Blocked")} ${esc(p.blocked)}</p>`
    : p.runs.length && ui.canChange
      ? `<button type="button" class="btn" data-act="bench-open" aria-haspopup="dialog"${ui.running ? " disabled" : ""}>${ui.running ? "Running…" : "Run the benchmark…"}</button>`
      : `<p class="meta">Run it with <code>wit bench run --yes</code>.</p>`;
  const rounds = b.rounds.map((r) => `<li id="bench-round-${esc(r.id)}" tabindex="-1"><b>Round ${esc(r.id)}</b> <span class="meta">${esc(fmtDate(r.startedAt))} · ${esc(r.status)} · ${countOf(r.runs, "run")}${r.note ? ` · ${esc(r.note)}` : ""}</span>${table(`Round ${r.id} by arm`, ["Arm", "#Passed", "Pass rate", "Cost", "Time"], r.results.map((a) => `<tr><th scope="row">${esc(a.arm)}</th><td class="num">${a.passed} of ${a.runs}</td><td>${verdictPill(a.passRate)}</td><td>${verdictPill(a.cost)}</td><td>${verdictPill(a.minutes)}</td></tr>`).join(""))}</li>`).join("");
  // Not a key number (a View has four): the section leads with the last round, and Bench → goes to its results below.
  const last = b.rounds.at(-1);
  const lead = last ? `<p class="bench-last">Last round: ${esc(fmtDate(last.startedAt))}, ${esc(last.results.map((a) => a.arm).join(" against "))} (<a href="#improvements?pic=catalogue" data-act="bench-round" data-round="${esc(last.id)}">Bench →</a>)</p>` : "";
  return sec("bench-h", "Benchmarks", `${lead}<p class="note">Each run is a fresh git clone in Wit's data folder, never your project. Every arm is compared with the first, run by run.</p><p>${countOf(p.runs.length, "run")} to go (${countOf(b.suite.tasks.length, "task")} × ${countOf(b.suite.arms.length, "arm")} × ${b.suite.runs} each). ${esc(est)} ${esc(budget)}</p>${btn}${rounds ? `<ol class="plain rounds">${rounds}</ol>` : ""}`);
}
/** The benchmark confirm: what --yes would start and spend. */
export function benchConfirm(b) {
  const p = b.plan;
  return `<h2 id="bench-dlg-h">Run ${countOf(p.runs.length, "benchmark run")}?</h2><p id="bench-dlg-d">Each starts a real agent session in a clone under Wit's data folder and spends tokens: ${p.estimate == null ? "the cost isn't known yet" : `about ${esc(fmtMoney(p.estimate))}`}. It stops before a run the budget can't cover. This is the same as <code>wit bench run --yes</code>.</p>`;
}

// ---------- Compare ----------
/** A compare spec from the URL: `products:a,b`, `tool:<id>` (with and without it), `at:<ms>[:product]`, or the bare mode. */
export function parseCompare(spec) {
  const text = String(spec ?? "");
  if (text.startsWith("tool:")) return { mode: "tool", tool: text.slice(5) || null };
  const [mode, a = "", b = ""] = text.split(":");
  if (mode === "at") return { mode: "at", at: /^\d+$/.test(a) ? Number(a) : null, product: b || null };
  const [x = "", y = ""] = a.split(",");
  return { mode: "products", a: x || null, b: y || null };
}
/** The spec back as text for the URL. */
export const compareSpec = (c) => (c.mode === "at" ? `at:${c.at ?? ""}${c.product ? `:${c.product}` : ""}` : c.mode === "tool" ? `tool:${c.tool ?? ""}` : `products:${c.a ?? ""},${c.b ?? ""}`);
/** The tool input for a spec. */
// ---------- the offline snapshot ----------
/** Tools whose answers follow the range; a snapshot keeps 7, 30 and 90 days of each (SNAP-4). */
const RANGED_TOOLS = ["wit_briefing", "wit_overview", "wit_tokens", "wit_tasks", "wit_prompts", "wit_discover", "wit_products", "wit_budget", "wit_compare"];
const DAYS_RANGE = { 7: "7d", 30: "30d", 90: "90d" };
/** History's tools a snapshot keys by their resolved inputs (SNAP-5); the authors tool has one answer. */
const EVOLUTION_KEYED = ["wit_evolution", "wit_evolution_page", "wit_evolution_frames"];
const DETAIL_DEFAULT = { wit_evolution: "compact", wit_evolution_page: "page" };
/** A History answer's key: the tool, its range's SHAs, then (but for the frames) its detail, `at` and `focus`. */
function evolutionKey(tool, input) {
  const range = `${tool}?from=${input.from ?? ""}&to=${input.to ?? ""}`;
  if (tool === "wit_evolution_frames") return range;
  const enc = (v) => encodeURIComponent(String(v));
  return `${range}&detail=${input.detail || DETAIL_DEFAULT[tool]}${input.at ? `&at=${enc(input.at)}` : ""}${input.focus ? `&focus=${enc(input.focus)}` : ""}`;
}
/** The key a snapshot keeps an answer under: the same as `wit export`'s own (src/surfaces/export.ts). */
export function snapshotKey(tool, input = {}) {
  if (tool === "wit_evolution_authors") return tool;
  if (EVOLUTION_KEYED.includes(tool)) return evolutionKey(tool, input);
  if (tool === "wit_items") return `wit_items?kind=${input.kind ?? "hook"}`;
  if (!RANGED_TOOLS.includes(tool)) return tool;
  const q = tool !== "wit_compare" ? "" : input.at ? `?at=${input.at}` : input.mode === "tool" || input.tool ? `?tool=${input.tool ?? ""}` : input.a || input.b ? `?a=${input.a ?? ""}&b=${input.b ?? ""}` : "";
  const range = input.range ?? (input.days === undefined ? "7d" : (DAYS_RANGE[Number(input.days)] ?? `${input.days}d`));
  return `${tool}${q}${range === "7d" ? "" : `@${range}`}`;
}
/**
 * A History ask's refs through the snapshot's refs map: a tag to its SHA, HEAD or an absent end to the
 * default range's, and `at` likewise from a tag (SNAP-5).
 */
function resolvedRefs(snap, input) {
  const tags = snap.refs?.tags ?? {};
  const d = snap.refs?.default ?? {};
  const end = (v, fallback) => (!v || v === "HEAD" ? fallback : (tags[v] ?? v));
  return { ...input, from: end(input.from, d.from), to: end(input.to, d.to), ...(input.at ? { at: tags[input.at] ?? input.at } : {}) };
}
/** A snapshot's History answer: History still being read, or never read; the key resolved; else what the snapshot holds. */
function evolutionAnswer(snap, tool, input) {
  if (snap.history?.reading != null) throw new Error(`History was still being read: ${snap.history.reading}%`);
  // Kept under the tool's own name only when History couldn't be read: its state answers every ask.
  if (snap.answers.wit_evolution_page) return snap.answers.wit_evolution_page;
  const q = resolvedRefs(snap, input);
  const v = snap.answers[snapshotKey(tool, q)];
  if (v?.error) throw new Error(v.error);
  if (v) return v;
  const d = snap.refs?.default;
  if (!d || q.from !== d.from || q.to !== d.to) throw new Error(`This snapshot holds ${d?.label ?? "no History"}`);
  throw new Error(`Not in this snapshot: ${q.focus ?? (q.at ? "this step" : "this view")}; open it in Wit`);
}
/** The authors a snapshot holds (only with --with-authors), by each SHA asked (its first 12 characters). */
function authorsAnswer(snap, input) {
  const v = snap.answers.wit_evolution_authors;
  if (!v) throw new Error("Not in this snapshot: authors (export with --with-authors to include them)");
  return { authors: Object.fromEntries(String(input.shas).split(",").map((s) => [s, v.authors[s.slice(0, 12)] ?? null])) };
}
/** A snapshot's answer to what the page asks; an error saying what it holds when it has none. */
export function snapshotAnswer(snap, tool, input) {
  if (tool === "wit_evolution_authors") return authorsAnswer(snap, input);
  if (EVOLUTION_KEYED.includes(tool)) return evolutionAnswer(snap, tool, input);
  const key = snapshotKey(tool, input);
  const v = snap.answers[key];
  if (v?.error) throw new Error(v.error);
  if (v) return v;
  throw new Error(key.includes("@") ? "This snapshot has the last 7, 30 and 90 days." : "Not in this snapshot.");
}

export const compareInput = (c, days) => (c.mode === "at" ? (c.at ? { at: String(c.at), days, ...(c.product ? { product: c.product } : {}) } : null) : c.mode === "tool" ? { days, mode: "tool", ...(c.tool ? { tool: c.tool } : {}) } : { days, ...(c.a ? { a: c.a } : {}), ...(c.b ? { b: c.b } : {}) });

const UNIT_FMT = { usd: fmtMoney, tokens: fmtNum, pct: (v) => fmtPct(v, 1), count: (v) => (v == null ? "–" : String(Math.round(v * 10) / 10)) };
const signed = (fmt, v) => (v > 0 ? `+${fmt(v)}` : v < 0 ? `−${fmt(-v)}` : fmt(0));
/** One sentence for a comparison, honest about "too early" and mixed results. */
export function compareSentence(c) {
  if (!c.metrics) return c.note ?? "Nothing to compare yet.";
  if (c.verdict === "early") return `Too early to say: ${countOf(c.unitsA, "session")} in ${c.labelA} and ${c.unitsB} in ${c.labelB}; each needs at least 5 for an interval.`;
  if (c.mixed) return `Mixed: ${c.labelB} does better on ${c.gains.join(", ").toLowerCase()} but worse on ${c.losses.join(", ").toLowerCase()} than ${c.labelA}.`;
  if (c.verdict === "none") return `No clear difference between ${c.labelA} and ${c.labelB} yet.`;
  return `${c.labelB} does ${c.verdict === "helping" ? "better" : "worse"} than ${c.labelA} on ${(c.verdict === "helping" ? c.gains : c.losses).join(", ").toLowerCase()}.`;
}

/** The Compare drawer: the question (product vs product, or before/after a moment), the verdict, each metric with its interval, and the confounders. */
export function renderCompare(c, ui = {}) {
  const spec = ui.spec ?? { mode: "products", a: null, b: null };
  const opts = (sel) => (ui.products ?? []).map((f) => `<option value="${esc(f)}"${f === sel ? " selected" : ""}>${esc(productLabel(f))}</option>`).join("");
  const mode = `<div class="seg" role="group" aria-label="Compare"><button type="button" data-act="compare-mode" data-mode="products" aria-pressed="${spec.mode === "products"}">Product vs product</button><button type="button" data-act="compare-mode" data-mode="tool" aria-pressed="${spec.mode === "tool"}">With / without a tool</button><button type="button" data-act="compare-mode" data-mode="at" aria-pressed="${spec.mode === "at"}">Before / after</button></div>`;
  const tools = (ui.tools ?? []).map((t) => `<option value="${esc(t.id)}"${t.id === spec.tool ? " selected" : ""}>${esc(t.label)} (${esc(t.with)} with, ${esc(t.without)} without)</option>`).join("");
  const form = spec.mode === "at"
    ? `<label>Since <input type="date" id="cmp-at" value="${spec.at ? esc(fmtDate(spec.at)) : ""}"></label><label>Product <select id="cmp-p"><option value="">Every product</option>${opts(spec.product)}</select></label>`
    : spec.mode === "tool"
      ? `<label>Tool <select id="cmp-t"><option value="">Most evidence</option>${tools}</select></label>`
      : `<label>A <select id="cmp-a"><option value="">Busiest</option>${opts(spec.a)}</select></label><label>B <select id="cmp-b"><option value="">Next busiest</option>${opts(spec.b)}</select></label>`;
  const head = `<div class="cmp-q">${mode}<div class="cmp-form">${form}<button type="button" class="btn" data-act="compare-run">Compare</button></div>${ui.label ? `<p class="meta">${esc(ui.label)}</p>` : ""}</div>`;
  if (ui.error) return `${head}<p class="err" role="alert">${esc(ui.error)}</p>`;
  if (!c) return spec.mode === "at" && !spec.at ? `${head}<p class="meta" role="status">Pick the date of the change.</p>` : `${head}<p class="meta" role="status" aria-busy="true">Comparing…</p>`;
  const rows = (c.metrics ?? []).map((m) => {
    const f = UNIT_FMT[m.unit];
    const diff = m.delta == null ? "–" : `${signed(f, m.delta)}${m.lo == null ? " (too few sessions for an interval)" : ` (90%: ${signed(f, m.lo)} to ${signed(f, m.hi)})`}`;
    return `<tr><th scope="row">${esc(m.name)}</th><td class="num">${esc(f(m.a))}</td><td class="num">${esc(f(m.b))}</td><td class="num">${esc(diff)}</td><td>${pill(CMP_STATUS[m.verdict], m.label)}</td></tr>`;
  }).join("");
  const verdict = c.metrics ? `<p class="cmp-v">${pill(CMP_STATUS[c.verdict], c.label)}${c.mixed ? ` ${pill("warn", "Mixed")}` : ""}</p>` : "";
  const conf = (c.confounders ?? []).length ? `<h3 class="sub">What else might explain it</h3><ul class="plain">${c.confounders.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "";
  return `${head}<div aria-live="polite">${verdict}<p>${esc(compareSentence(c))}</p>${rows ? table("Each metric compared", ["Metric", `#${c.labelA}`, `#${c.labelB}`, "#Difference", "Verdict"], rows) : ""}${conf}</div><p class="meta">${c.unitsA == null ? "" : `Sessions per side: ${c.unitsA} and ${c.unitsB}${c.commitsA == null ? "" : `; commits: ${c.commitsA} and ${c.commitsB}`}. `}A difference counts only when its 90% interval clears zero and it is big enough to matter. The units are sessions and commits, but every metric is per prompt, per call or per commit, never per session.</p>`;
}

// ---------- the project switcher ----------
/** Where to go: projects next to this one, recent ones, a folder dialog and a pasted path. */
/** Above this many listed projects the switcher offers a filter. */
export const SWITCH_FILTER_AT = 12;
export function renderSwitcher(ch, ui = {}) {
  if (!ch) return `<p class="meta" role="status">Loading…</p>`;
  const count = (n) => (n == null ? "" : ` · ${fmtNum(n)} ${n === 1 ? "session" : "sessions"}`);
  const go = (p) => `<li><button type="button" class="link" data-act="proj-go" data-root="${esc(p.root)}" data-name="${esc(p.name)}">${esc(p.name)}</button> <span class="meta">${esc(p.shown)}${count(p.sessions)}</span></li>`;
  const list = (id, title, ps) => (ps.length ? `<h3 class="sub" id="${id}">${esc(title)}</h3><ul class="plain" aria-labelledby="${id}">${ps.map(go).join("")}</ul>` : "");
  const pick = ui.canChange ? `<button type="button" class="btn" data-act="proj-pick">Choose a folder…</button>` : "";
  // Past a dozen projects, a filter narrows the lists by name as you type.
  const filter = ch.siblings.length + ch.recent.length > SWITCH_FILTER_AT ? `<div class="sw-filter"><label for="proj-filter">Filter projects</label><input id="proj-filter" type="search" autocomplete="off" spellcheck="false"></div>` : "";
  return `<p class="meta">Now: <code>${esc(ch.current.shown)}</code></p>${filter}${list("sw-sib", "Next to this project", ch.siblings)}${list("sw-rec", "Recent", ch.recent)}
    <div class="sw-paste"><label for="proj-path">Or paste a path</label><div class="sw-row"><input type="text" id="proj-path" autocomplete="off" spellcheck="false" placeholder="~/code/app"><button type="button" class="btn" data-act="proj-paste">Open</button></div></div>${pick}${ui.error ? `<p class="err" role="alert">${esc(ui.error)}</p>` : ""}`;
}
