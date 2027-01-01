// Classic's Ask the briefing (OVER-1): a plain question answered from wit_briefing alone. What needs
// you, what to fix first, what it's worth, what's flagged, a tab, a term from the registry, else the
// items whose words it holds; anything else is said plainly. Pure: the question, the briefing and the
// metric registry in, { answer: html, evidence } out. The page's block (the box, the Try chips, the
// answers) is briefing.js' briefAskBlock.
import { esc } from "./format.js";
import { toHash } from "./nav.js";
import { BRIEF_TRY, briefAssume, briefCounted, briefHref, briefInstead, briefItem, briefItemHref, briefNoPrice, briefPageLabel, briefPriced, briefRef, briefUsd, briefValueSub } from "./briefing.js";

const BRIEF_STOP = new Set("a an the is are was were be am i me my we our us you your it its this that there here of to in on at for and or but with by from as about do does did can could should would will what whats which who how when where why please tell show give now so just any all".split(" "));
/** A question as plain lower-case words: apostrophes and punctuation dropped. */
const briefWords1 = (text) => String(text ?? "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** An answer: its lede (what is announced), then the rest. */
const briefA = (lede, rest = "") => ({ answer: `<p class="brief-a-lede">${lede}</p>${rest}`, evidence: [{ view: "overview" }] });
/** An item's #n link where its title follows it. */
const briefNum = (x) => `<a class="brief-ref" href="${esc(briefItemHref(x.id))}">#${x.rank}</a>`;
const briefLine = (x) => `${briefNum(x)} ${esc(x.title)}: ${x.tier === 1 ? esc(x.impact) : briefPriced(x) ? `≈${briefUsd(x.expectedUsdMonth)} a month expected${esc(briefAssume(x))}` : esc(briefNoPrice(x))}`;
const briefList = (xs) => `<ul class="brief-a-list">${xs.map((x) => `<li>${briefLine(x)}</li>`).join("")}</ul>`;

function briefAskNeeds(b) {
  const crit = b.items.filter((x) => x.tier === 1);
  if (!crit.length) {
    const win = b.items.find(briefPriced);
    return briefA(`Nothing needs you now: none of the ${b.rules.length} critical rules applies.`, win ? `<p>The biggest win is ${briefLine(win)}.</p>` : "");
  }
  return briefA(`${crit.length} ${crit.length === 1 ? "needs" : "need"} you now, most pressing first:`, briefList(crit));
}
function briefAskFix(b) {
  const crit = b.items.filter((x) => x.tier === 1);
  const first = crit.length ? `<p>First, the ${crit.length} that ${crit.length === 1 ? "needs" : "need"} you now: ${crit.map(briefRef).join(" · ")}.</p>` : "";
  const win = b.items.find(briefPriced);
  if (!win) {
    const top = b.items.find((x) => x.tier === 2);
    return briefA(top ? `Nothing in the briefing has a dollar value yet; the first is ${briefNum(top)} “${esc(top.title)}”.` : "The briefing has nothing to change yet.", first);
  }
  return briefA(`The biggest win is ${briefNum(win)} “${esc(win.title)}”: ≈${briefUsd(win.expectedUsdMonth)} a month expected${esc(briefAssume(win))}.`, `${first}<p>${esc(win.act.how)}. <a href="${esc(briefHref(win.page))}">Open ${esc(briefPageLabel(win.page))}</a></p>`);
}
function briefAskWorth(b) {
  const n = b.items.filter(briefCounted).length;
  const instead = b.items.filter((x) => x.alternativeTo).map((x) => `<p>${briefNum(x)}: ${esc(briefInstead(x, b))}.</p>`).join("");
  return briefA(`≈${briefUsd(b.totals.expectedUsdMonth)} a month expected from ${n} priced ${n === 1 ? "change" : "changes"}: ${esc(briefValueSub(b))}.`, `<p>Each is its value × how sure. Critical items and the Keep are in no sum.</p>${instead}`);
}
function briefAskFlagged(b) {
  const xs = b.flagged.map((id) => briefItem(b, id)).filter(Boolean);
  return xs.length ? briefA(`${xs.length} flagged, not priced:`, briefList(xs)) : briefA("Nothing is flagged below the cards.");
}
function briefAskTab(b, t) {
  const xs = t.ids.map((id) => briefItem(b, id)).filter(Boolean).sort((p, q) => p.rank - q.rank);
  return briefA(`${esc(t.tab)}: ${esc(t.line)}.`, `${xs.length ? briefList(xs) : ""}<p><a href="${esc(briefHref(t.page))}">Open ${esc(t.tab)}</a></p>`);
}
/** A metric's definition from the registry, by its name in the question ("explain cache hit rate"). */
function briefAskTerm(words, defs) {
  const def = defs.find((d) => words.includes(briefWords1(d.name)));
  return def ? briefA(`<b>${esc(def.name)}</b>: ${esc(def.definition)}`, `<p><a href="${esc(toHash({ view: "glossary", metric: def.id }))}">In the Glossary</a></p>`) : null;
}
/** The first 3 items, in rank order, whose title or why holds a word of the question. */
function briefAskMatch(b, words) {
  const ws = words.split(" ").filter((w) => w.length > 1 && !BRIEF_STOP.has(w));
  const hit = (x) => ws.filter((w) => briefWords1(`${x.title} ${x.why}`).split(" ").includes(w));
  const xs = b.items.filter((x) => hit(x).length).slice(0, 3);
  if (!xs.length) return null;
  const found = ws.filter((w) => xs.some((x) => hit(x).includes(w)));
  return briefA(`${xs.length} ${xs.length === 1 ? "item" : "items"} in the briefing ${xs.length === 1 ? "matches" : "match"} “${esc(found.join(" "))}”:`, briefList(xs));
}
/**
 * Ask the briefing: a plain question answered from wit_briefing alone (what needs you, what to fix
 * first, what it's worth, what's flagged, a tab, a term from the registry, else the items whose words
 * it holds), or what it can't answer, plainly. Null for an empty question. { answer: html, evidence }.
 */
export function briefAsk(text, b, defs = []) {
  const words = briefWords1(text);
  if (!words) return null;
  if (!b) return briefA("The briefing isn't read yet: ask again once Overview has loaded.");
  const has = (re) => re.test(words);
  if (has(/\b(explain|define|meaning|mean)\b/)) {
    const term = briefAskTerm(words, defs);
    if (term) return term;
  }
  if (has(/\b(need|needs|critical|urgent|waiting|wait)\b/)) return briefAskNeeds(b);
  if (has(/\b(fix|first|next|start|win)\b/) || has(/^(what )?should i do\b/)) return briefAskFix(b);
  if (has(/\b(worth|value|money|dollars?|save|saving)\b/)) return briefAskWorth(b);
  if (has(/\b(flag|flagged|risk|risky|unpriced)\b/)) return briefAskFlagged(b);
  const tab = b.tabs.find((t) => words.split(" ").includes(t.tab.toLowerCase()));
  if (tab && words.split(" ").length <= 2) return briefAskTab(b, tab);
  return briefAskMatch(b, words) ?? briefA(`I can't answer “${esc(String(text).trim())}” from the briefing.`, `<p class="meta">It answers only from the ranked items, so it won't guess. Try: ${BRIEF_TRY.map(esc).join(" · ")}.</p>`);
}
