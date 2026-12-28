// Code: the Delivery View (was Flow) and the History View with its delivery markers (Classic dark and Hybrid).
import { C, S, FONT, MONO, SR, theme, icon, btn, seg, pill, tag, statusDot, card, h2, h3, p, eyebrow, link, code, scroller, keyNums, headline, vhead, viewRow, viewLinks, VIEW_Q, mergeNotice, classic, hybrid, board, phoneTabs, phoneChip, viewScroller, chartW } from "./lib.mjs";
import { BRIEF, rankOf, PIPELINE, WAITING, MARKED, RANGE_COMMITS, DEPLOYS, worstOf, HOT, STAGES_30D, CI_WEEK, TOOL_WAIT } from "./data.mjs";

const VIEWS = ["Map", "Dependencies", "Matrix", "Tests", "History", "Delivery"];
const ev = (id) => BRIEF.find((b) => b.id === id);
// The deploys: 18 in 30 days by week (4, 5, 3, 5, 1), 2 needed a fix; the newest five in detail.
const WEEKS = [["24 Nov", 4, 0], ["1 Dec", 5, 1], ["8 Dec", 3, 0], ["15 Dec", 5, 1], ["22 Dec", 1, 0]];
// The deploys (data.mjs): the worst touched file's CRAP score (30 or more is risky; one score per file); cov: changed lines covered by today's coverage report.
/** A warned figure: the warn mark, the figure, and a short reason (colour is never the only cue). */
const warned = (v, why) => `<span style="display: inline-flex; gap: 5px; align-items: center; color: ${C.part}; font-weight: 650">${statusDot("warn", 12)}${v}</span><div style="font: 12px ${C.font}; color: ${C.muted}; font-weight: 400">${why}</div>`;

function deploysChart() {
  const W = chartW(528, 454), H = 210, L = 34, B = 172, max = 6, step = (W - L - 10) / WEEKS.length, bw = Math.min(54, step - 36);
  const y = (v) => B - (v / max) * (B - 18);
  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="display: block" role="group" aria-label="Deploys per week, 18 in all; 2 needed a fix"><defs><pattern id="hatch-${S.design}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="${C.s8}"/><line x1="0" y1="0" x2="0" y2="6" stroke="${C.surface}" stroke-width="2.2"/></pattern></defs>`;
  for (const t of [0, 2, 4, 6]) s += `<line x1="${L}" x2="${W - 6}" y1="${y(t)}" y2="${y(t)}" stroke="${C.line}"/><text x="${L - 8}" y="${y(t) + 4}" text-anchor="end" fill="${C.muted}" font-size="11" font-family="${MONO}">${t}</text>`;
  WEEKS.forEach(([wk, n, f], i) => {
    const x = L + i * step + 8, ok = n - f;
    s += `<g role="img" aria-label="${wk}${i === 4 ? " (so far)" : ""}: ${n} deploy${n === 1 ? "" : "s"}, ${f ? `${f} needed a fix` : "none needed a fix"}">`;
    s += `<rect x="${x}" y="${y(ok)}" width="${bw}" height="${B - y(ok)}" fill="${C.s1}" rx="2"/>`;
    if (f) s += `<rect x="${x}" y="${y(n)}" width="${bw}" height="${y(ok) - y(n) - 2}" fill="url(#hatch-${S.design})" stroke="${C.s8}" rx="2"/><text x="${x + bw + 5}" y="${(y(n) + y(ok)) / 2 + 4}" fill="${C.ink}" font-size="11.5" font-weight="600" font-family="${C.font}">${f} fix</text>`;
    s += `<text x="${x + bw / 2}" y="${y(n) - 6}" text-anchor="middle" fill="${C.ink}" font-size="12" font-weight="600" font-family="${C.font}">${n}</text><text x="${x + bw / 2}" y="${B + 18}" text-anchor="middle" fill="${C.muted}" font-size="11" font-family="${MONO}">${wk}${i === 4 ? "*" : ""}</text></g>`;
  });
  return s + `</svg>`;
}
function leadChart() {
  // dora.ts's five buckets.
  const bins = [["<1 h", 1], ["<1 day", 7], ["<1 week", 9], ["<1 month", 1], ["longer", 0]];
  const W = chartW(528, 454), H = 210, L = 34, B = 172, max = 12, step = (W - L - 10) / bins.length, bw = step - 14;
  const y = (v) => B - (v / max) * (B - 18);
  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="display: block" role="img" aria-label="Each deploy's median commit lead time, 18 deploys: under an hour 1, under a day 7, under a week 9, under a month 1, longer 0; median 1.8 days, p90 of deploys 5.2 days">`;
  for (const t of [0, 4, 8, 12]) s += `<line x1="${L}" x2="${W - 6}" y1="${y(t)}" y2="${y(t)}" stroke="${C.line}"/><text x="${L - 8}" y="${y(t) + 4}" text-anchor="end" fill="${C.muted}" font-size="11" font-family="${MONO}">${t}</text>`;
  bins.forEach(([l, n], i) => { const x = L + i * step + 7; s += `<rect x="${x}" y="${y(n)}" width="${bw}" height="${B - y(n)}" fill="${C.s1}" rx="2"/><text x="${x + bw / 2}" y="${y(n) - 6}" text-anchor="middle" fill="${C.ink}" font-size="12" font-weight="600" font-family="${C.font}">${n}</text><text x="${x + bw / 2}" y="${B + 18}" text-anchor="middle" fill="${C.muted}" font-size="11" font-family="${MONO}">${l}</text>`; });
  const mx = L + 2 * step + 7 + bw * 0.3, px = L + 2 * step + 7 + bw * 0.8;
  s += `<line x1="${mx}" x2="${mx}" y1="16" y2="${B}" stroke="${C.ink}" stroke-dasharray="3 3"/><text x="${mx - 4}" y="14" text-anchor="end" fill="${C.ink}" font-size="11" font-family="${MONO}">median 1.8 d</text>`;
  s += `<line x1="${px}" x2="${px}" y1="16" y2="${B}" stroke="${C.muted}" stroke-dasharray="3 3"/><text x="${px + 4}" y="14" fill="${C.muted}" font-size="11" font-family="${MONO}">p90 of deploys 5.2 d</text>`;
  return s + `</svg>`;
}
const sec = (id, title, sub, inner, extra = "") => card(`<div style="display: flex; flex-direction: column; gap: 2px">${h2(title, "font-size: 18px", id)}${sub ? p(sub, C.muted, 13) : ""}</div>${inner}`, extra, ` aria-labelledby="${id}"`);
const legend = (items) => `<div style="display: flex; gap: 14px; font: 12.5px ${C.font}; color: ${C.muted}">${items.map(([c, t, hatch]) => `<span style="display: inline-flex; gap: 6px; align-items: center"><i style="width: 12px; height: 12px; border-radius: 2px; background: ${hatch ? `repeating-linear-gradient(45deg, ${c} 0 3px, ${C.surface} 3px 5px)` : c}; border: 1px solid ${c}"></i>${t}</span>`).join("")}</div>`;
const kpi = (l, v, sub, warnWhy = "") => `<div style="background: ${C.bg}; border: 1px solid ${C.line}; border-radius: 10px; padding: 10px 12px; display: flex; flex-direction: column; gap: 2px"><span style="font: 13px ${C.font}; color: ${C.muted}">${l}</span><b style="display: inline-flex; gap: 6px; align-items: center; font: 750 22px ${C.font}; color: ${warnWhy ? C.part : C.ink}">${warnWhy ? statusDot("warn", 12) : ""}${v}</b>${warnWhy ? `<small style="font: 12px ${C.font}; color: ${C.ink2}">${warnWhy}</small>` : ""}<small style="font: 12px ${MONO}; color: ${C.muted}">${sub}</small></div>`;
const ciFailed = () => `<div role="status" style="display: flex; gap: 12px; align-items: center; flex-wrap: wrap; background: ${C.missBg}; border: 1px solid ${C.line}; border-left: 4px solid ${C.miss}; border-radius: 10px; padding: 11px 14px; font: 14px/1.5 ${C.font}">${icon("alert", 16, C.miss)}<span style="flex: 1; min-width: 300px"><b>CI on main fails: the integration job.</b> The CI workflow's push runs on main have failed for 2 h, since ${code("c4e91a2", 13)} “feat: retry billing webhooks”, the first failure after the last green run (${code("b71f09d", 13)}); 3 tests fail locally at c4e91a2. 3 commits wait behind it, so a release now would ship a failing build (inferred: Wit sees CI, not your release gate). Critical #${rankOf("cimain")} in Overview's briefing.</span>${link(`See it on History${icon("arrowR", 13)}`, "#code?pic=history&commit=c4e91a2")}</div>`;

/** Deploy frequency's subtitle: the last deploy as a fact, and CI on main as its own warned part (no causal colon). */
const DEPLOY_SUB = () => `<span style="display: block">High · ≈$22.93 of tokens each · last deploy 22 Dec 11:20 · <span style="white-space: nowrap; color: ${C.part}"><span style="display: inline-block; vertical-align: -1px">${statusDot("warn", 11)}</span> CI on main failing for 2 h</span></span>`;
/** localPipeline's steps by name: runs, failed and stopped (a stopped run is neither), and the totals under them. */
function pipeTable() {
  const sum = (i) => PIPELINE.steps.reduce((a, c) => a + c[i], 0);
  const c = (t, r, extra = "") => `<td style="padding: 5px 6px; border-top: 1px solid ${C.line}; text-align: ${r ? "right" : "left"}; font-variant-numeric: tabular-nums; ${extra}">${t}</td>`;
  const h = (t, r) => `<th scope="col" style="padding: 0 6px 5px; text-align: ${r ? "right" : "left"}; font: 600 11px ${MONO}; text-transform: uppercase; letter-spacing: .05em; color: ${C.muted}">${t}</th>`;
  return `<table style="border-collapse: collapse; width: 100%; font: 13px ${C.font}"><caption style="${SR}">Local pipeline steps by name, 30 days</caption><thead><tr>${h("Step")}${h("Runs", 1)}${h("Failed", 1)}${h("Stopped", 1)}</tr></thead><tbody>${PIPELINE.steps.map(([n, r, f, st]) => `<tr><th scope="row" style="padding: 5px 6px; border-top: 1px solid ${C.line}; text-align: left; font: 500 12.5px ${MONO}; color: ${C.ink}">${n}</th>${c(r, 1)}${c(f, 1)}${c(st, 1, st ? "" : `color: ${C.muted}`)}</tr>`).join("")}<tr><th scope="row" style="padding: 5px 6px; border-top: 1px solid ${C.line}; text-align: left; font: 700 13px ${C.font}">All</th>${c(`<b>${sum(1)}</b>`, 1)}${c(`<b>${sum(2)}</b> (${Math.round((sum(2) / sum(1)) * 100)}%)`, 1)}${c(`<b>${sum(3)}</b>`, 1)}</tr></tbody></table>${p(`${PIPELINE.lostH} h lost to failed runs (their own time).`, C.muted, 12.5)}`;
}
function deliveryInner() {
  const stages = STAGES_30D, top = stages[0][1];
  const bars = stages.map(([s, m, t]) => `<div style="display: grid; grid-template-columns: 60px minmax(0, 1fr) 230px; gap: 12px; align-items: center; font: 13.5px ${C.font}"><b style="font: 600 13px ${MONO}">${s}</b><div style="height: 14px; background: ${C.bg}; border: 1px solid ${C.line}; border-radius: 4px; overflow: hidden"><div style="width: ${(m / top) * 100}%; height: 100%; background: ${s === "e2e" ? C.part : C.s1}"></div></div><span style="color: ${C.ink2}">${m} min/wk · ${Math.round((m / CI_WEEK) * 100)}% · <span style="color: ${t === "rising" ? C.part : C.muted}">${t === "rising" ? `${statusDot("warn", 11)} ` : ""}${t}</span></span></div>`).join("");
  const th = (t, r) => `<th scope="col" style="text-align: ${r ? "right" : "left"}; padding: 6px 10px; font: 600 11px ${MONO}; text-transform: uppercase; letter-spacing: .05em; color: ${C.muted}; white-space: nowrap">${t}</th>`;
  const td = (t, extra = "") => `<td style="padding: 9px 10px; border-top: 1px solid ${C.line}; vertical-align: top; ${extra}">${t}</td>`;
  const depTable = `<table style="border-collapse: collapse; width: 100%; min-width: 940px; font: 13.5px ${C.font}"><caption style="${SR}">The 5 newest deploys, what they changed and how they went</caption><colgroup><col style="width: 96px"><col style="width: 72px"><col><col style="width: 50px"><col style="width: 140px"><col style="width: 108px"><col style="width: 72px"><col style="width: 124px"><col style="width: 78px"></colgroup><thead><tr>${th("When")}${th("Deploy")}${th("What")}${th("Files", 1)}${th("Worst file (CRAP)")}${th("Lines covered ≈", 1)}${th("Lead time", 1)}${th("Result")}${th("Its diff")}</tr></thead><tbody>${DEPLOYS.map((d) => `<tr>${td(d.when, "white-space: nowrap; color: " + C.ink2)}${td(`<span style="font-family: ${MONO}">${d.v}</span>`)}${td(`${d.what}${d.ai ? ` ${tag("AI", C.agent, C.agentBg)}` : ""}${d.fix ? `<div style="font: 12.5px ${C.font}; color: ${C.ink2}; margin-top: 3px">fixed by ${link(code(d.fix, 12.5), `#code?pic=history&commit=${d.fix}`, "font-size: 12.5px", ` aria-label="Commit ${d.fix} on History"`)} in v3.14.1, restored in 3.5 h</div>` : ""}`)}${td(d.files, "text-align: right; font-variant-numeric: tabular-nums")}${((w) => td(`<span style="display: inline-flex; gap: 5px; align-items: center; font-weight: 650">${w[0] >= 30 ? statusDot("bad", 12) : ""}CRAP ${w[0]}</span><div style="font: 12px ${C.font}; color: ${C.muted}">${w[0] >= 30 ? "risky ≥30 · " : ""}${w[1]}</div>`))(worstOf(d))}${td(d.cov !== "100%" ? warned(`≈${d.cov}`, "below 100%") : `≈${d.cov}`, "text-align: right; font-variant-numeric: tabular-nums")}${td(d.lead, "text-align: right; font-variant-numeric: tabular-nums")}${td(pill(...d.result))}${td(link(`Map${icon("arrowR", 12)}`, `#code?pic=map&diff=${d.prev}..${d.v}`, "font-size: 13px", ` aria-label="Open ${d.v}'s diff (${d.prev}..${d.v}) in Code › Map"`))}</tr>`).join("")}</tbody></table>`;
  const mini = (rows) => `<dl style="margin: 0; display: flex; flex-direction: column">${rows.map(([k, v, sub], i) => `<div style="display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; padding: 8px 0; ${i ? `border-top: 1px solid ${C.line};` : ""}"><dt style="font: 13.5px ${C.font}; color: ${C.ink2}">${k}</dt><dd style="margin: 0; font: 700 16px ${C.font}; font-variant-numeric: tabular-nums; text-align: right">${v}</dd>${sub ? `<dd style="grid-column: 1 / -1; margin: 0; font: 12.5px ${C.font}; color: ${C.muted}">${sub}</dd>` : ""}</div>`).join("")}</dl>`;
  return `${mergeNotice({ legacy: "flow" })}
${vhead("Code", "Delivery")}
${viewRow(VIEWS, "Delivery", undefined, "Code")}
${headline("CI on main has failed for 2 h, so a release now would likely ship a failing build (inferred); change failure rate needs a look at 11%.")}
${ciFailed()}
${keyNums([["Deploy frequency", "4.2/wk", DEPLOY_SUB(), C.line], ["Lead time for changes", "1.8 d", "High · p90 of deploys 5.2 d", C.ok, "check"], ["Change failure rate", "11%", "Needs a look · 2 of 18 needed a fix", C.part, "alert"], ["Median critical path", "14 min", "CI, all branches · rose 12% lately", C.line]])}
<p style="margin: -10px 0 0; font: 12.5px/1.5 ${C.font}; color: ${C.muted}">For the whole range, Last 30 days (23 Nov – 22 Dec), not one commit; ${link("Code › History", "#code?pic=history", "font-size: 12.5px; display: inline")} shows any A..B. Deploys are this repo's release tags (rule ${code("tag v*", 12)}); a deploy fails when a revert, hotfix, rollback, failed status or incident follows it.</p>
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(440px, 1fr)); gap: 16px">
${sec("dl-dep", "Deploys", "Per week; * the week of 22 Dec so far.", `${legend([[C.s1, "Succeeded"], [C.s8, "Needed a fix", 1]])}${deploysChart()}<p style="margin: 0; display: flex; justify-content: space-between; gap: 10px; padding-top: 8px; border-top: 1px solid ${C.line}; font: 13.5px ${C.font}"><span style="color: ${C.ink2}">Time to restore, to the deploy that shipped the fix</span><b>5.0 h median <span style="font-weight: 400; color: ${C.muted}">(6.5 h, 3.5 h)</span></b></p>`)}
${sec("dl-lead", "Lead time", "Each deploy's median commit lead time (18 deploys), in five buckets: under an hour, a day, a week, a month, and longer. The median and p90 are of deploys, not of commits.", leadChart())}
</div>
<div style="display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); gap: 16px">
${sec("dl-ci", "CI", "GitHub Actions, all branches.", `<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px">${kpi("Runs passing", "86%", "122 of 142 runs", "below 100%: 20 failed")}${kpi("Median run", "15 min", "p90 22 min")}</div>${p("142 runs in 30 days is 33 a week. Main: 41 runs, 37 passed; the newest failed (above).", C.ink2, 13)}`)}
${sec("dl-path", "CI bottlenecks: the critical path by stage", `Critical-path min/wk over 30 days, all branches: ${CI_WEEK} min (33 runs a week, ${CI_WEEK / 33} min average). Queue is the wait for a runner.`, `${bars}<p style="margin: 2px 0 0; display: flex; gap: 8px; align-items: flex-start; font: 13.5px/1.5 ${C.font}; color: ${C.ink2}"><span style="margin-top: 2px">${icon("bolt", 14, C.part)}</span><span style="flex: 1; min-width: 0">e2e averages ${stages[0][1]} of ${CI_WEEK} min a week over 30 days, and is rising: 222 min a week in the last 7 days, the window Improvements reads. A typical fix takes back about a third of that, 74 min a week. ${link(`Improvements › Next: shorten it, ≈$${ev("e2e").ev}/month expected, if you wait on each run${icon("arrowR", 12)}`, ev("e2e").href)}</span></p>`)}
</div>
${sec("dl-recent", "Recent deploys", "Newest first. Each row opens its diff in Code › Map; a hotfix's commit opens on History. Worst file: the highest CRAP score among the files it touched. Lines covered: its changed lines, estimated from each touched file's line rate in today's report (≈).", scroller("Recent deploys", depTable))}
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 16px">
${sec("dl-rev", "Review", "How changes reached main: 46 landings in 30 days.", mini([["Changes landed by merge or PR", "72%", "33 of 46 landings"], ["Landings approved by a review agent", "41%", "19 of 46 landings"], ["Landings reviewed by either route", "83%", "38 of 46 landings"]]))}
${sec("dl-pipe", "Local pipeline", "Commands Claude ran in the background on this machine, by step name, 30 days. Practices › Machine times a different set, the foreground test and build commands.", pipeTable())}
${sec("dl-wait", "Waiting", "Time a session sat waiting, 30 days (wit_quality).", mini([["Waiting, in all", "4.7 h", ""], ["On hooks", "2.7 h", `7.6 s a prompt; coverage-gate.sh ${TOOL_WAIT.coverage} h of it. Each call's wait goes to its longest hook; SessionStart and PostToolUse hooks aren't waits.`], ["On you", "2.0 h", "permission asks"]]))}
</div>`;
}

// ---------- History: the 2.13 strip with deploy, failed-CI and lead-time markers ----------
/** Fails the build when a label box crosses a deploy pole (x inside the box, y ranges overlapping), its own pole excepted. */
function checkLabels(boxes, poles) {
  for (const [name, bx, by, bw, bh, own] of boxes) for (const [v, px, y0, y1] of poles) {
    if (v !== own && px >= bx - 1 && px <= bx + bw + 1 && y1 >= by && y0 <= by + bh) throw new Error(`strip: the label “${name}” crosses ${v}'s pole`);
  }
}
/** Text width, roughly: 0.62 em a character in the mono face, 0.55 in the sans one. */
const textW = (t, size, mono = true) => t.length * size * (mono ? 0.62 : 0.55);
// The strip is drawn 1 unit = 1 px at its container's width (Classic 1100, Hybrid 960; on a phone 1100 in a scroller), so its text is 11 px or more.
function strip(W = chartW(1100, 960)) {
  const L = 20, R = 20, top = 56, base = 146;
  const t0 = 15.5, t1 = 23; // 15 Dec 12:00 → 23 Dec 00:00, in days
  const x = (d) => L + ((d - t0) / (t1 - t0)) * (W - L - R);
  const day = (d, h) => d + h / 24;
  const boxes = [];
  let s = `<defs><pattern id="hs-hatch-${S.design}-${W}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="${C.s8}"/><line x1="0" y1="0" x2="0" y2="6" stroke="${C.surface}" stroke-width="2.2"/></pattern></defs>`;
  for (let d = 16; d <= 22; d++) s += `<line x1="${x(d)}" x2="${x(d)}" y1="${top - 10}" y2="${base + 74}" stroke="${C.line}"/><text x="${x(d) + 4}" y="${top - 14}" fill="${C.muted}" font-size="11" font-family="${MONO}">${d} Dec</text>`;
  // commits: 61 ticks on the baseline up to c4e91a2, then the 3 waiting behind it (64 in v3.14.0..HEAD)
  const commits = [];
  const N = RANGE_COMMITS - WAITING.length;
  for (let i = 0; i < N; i++) commits.push(day(16, 6) + ((i * 37) % N) / N * 6.58 + (i % 5) * 0.01);
  s += `<line x1="${L}" x2="${W - R}" y1="${base}" y2="${base}" stroke="${C.muted}"/>`;
  for (const c of commits) if (c < t1) s += `<line x1="${x(c).toFixed(1)}" x2="${x(c).toFixed(1)}" y1="${base - 7}" y2="${base + 7}" stroke="${C.ink2}" stroke-width="1.4"/>`;
  // lead-time bands: each deploy's median commit lead time (as the tiles, rows and History's Delivery row use), drawn back from the deploy
  const deps = [["v3.14.0", day(16, 22.67), 1.9, 1], ["v3.14.1", day(17, 2.17), 2.9 / 24, 0], ["v3.14.2", day(18, 15), 9 / 24, 0], ["v3.14.3", day(19, 16.5), 2.4, 0], ["v3.14.4", day(22, 11.33), 6.1 / 24, 0]];
  const poles = deps.map(([v, d]) => [v, x(d), top + 8, base]);
  deps.forEach(([v, d, lead], i) => {
    const a = Math.max(t0, d - lead), yb = base + 22 + (i % 2) * 14;
    const long = lead >= 1;
    s += `<rect x="${x(a)}" y="${yb}" width="${x(d) - x(a)}" height="9" rx="2" fill="${long ? C.part : C.s1}" opacity=".85"${long ? ` stroke="${C.ink}" stroke-width="1.3" stroke-dasharray="4 2.5"` : ""}/>${long ? `<text x="${x(d) + 5}" y="${yb + 8.5}" fill="${C.ink}" font-size="11" font-weight="600" font-family="${MONO}">≥1 d</text>` : ""}${d - lead < t0 ? `<path d="M${x(t0) + 6} ${yb - 1}l-6 5.5 6 5.5" fill="none" stroke="${C.part}" stroke-width="1.6"/>` : ""}`;
    if (long) boxes.push([`≥1 d (${v})`, x(d) + 5, yb, textW("≥1 d", 11), 11, v]);
  });
  deps.forEach(([v, d, , bad], i) => {
    const k = i === 0 ? -1 : 1; // v3.14.0 and v3.14.1 are 3.5 h apart: the first flies left
    s += `<line x1="${x(d)}" x2="${x(d)}" y1="${top + 8}" y2="${base}" stroke="${bad ? C.s8 : C.s1}" stroke-width="2"/><path d="M${x(d)} ${top + 8}h${26 * k}l${-6 * k} 7 ${6 * k} 7h${-26 * k}z" fill="${bad ? `url(#hs-hatch-${S.design}-${W})` : C.s1}" stroke="${bad ? C.s8 : C.s1}"/><text x="${x(d) + 3 * k}" y="${top + 4}" text-anchor="${k < 0 ? "end" : "start"}" fill="${C.ink}" font-size="11.5" font-weight="600" font-family="${MONO}">${v}</text>`;
    const tw = textW(v, 11.5);
    boxes.push([v, k < 0 ? x(d) - 3 - tw : x(d) + 3, top - 7, tw, 13, v]);
  });
  for (const [d, lbl] of [[day(16, 23.5), "CI failed"], [day(22, 20.2), "CI failed · c4e91a2"]]) {
    s += `<g><circle cx="${x(d)}" cy="${base}" r="9" fill="${C.missBg}" stroke="${C.miss}" stroke-width="2"/><path d="M${x(d) - 4} ${base - 4}l8 8M${x(d) + 4} ${base - 4}l-8 8" stroke="${C.miss}" stroke-width="2"/><text x="${x(d) + 10}" y="${base + 56}" text-anchor="end" fill="${C.miss}" font-size="11.5" font-weight="600" font-family="${C.font}">${lbl}</text></g>`;
    boxes.push([lbl, x(d) + 10 - textW(lbl, 11.5, false), base + 46, textW(lbl, 11.5, false), 13, ""]);
  }
  // The 3 commits waiting behind the failed run: to scale after the ✕. Their callout sits above the flag labels, at the right end,
  // with a short leader down to HEAD, so it never covers a deploy's pole (checked below).
  for (const [, when] of WAITING) { const [hh, mm] = when.split(" ")[2].split(":").map(Number); const wx = x(day(22, hh + mm / 60)); s += `<rect x="${(wx - 2).toFixed(1)}" y="${base - 9}" width="4" height="18" rx="1" fill="${C.surface}" stroke="${C.run}" stroke-width="1.6"/>`; }
  const hx = x(day(22, 22 + 5 / 60)), cw = 236, ch = 20, rx = Math.min(hx + 10, W - 4) - cw, ry = 4;
  s += `<line x1="${hx.toFixed(1)}" x2="${hx.toFixed(1)}" y1="${ry + ch}" y2="${base - 11}" stroke="${C.run}" stroke-width="1.4"/><rect x="${rx.toFixed(1)}" y="${ry}" width="${cw}" height="${ch}" rx="4" fill="${C.surface}" stroke="${C.run}"/><text x="${(rx + cw / 2).toFixed(1)}" y="${ry + 14}" text-anchor="middle" fill="${C.ink}" font-size="11.5" font-weight="600" font-family="${C.font}">3 commits waiting · HEAD f90c6d1</text>`;
  boxes.push(["3 commits waiting · HEAD f90c6d1", rx, ry, cw, ch, ""], ["HEAD leader", hx, ry + ch, 0, base - 11 - ry - ch, ""]);
  checkLabels(boxes, poles);
  s += `<text x="${L}" y="${base + 76}" fill="${C.muted}" font-size="11" font-family="${C.font}">Lead-time bands: each deploy's median commit lead time, drawn back from the deploy (dashed, ≥1 d: a day or more; arrow: began before the range)</text>`;
  return `<svg viewBox="0 0 ${W} ${base + 86}" width="${W}" height="${base + 86}" style="display: block" role="img" aria-label="${RANGE_COMMITS} commits from 16 to 22 Dec; deploys v3.14.0 (needed a fix), v3.14.1, v3.14.2, v3.14.3 and v3.14.4; CI on main failed on 16 Dec at 23:30 and on 22 Dec at 20:12, the run for c4e91a2; 3 commits wait behind it, 20:30 to 22:05, the newest HEAD f90c6d1; lead-time bands, each deploy's median commit lead time, from 2.9 hours to 2.4 days">${s}</svg>`;
}
function historyInner() {
  const td = (t, extra = "") => `<td style="padding: 8px 10px; border-top: 1px solid ${C.line}; ${extra}">${t}</td>`;
  const th = (t) => `<th scope="col" style="padding: 6px 10px; text-align: left; font: 600 11px ${MONO}; text-transform: uppercase; letter-spacing: .05em; color: ${C.muted}">${t}</th>`;
  return `${vhead("Code", "History")}
${viewRow(VIEWS, "History", undefined, "Code")}
<div role="group" aria-label="Range A..B" style="display: flex; gap: 10px 16px; align-items: center; flex-wrap: wrap; font: 13.5px ${C.font}"><label style="display: inline-flex; gap: 8px; align-items: center; color: ${C.muted}">A <select style="min-height: 32px; font: 13.5px ${C.font}; padding: 0 8px; border: 1px solid ${C.muted}; border-radius: 8px; background: ${C.surface}; color: ${C.ink}"><option>v3.14.0 · 16 Dec</option></select></label><label style="display: inline-flex; gap: 8px; align-items: center; color: ${C.muted}">B <select style="min-height: 32px; font: 13.5px ${C.font}; padding: 0 8px; border: 1px solid ${C.muted}; border-radius: 8px; background: ${C.surface}; color: ${C.ink}"><option>HEAD · f90c6d1 · 22 Dec</option></select></label><span style="color: ${C.muted}">${RANGE_COMMITS} commits</span><span style="flex: 1"></span><div role="group" aria-label="Show markers" style="display: flex; gap: 8px; align-items: center"><span aria-hidden="true" style="font: 12.5px ${C.font}; color: ${C.muted}">Show</span>${[["Deploys", true], ["Failed CI", true], ["Lead time", true]].map(([t, on]) => `<button type="button" aria-pressed="${on}" style="display: inline-flex; gap: 6px; align-items: center; min-height: 32px; padding: 0 12px; border-radius: 999px; border: 1.5px solid ${on ? C.ink2 : C.muted}; background: ${on ? C.codeBg : "transparent"}; color: ${C.ink}; font: 600 13px ${C.font}">${on ? icon("check", 12, "currentColor", 2) : ""}${t}</button>`).join("")}</div></div>
${headline("v3.14.0..HEAD: 5 deploys, 1 needed a fix; CI on main failed twice, and has failed for 2 h with 3 commits waiting.")}
${card(`${h2("The strip", "font-size: 18px", "hs-h")}<div style="display: flex; gap: 16px; flex-wrap: wrap; font: 12.5px ${C.font}; color: ${C.muted}"><span style="display: inline-flex; gap: 6px; align-items: center">${icon("flag", 13, C.s1, 1.8)}Deploy</span><span style="display: inline-flex; gap: 6px; align-items: center"><i style="width: 12px; height: 12px; background: repeating-linear-gradient(45deg, ${C.s8} 0 3px, ${C.surface} 3px 5px); border: 1px solid ${C.s8}"></i>Needed a fix</span><span style="display: inline-flex; gap: 6px; align-items: center">${icon("x", 13, C.miss, 2)}Failed CI on main</span><span style="display: inline-flex; gap: 6px; align-items: center"><i style="width: 4px; height: 13px; border: 1.6px solid ${C.run}; border-radius: 1px; box-sizing: border-box"></i>Waiting behind failed CI</span><span style="display: inline-flex; gap: 6px; align-items: center"><i style="width: 14px; height: 6px; border-radius: 2px; background: ${C.s1}"></i>Lead time<i style="width: 14px; height: 6px; border-radius: 2px; background: ${C.part}; outline: 1.3px dashed ${C.ink}; outline-offset: 0; margin-left: 6px"></i>dashed: a day or more</span></div>${scroller("History strip, 16 to 22 Dec", strip())}`, "", ' aria-labelledby="hs-h"')}
<section aria-labelledby="hs-dl" style="display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 10px 18px; align-items: center; background: ${C.surface}; border: 1px solid ${C.line}; border-left: 3px solid ${C.part}; border-radius: 12px; padding: 12px 16px">
<div style="display: flex; flex-direction: column; gap: 4px">${h2("Delivery", "font-size: 16px", "hs-dl")}<span style="font: 12.5px ${C.font}; color: ${C.muted}">For the whole range v3.14.0..HEAD</span></div>
<dl style="margin: 0; display: flex; gap: 10px 28px; flex-wrap: wrap; font: 13.5px ${C.font}">${[["Deploys", "5"], ["Change failure rate", "20% · 1 of 5"], ["Lead time, median", "9.0 h"], ["Failed CI on main", "2"]].map(([k, v]) => `<div><dt style="color: ${C.muted}; font-size: 12.5px">${k}</dt><dd style="margin: 0; font: 700 17px ${C.font}">${v}</dd></div>`).join("")}</dl>
${link(`All of Delivery${icon("arrowR", 12)}`, "#code?pic=delivery")}</section>
${card(`${h2(`Commits with a marker (${MARKED.length})`, "font-size: 18px", "hs-c")}${p("Every marker on the strip: 5 deploys, 2 failed CI runs on main and the 3 commits waiting behind the newest, newest first.", C.muted, 13)}${scroller("Commits with a marker", `<table style="border-collapse: collapse; width: 100%; min-width: 760px; font: 13.5px ${C.font}"><caption style="${SR}">The ${MARKED.length} commits in v3.14.0..HEAD with a delivery marker</caption><thead><tr>${th("Commit")}${th("When")}${th("Message")}${th("Marker")}</tr></thead><tbody>${MARKED.map(([sha, when, msg, m]) => `<tr><th scope="row" style="padding: 8px 10px; border-top: 1px solid ${C.line}; text-align: left; font-weight: 400">${code(sha, 13)}</th>${td(when, `color: ${C.ink2}; white-space: nowrap`)}${td(msg)}${td(pill(...m))}</tr>`).join("")}</tbody></table>`)}`, "", ' aria-labelledby="hs-c"')}
${card(`${h2("Top finding in this range", "font-size: 18px", "hs-f")}<p style="margin: 0; display: flex; gap: 10px; align-items: flex-start; font: 14px/1.5 ${C.font}">${statusDot("bad")}<span><b>billing/webhooks.ts</b> has a CRAP score of 48 (risky at 30 or more): it changed in ${HOT.inRange} of these 5 deploys, the one that needed a fix, and its tests cover 61% of its branches. It is #${rankOf("hotspot")} in Overview's briefing. ${link("Open in Code › Map", ev("hotspot").href, "font-size: 14px; display: inline")}</span></p>`, "", ' aria-labelledby="hs-f"')}`;
}

// ---------- Delivery on a 360 px phone: deploys as cards, the strip scrolled to its right end ----------
function phoneDelivery() {
  theme("dark");
  const dl = (k, v) => `<div style="min-width: 0"><dt style="font: 11.5px ${FONT}; color: ${C.muted}">${k}</dt><dd style="margin: 0; font: 600 14px ${FONT}; font-variant-numeric: tabular-nums">${v}</dd></div>`;
  const dcard = (d) => { const w = worstOf(d); return `<li style="list-style: none; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 8px">
<div style="display: flex; gap: 8px; align-items: baseline; justify-content: space-between"><h3 id="pd-${d.v}" style="margin: 0; font: 650 15px ${MONO}">${d.v}</h3><span style="font: 12.5px ${FONT}; color: ${C.ink2}">${d.when}</span></div>
<p style="margin: 0; font: 13.5px/1.4 ${FONT}; color: ${C.ink2}">${d.what}${d.ai ? ` ${tag("AI", C.agent, C.agentBg)}` : ""}</p>
<dl style="margin: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px">${dl("Result", pill(...d.result))}${dl("Worst file (CRAP)", `<span style="display: inline-flex; gap: 5px; align-items: center">${w[0] >= 30 ? statusDot("bad", 12) : ""}${w[0]}${w[0] >= 30 ? " · risky" : ""}</span><span style="display: block; font: 12.5px ${FONT}; color: ${C.ink2}; overflow-wrap: anywhere">${w[1]}</span>`)}${dl("Lines covered", d.cov !== "100%" ? `<span style="display: inline-flex; gap: 5px; align-items: center; color: ${C.part}">${statusDot("warn", 12)}≈${d.cov}</span>` : `≈${d.cov}`)}${dl("Lead time", d.lead)}</dl>
${link(`Open its diff in Map${icon("arrowR", 12)}`, `#code?pic=map&diff=${d.prev}..${d.v}`, "min-height: 44px; font-size: 14px", ` aria-describedby="pd-${d.v}"`)}</li>`; };
  const body = `<header style="border-bottom: 1px solid ${C.line}">
<div style="padding: 8px 10px; display: flex; gap: 8px; align-items: center"><span style="display: flex; align-items: center; gap: 6px; font: 750 16px ${FONT}"><span role="img" aria-label="Live connection" style="width: 8px; height: 8px; border-radius: 50%; background: ${C.ok}"></span>Wit</span><span style="flex: 1"></span>${phoneChip()}<button type="button" aria-label="Search or ask" style="width: 44px; height: 44px; flex: none; display: grid; place-items: center; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 8px; color: ${C.ink}">${icon("search", 15)}</button></div>
${phoneTabs("Code", { pad: "12px 9px 10px", inset: 6 })}</header>
<main style="padding: 14px 12px 28px; display: flex; flex-direction: column; gap: 12px">
<nav aria-label="Breadcrumb" style="font: 13px ${FONT}; color: ${C.muted}"><a href="#code" style="color: ${C.muted}">Code</a> › <span aria-current="location" style="color: ${C.ink}">Delivery</span></nav>
<h1 style="margin: 0; font: 750 26px/1.1 ${FONT}">Code › Delivery</h1>
${viewScroller("Code", VIEWS, "Delivery", { end: true })}
<p style="margin: 0; font: italic 14px ${FONT}; color: ${C.ink2}">${VIEW_Q.Delivery}</p>
<p style="margin: 0; font: 600 16px/1.4 ${FONT}">CI on main has failed for 2 h, so a release now would likely ship a failing build (inferred); change failure rate needs a look at 11%.</p>
<div role="status" style="display: flex; gap: 10px; align-items: flex-start; background: ${C.missBg}; border: 1px solid ${C.line}; border-left: 4px solid ${C.miss}; border-radius: 10px; padding: 10px 12px; font: 13.5px/1.45 ${FONT}"><span style="margin-top: 2px">${icon("alert", 15, C.miss)}</span><span><b>CI on main fails: the integration job,</b> since ${code("c4e91a2", 12.5)}; 3 commits wait behind it (inferred: a release now would ship a failing build). ${link("See it on the strip below", "#pd-strip", "font-size: 13.5px; display: inline; min-height: 44px")}</span></div>
<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px">${[["Deploys", "4.2/wk", "last deploy 22 Dec 11:20"], ["Lead time", "1.8 d", "median of deploys"], ["Change failure", "11%", "2 of 18 needed a fix", true], ["Critical path", "14 min", "CI median, all branches"]].map(([l, v, n, warn]) => `<div style="background: ${C.surface}; border: 1px solid ${C.line}; border-left: 3px solid ${warn ? C.part : C.line}; border-radius: 10px; padding: 8px 10px; display: flex; flex-direction: column; gap: 1px"><span style="font: 12px ${FONT}; color: ${C.muted}">${l}</span><span style="display: inline-flex; gap: 5px; align-items: center; font: 750 20px ${FONT}">${warn ? statusDot("warn", 12) : ""}${v}</span><span style="font: 11.5px ${FONT}; color: ${C.muted}">${n}</span></div>`).join("")}</div>
<section aria-labelledby="pd-strip-h" style="display: flex; flex-direction: column; gap: 6px"><h2 id="pd-strip-h" style="margin: 0; font: 650 16px ${FONT}">The strip, v3.14.0..HEAD</h2><p style="margin: 0; font: 12.5px ${FONT}; color: ${C.muted}">It opens at its right end, so HEAD and the failed CI run are in view; scroll left for older deploys.</p>
<div id="pd-strip" role="region" aria-label="History strip, 16 to 22 Dec, scrolled to HEAD" tabindex="0" style="display: flex; flex-direction: row-reverse; overflow-x: auto; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 10px"><div style="flex: none">${strip(1100)}</div></div></section>
<section aria-labelledby="pd-dep-h" style="display: flex; flex-direction: column; gap: 8px"><h2 id="pd-dep-h" style="margin: 0; font: 650 16px ${FONT}">Recent deploys <span style="font: 400 13px ${FONT}; color: ${C.muted}">newest first</span></h2>
<ol role="list" style="margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px">${DEPLOYS.map(dcard).join("")}</ol>
<p style="margin: 0; font: 12.5px/1.5 ${FONT}; color: ${C.muted}">Worst file: the highest CRAP score among the files a deploy touched. Lines covered: its changed lines, estimated from each touched file's line rate in today's report (≈).</p></section>
</main>`;
  board("Phone-delivery.dc.html", "Code › Delivery on a phone (360 px): deploys as cards, the strip opened at HEAD", 360, "code", body);
}

export function codeBoards() {
  for (const [file, title, inner] of [["Code-delivery", "Code › Delivery · was Flow (opened from an old #flow link)", deliveryInner], ["Code-history", "Code › History · deploy, failed-CI and lead-time markers on the strip", historyInner]]) {
    theme("dark");
    board(`${file}.dc.html`, `${title} · Classic dark`, 0, "code", classic("Code", inner()));
    theme("hybrid");
    board(`${file}-hybrid.dc.html`, `${title} · Hybrid`, 0, "code", hybrid("Code", inner()));
    if (file === "Code-delivery") phoneDelivery();
  }
}
