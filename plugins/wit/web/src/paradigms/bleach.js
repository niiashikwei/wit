// Bleach: the dashboard as a page of manga, cut open. Each view is one page of diagonal-cut panels:
// the headline is the splash, each key number a panel as wide and tall as it needs a look, drawn in a
// burst of "reiatsu" (spiritual pressure) whose rays calm when the number is good and flare when it is
// bad. A number is read by cutting it open (the Slash): a drag across its panel, or the real
// "Cut open: Why?" button that is its Why? control, splits the panel along the line and slides the halves
// apart onto its Why? in a speech bubble. Three Release states say how much is open and map onto the
// shell's own metric and details (so a link reopens the same page): Sealed (the overview), Shikai (the
// worst number cut open), Bankai (everything, and the real items as a chapter list). The ten views are
// numbered chapter tabs: a rail down the page edge on wide screens, a scrolling row on narrow ones.
// Original art and words only; the decorations (霊 spirit, 斬 cut, 解 release) are aria-hidden, every
// control carries its plain name, red means bad and is always beside a glyph and a word. Pure CSS and
// SVG: no canvas, no web font, no network. Reduced motion: the Slash just opens, no wipe, no pulse.
// The page bundle shares one scope: every top-level name here starts with `bl`, `BL_` or `bleach`.
import { esc } from "../format.js";
import { byId } from "../nav.js";
import { blBurstPath, blHash, blRaysPath, BL_PALETTE, BL_RELEASE, blNarration, blPanelLayout, blReleaseOf, blReleasePatch, blSlash } from "./bleach-art.js";
import { pathNum } from "./geometry.js";
import { matrixBands } from "./matrix.js";
import { BAND_WORD, cvFrameCss, cvFramed, pctText, SEVERITY, tallyOf } from "./shared.js";

/** A verdict's glyph, always beside its word: never a colour alone. */
export const BL_MARK = { good: "✓", warn: "!", bad: "✕", unknown: "○" };
const BL_WORD = { ...BAND_WORD, unknown: "Not judged" };
const BL_TALLY = { bad: "bad", warn: (n) => (n === 1 ? "needs a look" : "need a look"), good: "good", unknown: "not judged" };

// ---------- what the page remembers ----------
/**
 * The page's hooks (set by mount), each Bankai's items (keyed by scope, view and metric) and the release
 * each view was last drawn in (so entering Bankai reads the items afresh).
 * @type {{ page: any, wire: Map<string, any>, release: Map<string, string> }}
 */
export const blWorld = { page: null, wire: new Map(), release: new Map() };
/** Forgets everything (a new page, or a test). */
export function blReset() {
  blWorld.page = null;
  blWorld.wire.clear();
  blWorld.release.clear();
}
/** The scope an item list belongs to: project, range, product, branch and session. */
const blScopeKey = (s) => [s.project, s.range, s.product, s.branch, s.session].map((x) => x ?? "").join("|");

/**
 * A chapter list's items: the cached entry for this view, metric and scope, or a new one that starts
 * loading through `load` (ctx.items). When it settles the page is drawn again (page.rerender). No loader
 * (not connected) is an error at once.
 */
export function blWireEntry(view, metric, load) {
  const key = `${blScopeKey(blWorld.page?.state() ?? {})}|${view}|${metric ?? ""}`;
  const have = blWorld.wire.get(key);
  if (have) return have;
  if (typeof load !== "function") {
    const e = { status: "error", error: "Wit isn't connected." };
    blWorld.wire.set(key, e);
    return e;
  }
  const entry = { status: "loading" };
  blWorld.wire.set(key, entry);
  const done = (patch) => { Object.assign(entry, patch); blWorld.page?.rerender(); };
  Promise.resolve().then(() => load(view, metric)).then((list) => done({ status: "ok", list }), (err) => done({ status: "error", error: String(err?.message ?? err) }));
  return entry;
}
/** Forgets every chapter list, so the next Bankai reads the items afresh. */
export const blWireForget = () => blWorld.wire.clear();

// ---------- the key numbers as panels ----------
const blPad = (n) => String(n).padStart(2, "0");

/** The burst behind a number: an SVG drawn by a seeded pure function, stretched to the number's own box. */
function blBurst(k) {
  const shape = { band: k.verdict, seed: blHash(k.id), rx: 84, ry: 48 };
  const rays = blRaysPath(shape);
  return `<svg class="bl-burst" viewBox="-110 -64 220 128" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path d="${blBurstPath(shape)}"/>${rays ? `<path class="bl-rays" d="${rays}"/>` : ""}</svg>`;
}

/** A trend as Classic marks it: the arrow, its words for screen readers and a title. */
const blTrend = (t) => (t ? `<span class="trend t-${t.status}" title="${esc(`Trend: ${t.dir} ${pctText(t.pct)}`)}"><span aria-hidden="true">${t.arrow}</span><span class="sr">${esc(`trend ${t.dir} ${pctText(t.pct)}`)}</span></span>` : "");

/**
 * One key number as a panel: its burst, label, value and trend, its verdict in a glyph and a word, and
 * the one Why? control (the "Cut open" button, aria-expanded like Classic's) with its ⓘ. `slot` is its
 * place in the layout; `i` its order (for staggering the pulse); `below` how many rows an open bubble
 * pushed it down.
 */
export function blPanel(k, slot, i, below) {
  const band = k.value == null ? "No data yet" : BL_WORD[k.verdict];
  return `<div class="bl-panel bl-t${slot.tier} bl-v-${k.verdict}${k.open ? " bl-open" : ""}" data-bl-metric="${esc(k.id)}" style="--bl-col:${slot.col};--bl-span:${slot.span};--bl-row:${slot.row + 1 + below};--bl-i:${i}"><div class="num s-${k.verdict}${k.open ? " open" : ""} bl-num" data-metric="${esc(k.id)}" id="m-${esc(k.id.replace(/\./g, "-"))}"><button type="button" class="num-main bl-main" data-act="why" data-metric="${esc(k.id)}" aria-expanded="${!!k.open}" aria-controls="why-panel"><span class="num-label">${esc(k.label)}</span><span class="bl-vwrap">${blBurst(k)}<span class="num-val">${esc(k.display)}${blTrend(k.trend)}</span></span><span class="num-band"><span aria-hidden="true">${BL_MARK[k.verdict]}</span> ${band}</span><span class="bl-cut"><span aria-hidden="true">斬</span> ${k.open ? "Close the cut: Why?" : "Cut open: Why?"}</span></button><button type="button" class="info" data-act="info" data-metric="${esc(k.id)}" aria-haspopup="dialog" aria-label="${esc(`What is ${k.label}?`)}">ⓘ</button><p class="bl-sure">${k.value == null ? "No data in this range yet." : "Measured from this range's data."}</p></div></div>`;
}

/** The key number that needs a look most (the first of the worst): what Shikai opens. */
const blWorst = (nums) => nums.reduce((w, k) => (SEVERITY[k.verdict] > SEVERITY[w.verdict] ? k : w), nums[0]).id;

// ---------- a cut-open number ----------
/** The facts of an open number: its value and verdict (glyph and word), trend, definition, bands and how sure the reading is. */
export function blFacts(m, def, id, view) {
  const k = m.keyNumbers.find((n) => n.id === id) ?? null;
  const v = k?.verdict ?? "unknown";
  const verdict = k ? BL_WORD[v] : "Not a key number of this view";
  const t = k?.trend;
  const trend = !t ? "No trend: too few points in this range" : t.dir === "flat" ? "Flat over the range" : `${t.dir === "up" ? "Rising" : "Falling"} ${pctText(t.pct)} over the range`;
  const sure = k?.value == null ? "No data yet in this range, so there is nothing to be sure of." : "Measured from this range's data. No interval is computed for this number; read it against its bands.";
  return `<section class="bl-facts" aria-labelledby="bl-facts-h-${esc(view)}"><h3 id="bl-facts-h-${esc(view)}">Cut open: ${esc(def.name)}</h3><dl class="bl-dl"><div><dt>Now</dt><dd><b class="bl-big">${esc(k?.display ?? "–")}</b> <span class="bl-verdict bl-vd-${v}"><span aria-hidden="true">${BL_MARK[v]}</span> ${esc(verdict)}</span></dd></div><div><dt>Trend</dt><dd>${esc(trend)}</dd></div><div><dt>What it is</dt><dd>${esc(def.definition)}</dd></div><div><dt>Bands</dt><dd>${esc(matrixBands(def))}</dd></div><div><dt>How sure</dt><dd>${esc(sure)}</dd></div></dl></section>`;
}

// ---------- the release control ----------
/** The three releases as a radiogroup: the themed name, its plain one beside it, only the checked one a tab stop. */
function blReleaseControl(view, release) {
  const radios = BL_RELEASE.map((r) => `<button type="button" role="radio" id="bl-rel-${esc(view)}-${r.id}" class="bl-rel" data-bl-release="${r.id}" aria-checked="${r.id === release}" tabindex="${r.id === release ? 0 : -1}" title="${esc(r.hint)}"><span class="bl-rel-n">${r.name}</span><span class="bl-rel-p">${r.plain}</span></button>`).join("");
  const hint = BL_RELEASE.find((r) => r.id === release).hint;
  return `<div class="bl-rel-wrap"><p class="bl-rel-h" id="bl-rel-h-${esc(view)}"><span aria-hidden="true">解</span> Release</p><div class="bl-release" role="radiogroup" aria-labelledby="bl-rel-h-${esc(view)}">${radios}</div><p class="bl-rel-hint meta">${hint}</p></div>`;
}

// ---------- Bankai: the chapter list ----------
/**
 * The items behind the numbers as a chapter list: each row a numbered chapter (its first cell the
 * title, the rest as labelled facts, a reason and an Open link when it has them). Loading, error
 * (not connected, or an exported snapshot) and empty say so. Cells are plain text from Wit, escaped here.
 */
export function blChapterList(view, entry) {
  const v = esc(view);
  const head = (t) => `<h2 id="bl-ch-h-${v}"><span aria-hidden="true">解</span> ${t}</h2>`;
  if (entry.status === "loading") return `<section class="bl-chapters" aria-busy="true" aria-labelledby="bl-ch-h-${v}">${head("Chapter list")}<p class="bl-st" role="status">Reading the items behind these numbers…</p></section>`;
  if (entry.status === "error") return `<section class="bl-chapters bl-err" aria-labelledby="bl-ch-h-${v}">${head("Chapter list")}<p class="bl-st" role="status">The items are read live from Wit on your machine, and this page can't reach it (an exported snapshot, or Wit isn't running), so there are none to show here.</p><p class="meta">${esc(entry.error)}</p><button type="button" class="btn" id="bl-retry-${v}" data-bl-retry>Try again</button></section>`;
  const list = entry.list;
  if (!list.rows.length) return `<section class="bl-chapters" aria-labelledby="bl-ch-h-${v}">${head(esc(list.title || "Chapter list"))}<p class="bl-st" role="status">Nothing here in this range: no ${esc((list.title || "items").toLowerCase())} to list.</p></section>`;
  const n = list.rows.length;
  const rows = list.rows.map((r, i) => {
    const facts = list.columns.slice(1).map((c, j) => `<div><dt>${esc(c)}</dt><dd>${esc(r.cells[j + 1] ?? "")}</dd></div>`).join("");
    return `<li class="bl-ch"><span class="bl-ch-n" aria-hidden="true">${blPad(i + 1)}</span><div class="bl-ch-b"><p class="bl-ch-t">${esc(r.cells[0] ?? "")}</p><dl class="bl-ch-dl">${facts}</dl>${r.why ? `<p class="meta bl-ch-why">${esc(r.why)}</p>` : ""}${r.href ? `<a class="bl-ch-open" href="${esc(r.href)}">Open <span class="sr">${esc(r.cells[0] ?? "")}</span></a>` : ""}</div></li>`;
  }).join("");
  return `<section class="bl-chapters" aria-labelledby="bl-ch-h-${v}">${head(`Chapter list: ${esc(list.title)}`)}<p class="meta">${n} ${n === 1 ? "item" : "items"}${list.more ? `, ${list.more} more not listed` : ""}. Each is a chapter: open it in its own view.</p><ol class="bl-chap">${rows}</ol></section>`;
}

// ---------- the view ----------
/** The key numbers counted by verdict, in words: "1 bad · 2 need a look". */
const blTally = (nums) => tallyOf(nums.map((k) => k.verdict), BL_TALLY).map(([, t]) => t).join(" · ");

/** A view as a manga page, or null (Classic's) for the Glossary, while the numbers are loading, or with no key numbers. */
function blPresent(view, m, ctx) {
  if (view === "glossary" || m.loading || !m.keyNumbers.length) return null;
  const metric = m.why.metric;
  const release = blReleaseOf({ metric, details: m.details.open });
  const nums = m.keyNumbers;
  const lay = blPanelLayout(nums.map((k) => k.verdict));
  const openAt = nums.findIndex((k) => k.id === metric);
  const openRow = openAt < 0 ? -1 : lay[openAt].row;
  const rows = lay[lay.length - 1].row + 1;
  let bubble = "";
  if (metric) {
    const def = byId(ctx.defs, metric);
    const o = lay[openAt];
    const row = openAt < 0 ? rows : openRow + 1;
    const tail = openAt < 0 ? 50 : ((o.col - 1 + o.span / 2) / 12) * 100;
    bubble = `<div class="bl-bubble" data-bl-for="${esc(metric)}" style="--bl-row:${row + 1};--bl-tail:${pathNum(tail)}%">${blFacts(m, def, metric, view)}${m.why.html}</div>`;
  }
  const panels = nums.map((k, i) => blPanel(k, lay[i], i, openAt >= 0 && lay[i].row > openRow ? 1 : 0) + (i === openAt ? bubble : "")).join("") + (metric && openAt < 0 ? bubble : "");
  if (release === "bankai" && blWorld.release.get(view) !== "bankai") blWireForget();
  blWorld.release.set(view, release);
  const chapters = release === "bankai" ? blChapterList(view, blWireEntry(view, metric ?? null, ctx.items)) : "";
  const gauge = nums.map((k) => `<span class="bl-seg s-${k.verdict}"></span>`).join("");
  const coach = m.coachLine ? `<p class="coach-line"><a href="#coach">${esc(m.coachLine)}</a></p>` : "";
  const open = m.details.open;
  const details = m.details.toggle ? `<button type="button" class="btn bl-details" data-act="details" aria-expanded="${open}" aria-controls="det-${esc(view)}">${open ? "Hide details" : "Show details"}</button>` : "";
  return `<div class="bl bl-r-${release}" data-bl-view="${esc(view)}" data-bl-state="${release}" data-bl-metric="${esc(metric ?? "")}" data-bl-worst="${esc(blWorst(nums))}"><header class="bl-splash"><span class="bl-kanji" aria-hidden="true">霊</span>${m.lens}<p class="headline" aria-live="polite">${esc(m.headline)}</p>${coach}<div class="bl-gauge" aria-hidden="true">${gauge}</div><p class="bl-pressure"><b>Pressure</b> ${blTally(nums)}</p></header><p class="bl-narration">${esc(blNarration(nums))}</p>${blReleaseControl(view, release)}<div class="bl-panels" role="group" aria-label="Key numbers">${panels}</div>${m.extraHtml ? `<div class="bl-notes">${cvFramed("bleach", m)}</div>` : ""}${chapters}${details}</div>`;
}

// ---------- the tabs ----------
/** The ten views as numbered chapter tabs (the shell's ids and roles; the number is decoration). */
export const blNav = (views) => views.map((v, i) => `<a href="#${v.key}" role="tab" id="tab-${v.key}" data-view="${v.key}" aria-controls="panel-${v.key}" class="bl-tab"><span class="bl-tab-n" aria-hidden="true">${blPad(i + 1)}</span><span class="bl-tab-l">${esc(v.label)}</span></a>`).join("");

// ---------- the wiring (mount) ----------
const BL_FLY = { duration: 520, easing: "cubic-bezier(.5,0,.2,1)", fill: "forwards" };
/** How far each half of a cut panel slides apart, in pixels. */
const BL_APART = 26;
const BL_ARROWS = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"];

/**
 * The page's wiring while Bleach is the design: the Release radios (click, arrows, Home, End) go to the
 * URL state; Escape closes the number that is cut open; the rail's tabs also walk by up and down; a
 * pointer drag across a panel draws the slash as you go and, on a real cut, opens (or closes) that
 * number through the page's own go() and swallows the click that follows. After each draw it compares
 * the view and the open number with the last: a new view wipes the page diagonally, a newly opened
 * number splits its panel along the cut (a drag's own line, else the diagonal) and brings its bubble
 * in; a live re-render of the same does nothing, and under reduced motion nothing plays (it just
 * opens). The pulse stills in a hidden tab. Returns the dispose that removes every listener, the
 * observer and any overlay still playing.
 */
export function blMount(doc, win, page) {
  blWorld.page = page;
  const root = doc.documentElement;
  const main = doc.getElementById("main") ?? doc.body;
  const motion = () => !win.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const overlays = new Set();
  let last = null;
  let drag = null;
  let swallow = false;
  let cut = null;

  /** Puts an overlay in `host`; it takes itself away when `anim` has finished. */
  const play = (el, host, keyframes, opts) => {
    el.setAttribute("aria-hidden", "true");
    host.appendChild(el);
    overlays.add(el);
    el.animate(keyframes, opts).onfinish = () => { el.remove(); overlays.delete(el); };
  };
  const make = (tag, cls) => {
    const el = doc.createElement(tag);
    el.className = cls;
    return el;
  };
  const line = (el, from, to, len, angle) => {
    Object.assign(el.style, { left: `${pathNum(from.x)}px`, top: `${pathNum(from.y)}px`, width: `${pathNum(len)}px`, transform: `rotate(${pathNum(angle)}deg)` });
  };

  const release = (btn) => {
    const worst = btn.closest(".bl").dataset.blWorst;
    page.go(blReleasePatch(btn.dataset.blRelease, { metric: page.state().metric ?? null, worst }));
  };
  const onClick = (e) => {
    if (swallow) {
      swallow = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const rel = e.target.closest("[data-bl-release]");
    if (rel) return release(rel);
    if (e.target.closest("[data-bl-retry]")) {
      blWireForget();
      page.rerender();
    }
  };
  const onKey = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    const radio = t.closest("[data-bl-release]");
    if (radio && BL_ARROWS.includes(e.key)) {
      const radios = [...radio.closest(".bl").querySelectorAll("[data-bl-release]")];
      const at = radios.indexOf(radio);
      const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
      const j = e.key === "Home" ? 0 : e.key === "End" ? radios.length - 1 : (at + step + radios.length) % radios.length;
      e.preventDefault();
      radios[j].focus();
      return release(radios[j]);
    }
    const tab = t.closest(".bl-tab");
    if (tab && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      const tabs = [...doc.querySelectorAll(".bl-tab")];
      const j = (tabs.indexOf(tab) + (e.key === "ArrowDown" ? 1 : -1) + tabs.length) % tabs.length;
      e.preventDefault();
      tabs[j].focus();
      return tabs[j].click();
    }
    const open = doc.querySelector(".bl")?.dataset.blMetric;
    if (e.key !== "Escape" || !open || /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) || doc.getElementById("pop-wrap")?.hidden === false) return;
    e.preventDefault();
    page.go({ metric: null });
  };

  const onDown = (e) => {
    const panel = e.target.closest(".bl-panel");
    if (!panel || e.button !== 0 || e.target.closest(".info")) return;
    const r = panel.getBoundingClientRect();
    drag = { panel, host: panel.querySelector(".num"), r, from: { x: e.clientX - r.left, y: e.clientY - r.top }, trace: null };
  };
  const onMove = (e) => {
    if (!drag) return;
    const to = { x: e.clientX - drag.r.left, y: e.clientY - drag.r.top };
    const dx = to.x - drag.from.x;
    const dy = to.y - drag.from.y;
    if (Math.hypot(dx, dy) < 8) return;
    if (!drag.trace) {
      drag.trace = make("span", "bl-trace");
      drag.trace.setAttribute("aria-hidden", "true");
      drag.host.appendChild(drag.trace);
    }
    line(drag.trace, drag.from, to, Math.hypot(dx, dy), (Math.atan2(dy, dx) * 180) / Math.PI);
  };
  const onCancel = () => {
    drag?.trace?.remove();
    drag = null;
  };
  const onUp = (e) => {
    if (!drag) return;
    const d = drag;
    onCancel();
    const s = blSlash({ w: d.r.width, h: d.r.height }, d.from, { x: e.clientX - d.r.left, y: e.clientY - d.r.top });
    if (!s) return;
    const metric = d.panel.dataset.blMetric;
    swallow = true;
    win.setTimeout(() => { swallow = false; }, 0);
    cut = { metric, slash: s };
    page.go({ metric: page.state().metric === metric ? null : metric });
  };

  /** The open number's panel splits along the cut: two halves slide apart and away, the slash flashes. */
  const split = (sc, metric) => {
    const panel = [...sc.querySelectorAll(".bl-panel")].find((p) => p.dataset.blMetric === metric);
    sc.querySelector(".bl-bubble").animate([{ opacity: 0, transform: "translateY(-10px)" }, { opacity: 1, transform: "none" }], { duration: 420, delay: 200, fill: "backwards" });
    if (!panel) return;
    const r = panel.getBoundingClientRect();
    const s = cut?.metric === metric ? cut.slash : blSlash({ w: r.width, h: r.height }, { x: r.width, y: 0 }, { x: 0, y: r.height });
    if (!s) return;
    const host = panel.querySelector(".num");
    s.halves.forEach((clip, i) => {
      const half = make("div", "bl-half");
      half.style.clipPath = clip;
      const d = i ? 1 : -1;
      play(half, host, [{ transform: "none", opacity: 1 }, { transform: `translate(${pathNum(s.normal.x * BL_APART * d)}px,${pathNum(s.normal.y * BL_APART * d)}px)`, opacity: 0 }], BL_FLY);
    });
    const slash = make("span", "bl-slash");
    line(slash, s.a, s.b, Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y), s.angle);
    play(slash, host, [{ opacity: 1, clipPath: "inset(0 100% 0 0)" }, { opacity: 1, clipPath: "inset(0 0 0 0)", offset: 0.3 }, { opacity: 0, clipPath: "inset(0 0 0 0)" }], { duration: 620, easing: "ease-out", fill: "forwards" });
  };
  /** A band of ink sweeps diagonally across the page. */
  const wipe = () => play(make("div", "bl-wipe"), doc.body, [{ clipPath: "polygon(-35% 0,-5% 0,-25% 100%,-55% 100%)" }, { clipPath: "polygon(105% 0,135% 0,115% 100%,85% 100%)" }], { duration: 460, easing: "cubic-bezier(.6,0,.3,1)" });

  const sync = () => {
    const sc = doc.querySelector(".bl");
    if (!sc) return;
    const view = sc.dataset.blView;
    const metric = sc.dataset.blMetric;
    if (last && motion()) {
      if (last.view !== view) wipe();
      else if (metric && metric !== last.metric) split(sc, metric);
    }
    cut = null;
    last = { view, metric };
  };
  const onVisible = () => (doc.hidden ? root.classList.add("bl-still") : root.classList.remove("bl-still"));

  const obs = new win.MutationObserver(sync);
  obs.observe(main, { childList: true, subtree: true });
  onVisible();
  sync();
  const listeners = [["click", onClick, true], ["keydown", onKey, false], ["pointerdown", onDown, false], ["pointermove", onMove, false], ["pointerup", onUp, false], ["pointercancel", onCancel, false], ["visibilitychange", onVisible, false]];
  for (const [k, f, o] of listeners) doc.addEventListener(k, f, o);
  return () => {
    for (const [k, f, o] of listeners) doc.removeEventListener(k, f, o);
    obs.disconnect();
    for (const el of overlays) el.remove();
    overlays.clear();
    root.classList.remove("bl-still");
    blWorld.page = null;
    drag = null;
  };
}

// ---------- tokens ----------
const BL_SERIF = '"Hiragino Mincho ProN", "Yu Mincho", "Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, "Times New Roman", serif';
const BL_SANS = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const BL_MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

/** One theme's tokens from its palette: the shell's own variables (so Classic's details wear the page too) and bl-* ones. */
const blTokensOf = (t, shadow) => ({
  "--bg": t.paper, "--surface": t.panel, "--ink": t.ink, "--ink-2": t.ink2, "--muted": t.muted, "--line": t.line,
  "--new": t.ink, "--new-bg": t.paper2, "--ok": t.ink2, "--ok-bg": t.paper2, "--part": t.ink2, "--part-bg": t.paper2,
  "--s1": t.ink2, "--miss": t.redText, "--miss-bg": t.redWash, "--run": t.ink2, "--run-bg": t.paper2, "--code-bg": t.paper2,
  "--shadow": `6px 6px 0 ${t.ink}`,
  "--display": BL_SERIF, "--body": BL_SANS, "--mono": BL_MONO,
  "--bl-red": t.red, "--bl-red-text": t.redText, "--bl-wash": t.redWash, "--bl-on-red": t.onRed, "--bl-dot": shadow,
});
const blTokens = {
  light: blTokensOf(BL_PALETTE.light, "rgba(21,17,14,.11)"),
  dark: blTokensOf(BL_PALETTE.dark, "rgba(243,236,221,.12)"),
};

// ---------- CSS ----------
const BL_S = ':root[data-paradigm="bleach"]';
/** One rule with every selector in the list scoped to the bleach paradigm. */
const blRule = (sels, body) => `${sels.split(",").map((s) => `${BL_S} ${s.trim()}`).join(",")}{${body}}`;
const blMedia = (q, rules) => `@media ${q}{${rules.join("")}}`;
/** The page's edge: ink, drawn after the shape's own clip by the drop-shadow filters (so it follows a diagonal). */
const BL_EDGE = "drop-shadow(3px 0 0 var(--bl-edge)) drop-shadow(-3px 0 0 var(--bl-edge)) drop-shadow(0 3px 0 var(--bl-edge)) drop-shadow(0 -3px 0 var(--bl-edge)) drop-shadow(6px 6px 0 var(--bl-edge))";
/** Halftone: dots from a radial gradient. */
const BL_DOTS = "radial-gradient(circle,var(--bl-dot) 1.1px,transparent 1.7px)";

const blCss = [
  // The page: warm paper, a halftone that fades out below the header, an ink rule under it.
  blRule("body", `background:linear-gradient(180deg,transparent 0,var(--bg) 460px),${BL_DOTS} 0 0/10px 10px,var(--bg)`),
  blRule(".top", "background:var(--bg);border-bottom:4px solid var(--ink)"),
  blRule(".brand", "font:900 italic 22px var(--display);letter-spacing:-.02em"),
  blRule(".btn,.cmdk,.theme,.scopebar select", "border:2px solid var(--ink);border-radius:0"),
  blRule(".btn", "font-weight:700"),
  blRule("#tab-title", "font:900 italic clamp(34px,5.4vw,60px)/1 var(--display);letter-spacing:-.03em"),
  blRule("#tab-title::after", "content:\"\";display:block;width:min(240px,60%);height:10px;margin-top:10px;background:var(--ink);clip-path:polygon(0 0,100% 0,calc(100% - 14px) 100%,0 100%)"),
  blRule(".lede", "font-style:italic;font-family:var(--display)"),
  blRule(".details", "border-top:4px double var(--ink)"),
  blRule(".panel,.tbl,.ltbl,.top-imps,.dcard,.focus,.pr-card,.it-group", "border-radius:0;border:2px solid var(--ink)"),
  // The chapter tabs: numbered tags in a row (a scrolling one when narrow).
  blRule("#tabbar", "gap:0"),
  blRule(".bl-tab", "display:flex;align-items:baseline;gap:8px;padding:10px 16px 9px 12px;color:var(--muted);font:700 13.5px var(--body);text-decoration:none;white-space:nowrap;border-bottom:3px solid transparent"),
  blRule(".bl-tab-n", "font:900 italic 13px var(--display);color:var(--ink)"),
  blRule(".bl-tab:hover", "color:var(--ink);background:var(--code-bg)"),
  blRule('.bl-tab[aria-selected="true"]', "background:var(--ink);color:var(--bg);clip-path:polygon(0 0,100% 0,calc(100% - 12px) 100%,0 100%)"),
  blRule('.bl-tab[aria-selected="true"] .bl-tab-n', "color:var(--bg)"),
  blRule(".bl-tab:focus-visible", "outline:2px solid var(--ink);outline-offset:-5px"),
  blRule('.bl-tab[aria-selected="true"]:focus-visible', "outline-color:var(--bg)"),

  // The page: a splash, a caption, the release control, the panels.
  blRule(".bl", "display:flex;flex-direction:column;gap:22px;min-width:0;position:relative"),
  blRule(".bl-splash", `position:relative;isolation:isolate;overflow:hidden;display:flex;flex-direction:column;gap:12px;padding:28px 32px 44px;background:var(--ink);color:var(--bg);clip-path:polygon(0 0,100% 0,100% calc(100% - 34px),calc(100% - 96px) 100%,0 100%)`),
  blRule(".bl-splash::before", "content:\"\";position:absolute;inset:0;z-index:-1;pointer-events:none;background:repeating-conic-gradient(from 0deg at 84% 42%,color-mix(in srgb,var(--bg) 16%,transparent) 0 1.4deg,transparent 1.4deg 6deg);-webkit-mask-image:linear-gradient(90deg,transparent 38%,#000 86%);mask-image:linear-gradient(90deg,transparent 38%,#000 86%)"),
  blRule(".bl-splash p,.bl-splash a,.bl-splash b", "color:var(--bg)"),
  blRule(".bl-splash .headline", "max-width:30ch;font:900 clamp(24px,3.1vw,36px)/1.16 var(--display);letter-spacing:-.01em;text-wrap:balance"),
  blRule(".bl-splash .coach-line a", "font-size:14.5px;text-underline-offset:3px"),
  blRule(".bl-splash .note", "margin:0;font-size:13.5px"),
  blRule(".bl-kanji", "position:absolute;right:4%;top:50%;translate:0 -50%;z-index:-1;pointer-events:none;user-select:none;font:900 clamp(110px,17vw,210px)/1 var(--display);color:color-mix(in srgb,var(--bg) 22%,transparent)"),
  blRule(".bl-gauge", "display:flex;gap:4px;height:10px;width:min(100%,420px);margin-top:6px"),
  blRule(".bl-seg", "flex:1;clip-path:polygon(6px 0,100% 0,calc(100% - 6px) 100%,0 100%);background:color-mix(in srgb,var(--bg) 40%,transparent)"),
  blRule(".bl-seg.s-good", "background:var(--bg)"),
  blRule(".bl-seg.s-warn", "background:repeating-linear-gradient(115deg,var(--bg) 0 3px,transparent 3px 6px)"),
  blRule(".bl-seg.s-bad", "background:var(--bl-red)"),
  blRule(".bl-seg.s-unknown", "background:radial-gradient(circle,var(--bg) 1.2px,transparent 1.7px) 0 0/5px 5px"),
  blRule(".bl-pressure", "margin:0;font:600 14.5px var(--body)"),
  blRule(".bl-pressure b", "margin-right:8px;font-size:11.5px;letter-spacing:.14em;text-transform:uppercase"),
  blRule(".bl-narration", "align-self:flex-start;max-width:min(64ch,92%);margin:-34px 0 0 28px;padding:11px 16px;position:relative;z-index:2;background:var(--surface);border:3px solid var(--ink);box-shadow:6px 6px 0 var(--ink);font:italic 600 15.5px/1.4 var(--display)"),

  // The release control: three slanted tags in a row; the checked one is ink.
  blRule(".bl-rel-wrap", "display:flex;flex-wrap:wrap;align-items:center;gap:6px 18px"),
  blRule(".bl-rel-h", "margin:0;font:900 italic 19px var(--display)"),
  blRule(".bl-release", "display:flex;padding-left:8px;filter:drop-shadow(2px 0 0 var(--ink)) drop-shadow(-2px 0 0 var(--ink)) drop-shadow(0 2px 0 var(--ink)) drop-shadow(0 -2px 0 var(--ink))"),
  blRule(".bl-rel", "all:unset;box-sizing:border-box;cursor:pointer;display:flex;flex-direction:column;gap:1px;margin-left:-8px;padding:8px 30px 8px 28px;background:var(--surface);color:var(--ink);clip-path:polygon(14px 0,100% 0,calc(100% - 14px) 100%,0 100%)"),
  blRule(".bl-rel-n", "font:900 italic 17px/1.1 var(--display)"),
  blRule(".bl-rel-p", "font:600 12px var(--body)"),
  blRule(".bl-rel:hover", "background:var(--code-bg)"),
  blRule('.bl-rel[aria-checked="true"]', "background:var(--ink);color:var(--bg)"),
  blRule(".bl-rel:focus-visible", "outline:3px solid var(--bl-red);outline-offset:-7px"),
  blRule(".bl-rel-hint", "margin:0;flex-basis:100%"),

  // The panels: diagonal-cut, edged in ink (red when bad), sized by how much each needs a look.
  blRule(".bl-panels", "display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:18px 16px;min-width:0"),
  blRule(".bl-panel", "--bl-edge:var(--ink);--bl-cut:26px;position:relative;display:flex;min-width:0;min-height:var(--bl-h);filter:" + BL_EDGE + ";user-select:none;touch-action:pan-y"),
  blRule(".bl-t3", "--bl-h:216px"), blRule(".bl-t2", "--bl-h:186px"), blRule(".bl-t1,.bl-t0", "--bl-h:160px"),
  blRule(".bl-v-bad", "--bl-edge:var(--bl-red)"),
  blRule(".bl-num", "flex:1;position:relative;isolation:isolate;display:flex;flex-direction:column;min-width:0;background:var(--surface);border:0;border-radius:0;box-shadow:none;clip-path:polygon(var(--bl-cut) 0,100% 0,calc(100% - var(--bl-cut)) 100%,0 100%)"),
  blRule(".bl-num::after", `content:"";position:absolute;right:0;bottom:0;width:58%;height:62%;z-index:-1;pointer-events:none;background:${BL_DOTS} 0 0/8px 8px;-webkit-mask-image:linear-gradient(315deg,#000,transparent 72%);mask-image:linear-gradient(315deg,#000,transparent 72%)`),
  blRule(".bl-open .bl-num", "background:var(--code-bg)"),
  blRule(".bl-main", "all:unset;box-sizing:border-box;flex:1;display:flex;flex-direction:column;gap:6px;margin:0 var(--bl-cut);width:calc(100% - 2 * var(--bl-cut));padding:20px 8px 8px;cursor:pointer;position:relative"),
  blRule(".bl-main:focus-visible", "outline:3px solid var(--ink);outline-offset:-6px"),
  blRule(".bl-main .num-label,.bl-main .num-band,.bl-cut", "position:relative;z-index:2"),
  blRule(".bl-main .num-label", "font:700 13.5px var(--body);color:var(--muted)"),
  blRule(".bl-vwrap", "position:relative;isolation:isolate;align-self:flex-start;display:inline-block;margin:14px 18px 14px 6px;padding:10px 16px"),
  blRule(".bl-main .num-val", "font:900 clamp(30px,3.4vw,48px)/1 var(--display);letter-spacing:-.025em;font-variant-numeric:tabular-nums;gap:10px"),
  blRule(".bl-t3 .num-val", "font-size:clamp(38px,4.6vw,68px)"),
  blRule(".bl-t1 .num-val,.bl-t0 .num-val", "font-size:clamp(28px,2.8vw,40px)"),
  blRule(".bl-main .trend", "font-size:.4em;font-weight:700"),
  blRule(".bl-main .num-band", "font:800 13px var(--body);letter-spacing:.04em;text-transform:uppercase;color:var(--ink-2)"),
  blRule(".bl-v-bad .num-band", "color:var(--bl-red-text)"),
  blRule(".bl-cut", "align-self:flex-start;margin-top:6px;padding:4px 16px 4px 10px;background:var(--ink);color:var(--bg);font:800 11.5px var(--body);letter-spacing:.09em;text-transform:uppercase;clip-path:polygon(0 0,100% 0,calc(100% - 9px) 100%,0 100%)"),
  blRule(".bl-main:hover .bl-cut,.bl-open .bl-cut", "background:var(--bl-red);color:var(--bl-on-red)"),
  blRule(".bl-num .info", "position:absolute;top:8px;right:10px;z-index:2;border:2px solid var(--ink);background:var(--surface);color:var(--ink);border-radius:50%"),
  blRule(".bl-num .info:focus-visible", "outline:3px solid var(--ink);outline-offset:1px"),
  blRule(".bl-sure", "margin:0 var(--bl-cut) 12px;padding-left:8px;font-size:12px;color:var(--muted)"),

  // The reiatsu: a burst behind the value, stretched to its box and pulsing slowly (CSS only).
  blRule(".bl-burst", "position:absolute;left:50%;top:50%;width:190%;height:270%;translate:-50% -50%;overflow:visible;z-index:-1;pointer-events:none;transform-origin:center;animation:bl-pulse 5.2s ease-in-out infinite;animation-delay:calc(var(--bl-i) * -1.3s)"),
  blRule(".bl-burst path", "fill:var(--code-bg);stroke:var(--ink-2);stroke-width:1.5;vector-effect:non-scaling-stroke;stroke-linejoin:miter"),
  blRule(".bl-open .bl-burst path", "fill:var(--bg)"),
  blRule(".bl-v-bad .bl-burst", "animation-duration:2.6s"),
  blRule(".bl-v-bad .bl-burst path", "fill:var(--bl-wash);stroke:var(--bl-red);stroke-width:2"),
  blRule(".bl-burst .bl-rays", "fill:none;stroke:var(--ink-2);stroke-width:1.2;opacity:.6;stroke-linecap:round"),
  blRule(".bl-v-bad .bl-burst .bl-rays", "stroke:var(--bl-red);stroke-width:1.6;opacity:.85"),
  blRule(".bl-v-good .bl-burst", "animation-duration:7.5s;width:165%;height:210%"),
  blRule(".bl-v-unknown .bl-burst", "width:150%;height:200%"),
  blRule(".bl-v-unknown .bl-burst path", "fill:none;stroke:var(--muted);stroke-width:3;stroke-linecap:round"),
  `@keyframes bl-pulse{0%,100%{scale:1;opacity:.88}50%{scale:1.05;opacity:1}}`,
  `${BL_S}.bl-still .bl-burst{animation-play-state:paused}`,

  // The Slash: the live line, the halves, the flash, the page wipe.
  blRule(".bl-trace,.bl-slash", "position:absolute;z-index:4;height:5px;margin-top:-2px;background:var(--bl-red);transform-origin:0 50%;pointer-events:none"),
  blRule(".bl-half", `position:absolute;inset:0;z-index:3;pointer-events:none;background:${BL_DOTS} 0 0/8px 8px,var(--surface)`),
  blRule(".bl-wipe", "position:fixed;inset:0;z-index:60;pointer-events:none;background:var(--ink)"),

  // A cut-open number: its Why? in a speech bubble under its panel, the tail pointing up at it.
  blRule(".bl-bubble", "position:relative;grid-column:1/-1;margin:14px 0 4px;padding:20px 24px;background:var(--surface);border:3px solid var(--ink);border-radius:26px 26px 26px 6px;box-shadow:6px 6px 0 var(--ink);min-width:0"),
  blRule(".bl-bubble::before,.bl-bubble::after", "content:\"\";position:absolute;left:clamp(24px,var(--bl-tail),calc(100% - 60px));width:0;height:0;border:14px solid transparent;border-top:0"),
  blRule(".bl-bubble::before", "top:-17px;border-bottom:17px solid var(--ink);margin-left:-17px;border-left-width:17px;border-right-width:17px"),
  blRule(".bl-bubble::after", "top:-11px;border-bottom:14px solid var(--surface);margin-left:-14px"),
  blRule(".bl-bubble .why", "background:transparent;border:0;padding:0;margin-top:16px;border-top:2px dashed var(--line);padding-top:16px;border-radius:0"),
  blRule(".bl-bubble .why-head h2", "font:900 italic 22px var(--display)"),
  blRule(".bl-facts h3", "font:900 italic 23px var(--display)"),
  blRule(".bl-dl", "display:grid;gap:8px;margin:12px 0 0"),
  blRule(".bl-dl > div", "display:grid;grid-template-columns:7.5em 1fr;gap:12px"),
  blRule(".bl-dl dt", "font:800 11.5px var(--body);letter-spacing:.1em;text-transform:uppercase;color:var(--muted)"),
  blRule(".bl-dl dd", "margin:0;min-width:0;overflow-wrap:anywhere"),
  blRule(".bl-big", "font:900 30px/1 var(--display)"),
  blRule(".bl-vd-bad", "color:var(--bl-red-text);font-weight:800"),
  blRule(".wrap a", "color:var(--ink-2)"),
  blRule(".bl-notes", "display:flex;flex-direction:column;gap:20px;min-width:0"),
  blRule(".bl-details", "align-self:flex-start"),

  // Bankai: the chapter list.
  blRule(".bl-chapters", "padding:20px 24px;background:var(--surface);border:3px solid var(--ink);box-shadow:6px 6px 0 var(--ink);min-width:0"),
  blRule(".bl-chapters h2", "font:900 italic 24px var(--display)"),
  blRule(".bl-chap", "list-style:none;margin:14px 0 0;padding:0"),
  blRule(".bl-ch", "display:grid;grid-template-columns:auto minmax(0,1fr);gap:16px;padding:14px 0;border-top:2px dashed var(--line)"),
  blRule(".bl-ch-n", "font:900 italic 28px/1 var(--display);min-width:1.6em"),
  blRule(".bl-ch-t", "margin:0 0 4px;font-weight:700;overflow-wrap:anywhere"),
  blRule(".bl-ch-dl", "display:flex;flex-wrap:wrap;gap:4px 22px;margin:0"),
  blRule(".bl-ch-dl > div", "display:flex;gap:6px;min-width:0"),
  blRule(".bl-ch-dl dt", "color:var(--muted);font-size:13px"),
  blRule(".bl-ch-dl dd", "margin:0;font-size:13.5px;overflow-wrap:anywhere"),
  blRule(".bl-ch-open", "display:inline-block;margin-top:6px;font-weight:700"),
  blRule(".bl-st", "margin:10px 0 0"),

  // Wide screens: the panels sit on the twelve-column grid, the bubble under the open one.
  blMedia("(min-width:861px)", [
    blRule(".bl-panel", "grid-column:var(--bl-col)/span var(--bl-span);grid-row:var(--bl-row)"),
    blRule(".bl-bubble", "grid-row:var(--bl-row)"),
  ]),
  // The chapter rail, down the page edge.
  blMedia("(min-width:1180px)", [
    blRule(".top nav", "position:fixed;left:14px;top:50%;transform:translateY(-50%);z-index:19;width:164px;max-height:calc(100vh - 220px);overflow-y:auto;background:var(--bg);border:3px solid var(--ink);box-shadow:6px 6px 0 var(--ink);padding:6px 0"),
    blRule("#tabbar", "flex-direction:column;overflow:visible"),
    blRule(".bl-tab", "border-bottom:0;padding:8px 12px 8px 12px"),
    blRule(".wrap,.top-in", "margin-left:max(200px,calc((100vw - 1180px) / 2));margin-right:auto;max-width:min(1180px,calc(100vw - 224px))"),
  ]),
  // Narrow: one column of panels, their slashes horizontal and parallel.
  blMedia("(max-width:860px)", [
    blRule(".bl-panels", "display:flex;flex-direction:column;gap:16px"),
    blRule(".bl-panel", "--bl-cut:0px;min-height:0"),
    blRule(".bl-num", "clip-path:polygon(0 16px,100% 0,100% calc(100% - 16px),0 100%)"),
    blRule(".bl-main", "margin:0 12px;width:calc(100% - 24px);padding:30px 6px 6px"),
    blRule(".bl-sure", "margin:0 12px 22px;padding-left:6px"),
    blRule(".bl-num .info", "top:22px;right:14px"),
    blRule(".bl-splash", "padding:22px 20px 40px;clip-path:polygon(0 0,100% 0,100% calc(100% - 22px),0 100%)"),
    blRule(".bl-narration", "margin:-30px 0 0 10px;max-width:calc(100% - 22px)"),
    blRule(".bl-bubble", "margin:6px 0 4px;padding:18px 16px"),
    blRule(".bl-bubble::before,.bl-bubble::after", "left:clamp(24px,18%,64px)"),
    blRule(".bl-dl > div", "grid-template-columns:1fr;gap:2px"),
    blRule(".bl-rel", "padding:8px 22px 8px 20px"),
    blRule(".bl-chapters", "padding:16px"),
  ]),
  blMedia("(max-width:640px)", [
    blRule(".bl-kanji", "right:-2%;opacity:.7"),
    blRule(".bl-main .num-val", "font-size:clamp(28px,9vw,38px)"),
    blRule(".bl-rel-p", "font-size:11px"),
    blRule("#ranges button", "padding:5px 6px;font-size:12px;white-space:nowrap"),
  ]),
  // Reduced motion: nothing moves; the Slash just opens.
  `@media (prefers-reduced-motion: reduce){${blRule("*,*::before,*::after", "animation:none!important;transition:none!important")}}`,
].join("\n");

export const bleachParadigm = {
  id: "bleach",
  label: "Bleach",
  blurb: "Ink on white: a manga page cut into panels, one red slash, reiatsu in every number.",
  tokens: blTokens,
  // The Code view: the shared renderers in ink on paper, red only for a cycle.
  css: `${blCss}\n${cvFrameCss("bleach", { node: "var(--surface)", nodeInk: "var(--ink)", edge: "var(--ink-2)", cycle: "var(--bl-red-text)", heat: ["color-mix(in srgb,var(--ink) 4%,var(--surface))", "color-mix(in srgb,var(--ink) 12%,var(--surface))", "color-mix(in srgb,var(--ink) 22%,var(--surface))", "var(--bl-wash)", "color-mix(in srgb,var(--bl-red) 35%,var(--surface))"], none: "var(--code-bg)" }, [[".cv-node rect", "stroke:var(--ink);stroke-width:2"]])}`,
  nav: blNav,
  present: blPresent,
  mount: blMount,
};
