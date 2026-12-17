// Stormlight: the dashboard as a living scene. You carry a lantern across a dusk plain; each key
// number is a spren, a small living thing whose kind comes from its view (windspren for Flow,
// flamespren for Cost, painspren for a bad number…), as big as its need for a look, drifting calmly
// when good and agitated when bad, holding an infused sphere whose light says how sure and how fresh
// the number is. Only what is near the lantern is lit (at most twelve readable spren); the rest is fog,
// dimmed by colour and size, never hidden. You hold a spren (its real Why? button) to bring it to your
// hand, follow its bonds (stored relations only: related metrics, its home view, its actions, its
// items) to travel, open its sphere (Classic's details) and look inside (the real items as a ring of
// motes). The steps are the URL state, so links and Back work. A list mode shows the same spren as a
// plain list sorted by need, the default on narrow screens and under reduced motion. The ten views are
// a quiet rail of stones. Original art and words: spren, spheres, highstorms and Heralds are flavour
// labels beside plain names. Pure CSS and SVG on seeded parameters: no canvas, no web font, no network.
// The page bundle shares one scope: every top-level name here starts with `sl`, `SL_` or `storm`.
import { esc } from "../format.js";
import { byId } from "../nav.js";
import { clamp, pathNum } from "./geometry.js";
import { itemsSource } from "./items.js";
import { matrixBands } from "./matrix.js";
import { BAND_WORD, cvFrameCss, cvFramed, pctText, SEVERITY } from "./shared.js";
import {
  SL_BOX, SL_KIND_NAME, SL_PALETTE, SL_STEPS, slAltFor, slBack, slBonds, slDrift, slHash, slHint, slKind, slLayout, slLight, slLit,
  slModeFor, slNearest, slParseAlt, slShape, slSize, slSphere, slStepOf, slStepPatch, slWall, slWhere,
} from "./stormlight-art.js";

/** A verdict's glyph, always beside its word: never a colour alone. */
export const SL_MARK = { good: "✓", warn: "!", bad: "✕", unknown: "○" };
const SL_WORD = { ...BAND_WORD, unknown: "Not judged" };
/** The most relatives and oaths standing beyond the key spren. */
const SL_KIN_MAX = 8;
const SL_OATH_MAX = 4;
/** Half-width and half-height on the plain (its own units) of a key spren with its words, a relative, an oath. */
const SL_R = { key: [84, 120], rel: [68, 60], oath: [64, 56] };
/** The most motes on the ring. */
const SL_RING_MAX = 12;

// ---------- what the page remembers ----------
/**
 * The page's hooks (set by mount), list or scene, whether the reading guide is open, where the lantern
 * stands (null: by the key spren), whether the page's numbers are stale, each ring's items (keyed by
 * scope, view and metric) and the step each view was last drawn at (so entering the ring reads afresh).
 * @type {{ page: any, mode: string, guide: boolean, lantern: { x: number, y: number } | null, stale: boolean, wire: Map<string, any>, steps: Map<string, string> }}
 */
export const slWorld = { page: null, mode: "list", guide: false, lantern: null, stale: false, wire: new Map(), steps: new Map() };
/** Forgets everything (a new page, or a test). */
export function slReset() {
  Object.assign(slWorld, { page: null, mode: "list", guide: false, lantern: null, stale: false });
  slWorld.wire.clear();
  slWorld.steps.clear();
}
const slScopeKey = (s) => [s.project, s.range, s.product, s.branch, s.session].map((x) => x ?? "").join("|");

/**
 * A ring's items: the cached entry for this view, metric and scope, or a new one that starts loading
 * through `load` (ctx.items); when it settles the page is drawn again. No loader is an error at once.
 */
export function slWireEntry(view, metric, load) {
  const key = `${slScopeKey(slWorld.page?.state() ?? {})}|${view}|${metric ?? ""}`;
  const have = slWorld.wire.get(key);
  if (have) return have;
  if (typeof load !== "function") {
    const e = { status: "error", error: "Wit isn't connected." };
    slWorld.wire.set(key, e);
    return e;
  }
  const entry = { status: "loading" };
  slWorld.wire.set(key, entry);
  const done = (patch) => { Object.assign(entry, patch); slWorld.page?.rerender(); };
  Promise.resolve().then(() => load(view, metric)).then((list) => done({ status: "ok", list }), (err) => done({ status: "error", error: String(err?.message ?? err) }));
  return entry;
}

// ---------- spren ----------
/** A trend as Classic marks it: the arrow, its words for screen readers and a title. */
const slTrend = (t) => (t ? `<span class="trend t-${t.status}" title="${esc(`Trend: ${t.dir} ${pctText(t.pct)}`)}"><span aria-hidden="true">${t.arrow}</span><span class="sr">${esc(`trend ${t.dir} ${pctText(t.pct)}`)}</span></span>` : "");

/** A spren's drawing: its halo, its kind's ink and (for a number) its sphere lit to `glow` (0–3). Decoration only. */
function slBody(kind, id, r, glow) {
  const sphere = glow == null ? "" : `<circle class="sl-sphere sl-g${glow}" cx="0" cy="${pathNum(r * 0.15)}" r="${pathNum(r * 0.26)}"/>`;
  return `<span class="sl-body" aria-hidden="true"><svg viewBox="${-r * 1.6} ${-r * 1.6} ${r * 3.2} ${r * 3.2}" focusable="false"><circle class="sl-halo" r="${pathNum(r * 1.45)}"/><path class="sl-shape" d="${slShape(kind, slHash(id), r)}"/>${sphere}</svg></span>`;
}
/** Where a spren stands (a share of the plain), its size and its drift, as CSS variables. */
const slStyle = (p, r, d) => `--x:${pathNum((p.x / SL_BOX.w) * 100)}%;--y:${pathNum((p.y / SL_BOX.h) * 100)}%;--r:${r}px;--dx:${d.dx}px;--dy:${d.dy}px;--dur:${d.dur}s;--delay:${d.delay}s`;
const slAt = (p) => `data-sl-x="${p.x}" data-sl-y="${p.y}"`;

/**
 * One key number as a spren: its body, label, value and trend, its verdict in a glyph and a word, its
 * kind and its sphere in words, and the one Why? control (Hold) with its ⓘ.
 */
function slKey(k, p, light, view) {
  const kind = slKind(k.id, view, k.verdict);
  const r = slSize(k.verdict);
  const sphere = slSphere(k.certainty, !slWorld.stale);
  const band = k.value == null ? "No data yet" : SL_WORD[k.verdict];
  return `<li class="sl-spren sl-key sl-v-${k.verdict} sl-k-${kind} ${light}${k.open ? " sl-held" : ""}" data-sl-id="${esc(k.id)}" ${slAt(p)} style="${slStyle(p, r, slDrift(slHash(k.id), k.verdict))}"><div class="num s-${k.verdict}${k.open ? " open" : ""} sl-num" data-metric="${esc(k.id)}" id="m-${esc(k.id.replace(/\./g, "-"))}"><button type="button" class="num-main sl-main" data-act="why" data-metric="${esc(k.id)}" aria-expanded="${!!k.open}" aria-controls="why-panel">${slBody(kind, k.id, r, sphere.level)}<span class="num-label">${esc(k.label)}</span><span class="num-val">${esc(k.display)}${slTrend(k.trend)}</span><span class="num-band"><span aria-hidden="true">${SL_MARK[k.verdict]}</span> ${band}</span><span class="sl-meta"><span class="sl-flav">${SL_KIND_NAME[kind]}</span> · <span class="sl-sph">${sphere.word}</span></span><span class="sl-verb">${k.open ? "Let go: Why?" : "Hold: Why?"}</span></button><button type="button" class="info" data-act="info" data-metric="${esc(k.id)}" aria-haspopup="dialog" aria-label="${esc(`What is ${k.label}?`)}">ⓘ</button></div></li>`;
}

/** A spren beyond the view's numbers: a related metric, or an oath (an action for one of them), as a link that travels there. */
function slKin(x, p, light, defs, labels) {
  const still = slDrift(0, "unknown");
  if (x.oath) {
    return `<li class="sl-spren sl-rel sl-k-oath ${light}" data-sl-id="${esc(x.id)}" ${slAt(p)} style="${slStyle(p, 20, still)}"><a class="sl-go" href="#improvements?details=1" data-sl-go data-sl-view="improvements" data-sl-details="1">${slBody("oath", x.id, 20, null)}<span class="sl-name">${esc(`Action: ${x.oath.what}`)}</span><span class="sl-why">${esc(`an oath for ${labels.get(x.near)}`)}</span></a></li>`;
  }
  const d = byId(defs, x.id);
  const where = slWhere(x.id, defs);
  const kind = slKind(x.id, d.view, "unknown");
  return `<li class="sl-spren sl-rel sl-k-${kind} ${light}" data-sl-id="${esc(x.id)}" ${slAt(p)} style="${slStyle(p, 22, still)}"><a class="sl-go" href="#${where}?metric=${esc(x.id)}" data-sl-go data-sl-view="${where}" data-sl-to="${esc(x.id)}">${slBody(kind, x.id, 22, null)}<span class="sl-name">${esc(d.name)}</span><span class="sl-why">${esc(`related to ${labels.get(x.near)}`)}</span></a></li>`;
}

// ---------- the hand ----------
/** A bond as a link that travels there (keeping the scope through the page), or the ring for the items. */
function slBondItem(b, metric) {
  const name = esc(b.name);
  let link;
  if (b.kind === "items") link = `<button type="button" class="sl-bond" data-sl-step="inside">${name}</button>`;
  else if (b.kind === "action") link = `<a class="sl-bond" href="#improvements?details=1" data-sl-go data-sl-view="improvements" data-sl-details="1">${name}</a>`;
  else {
    const to = b.kind === "home" ? metric : b.to;
    link = `<a class="sl-bond" href="#${b.view}?metric=${esc(to)}" data-sl-go data-sl-view="${b.view}" data-sl-to="${esc(to)}">${name}</a>`;
  }
  return `<li><span class="sl-bond-k">${b.label}</span> ${link}</li>`;
}

/** The spren in your hand: its facts, its sphere, its bonds, the next step and Let go, then Classic's open Why?. */
function slHand(view, k, m, ctx, bonds, step) {
  const v = esc(view);
  const def = byId(ctx.defs, k.id);
  const t = k.trend;
  const trend = !t ? "No trend: too few points in this range" : t.dir === "flat" ? "Flat over the range" : `${t.dir === "up" ? "Rising" : "Falling"} ${pctText(t.pct)} over the range`;
  const facts = `<dl class="sl-facts"><div><dt>Now</dt><dd><b class="sl-big">${esc(k.display)}</b> <span class="sl-verdict sl-vd-${k.verdict}"><span aria-hidden="true">${SL_MARK[k.verdict]}</span> ${k.value == null ? "No data yet" : SL_WORD[k.verdict]}</span></dd></div><div><dt>Trend</dt><dd>${esc(trend)}</dd></div><div><dt>Sphere</dt><dd>${esc(slSphere(k.certainty, !slWorld.stale).word)}</dd></div><div><dt>What it is</dt><dd>${esc(def.definition)}</dd></div><div><dt>Bands</dt><dd>${esc(matrixBands(def))}</dd></div></dl>`;
  const list = `<ul>${bonds.map((b) => slBondItem(b, k.id)).join("")}</ul>`;
  const next = step === "hold" ? `<button type="button" class="sl-btn" id="sl-next-${v}" data-sl-step="open">Open the sphere: details</button>` : step === "open" ? `<button type="button" class="sl-btn" id="sl-next-${v}" data-sl-step="inside">Look inside: the items</button>` : "";
  return `<section class="sl-hand" aria-labelledby="sl-hand-h-${v}" data-sl-for="${esc(k.id)}"><h3 id="sl-hand-h-${v}"><span class="sl-flav">In your hand</span> ${esc(k.label)}</h3>${facts}<section class="sl-bonds" aria-labelledby="sl-bonds-h-${v}"><h4 id="sl-bonds-h-${v}">Bonds</h4>${list}</section><div class="sl-hand-acts">${next}<button type="button" class="sl-btn" id="sl-back-${v}" data-sl-back>Let go (Esc)</button></div>${m.why.html}</section>`;
}

// ---------- the ring ----------
/**
 * The items behind a number as a ring of motes: up to twelve, each opening its cells (the alt's row)
 * with its reason and a link to its view. Loading, error (not connected, or an exported snapshot) and
 * empty say so. Cells are plain text from Wit, escaped here.
 */
export function slRing(view, entry, row) {
  const v = esc(view);
  const head = (t) => `<h3 id="sl-ring-h-${v}">${t}</h3>`;
  if (entry.status === "loading") return `<section class="sl-ring" aria-busy="true" aria-labelledby="sl-ring-h-${v}">${head("Look inside")}<p class="sl-st" role="status">Reading the items behind this number…</p></section>`;
  if (entry.status === "error") return `<section class="sl-ring sl-err" aria-labelledby="sl-ring-h-${v}">${head("Look inside")}<p class="sl-st" role="status">The items are read live from Wit on your machine, and this page can't reach it (an exported snapshot, or Wit isn't running), so there are none to show here.</p><p class="meta">${esc(entry.error)}</p><button type="button" class="btn" id="sl-retry-${v}" data-sl-retry>Try again</button></section>`;
  const list = entry.list;
  if (!list.rows.length) return `<section class="sl-ring" aria-labelledby="sl-ring-h-${v}">${head(esc(list.title || "Look inside"))}<p class="sl-st" role="status">Nothing here in this range: no ${esc((list.title || "items").toLowerCase())} to list.</p></section>`;
  const n = list.rows.length;
  const shown = list.rows.slice(0, SL_RING_MAX);
  const motes = shown.map((r, i) => `<li class="sl-mote${i === row ? " sl-mote-open" : ""}" style="--a:${pathNum((i / shown.length) * 360 - 90)}deg"><button type="button" class="sl-mote-b" id="sl-mote-${v}-${i}" data-sl-row="${i}" aria-expanded="${i === row}"${i === row ? ` aria-controls="sl-row-${v}"` : ""}><span class="sl-mote-n" aria-hidden="true">${i + 1}</span><span class="sl-mote-t">${esc(r.cells[0] ?? "")}</span></button></li>`).join("");
  const open = row == null ? null : shown[row];
  const detail = open ? `<div class="sl-row" id="sl-row-${v}"><p class="sl-row-t">${esc(open.cells[0] ?? "")}</p><dl class="sl-row-dl">${list.columns.slice(1).map((c, j) => `<div><dt>${esc(c)}</dt><dd>${esc(open.cells[j + 1] ?? "")}</dd></div>`).join("")}</dl>${open.why ? `<p class="meta">${esc(open.why)}</p>` : ""}${open.href ? `<a class="sl-row-open" href="${esc(open.href)}">Open in its view<span class="sr"> ${esc(open.cells[0] ?? "")}</span></a>` : ""}</div>` : "";
  const more = n > SL_RING_MAX ? ` The ring holds the first ${SL_RING_MAX}, and ${n - SL_RING_MAX} more in the details.` : "";
  return `<section class="sl-ring" aria-labelledby="sl-ring-h-${v}">${head(`Look inside: ${esc(list.title)}`)}<p class="meta">${n} ${n === 1 ? "item" : "items"}${list.more ? `, ${list.more} more not listed` : ""}.${more}</p><ol class="sl-motes">${motes}</ol>${detail}</section>`;
}

// ---------- the view ----------
/** The three steps of the reading guide. */
const SL_GUIDE = [
  ["Notice.", "Each number is a spren: the bigger, the more it needs a look. Its word and glyph say its verdict; its sphere's light says how sure the number is."],
  ["Hold.", "Click a spren, or Tab to it and press Enter, to bring it to your hand: its value, trend, bands, bonds and Why?."],
  ["Follow.", "Threads are bonds to related numbers: follow one to travel there. Open the sphere for the details, Look inside for the real items, and press Esc to let go."],
];

/** A view as a scene of spren, or null (Classic's) for the Glossary, while loading, or with no key numbers. */
function slPresent(view, m, ctx) {
  if (view === "glossary" || m.loading || !m.keyNumbers.length) return null;
  const v = esc(view);
  const mode = slWorld.mode;
  const metric = m.why.metric;
  const { step, row } = slStepOf({ metric, details: m.details.open, alt: ctx.alt });
  const nums = m.keyNumbers.map((k, i) => ({ k, i })).sort((a, b) => SEVERITY[b.k.verdict] - SEVERITY[a.k.verdict] || a.i - b.i).map((x) => x.k);
  const keyIds = new Set(nums.map((k) => k.id));
  const held = nums.find((k) => k.id === metric) ?? null;
  const src = itemsSource(view, metric);
  const bonds = held ? slBonds(held.id, { defs: ctx.defs, actions: m.actions, view, items: src.title }) : [];
  // Beyond the key spren: the held one's relatives first, then each number's, then the view's oaths.
  const kin = [];
  const seen = new Set(keyIds);
  const addKin = (id, near) => {
    if (seen.has(id) || kin.length >= SL_KIN_MAX || !byId(ctx.defs, id)) return;
    seen.add(id);
    kin.push({ id, near });
  };
  for (const b of bonds) if (b.kind === "related") addKin(b.to, held.id);
  for (const k of nums) for (const r of k.related) addKin(r, k.id);
  const oaths = m.actions.filter((a) => keyIds.has(a.metric)).slice(0, SL_OATH_MAX).map((a) => ({ id: `action:${a.id}`, near: a.metric, oath: a }));
  const all = [...kin, ...oaths];
  const lay = slLayout([...nums.map((k) => ({ id: k.id, r: SL_R.key[0], ry: SL_R.key[1], ring: 0 })), ...all.map((x) => { const [r, ry] = x.oath ? SL_R.oath : SL_R.rel; return { id: x.id, r, ry, ring: 1, near: x.near }; })], slHash(view));
  const pos = new Map(lay.map((p) => [p.id, p]));
  // What the lantern lights: the held spren, its bonds, and what stands in its light (by the key spren until it is moved).
  const bonded = bonds.filter((b) => b.kind === "related" || b.kind === "action").map((b) => b.to);
  const lantern = slWorld.lantern ?? { x: SL_BOX.w / 2, y: SL_BOX.h / 2 };
  const lit = slLit(lay, lantern, slLight(step), held?.id ?? null, slWorld.lantern ? bonded : [...bonded, ...keyIds]);
  const light = (id) => (mode === "list" || lit.has(id) ? "sl-lit" : "sl-fog");
  // Threads: from the held spren to its bonds, else faintly from each number to its relatives and oaths.
  const pairs = held
    ? bonded.filter((id) => pos.has(id)).map((id) => [held.id, id, " sl-strong"])
    : [...nums.flatMap((k) => k.related.filter((r) => pos.has(r)).map((r) => [k.id, r, ""])), ...oaths.map((o) => [o.near, o.id, ""])];
  const threads = pairs.map(([a, b, cls]) => `<line class="sl-thread${cls}" x1="${pos.get(a).x}" y1="${pos.get(a).y}" x2="${pos.get(b).x}" y2="${pos.get(b).y}"/>`).join("");
  const labels = new Map(nums.map((k) => [k.id, k.label]));
  const keys = nums.map((k) => slKey(k, pos.get(k.id), light(k.id), view)).join("");
  const kinHtml = all.map((x) => slKin(x, pos.get(x.id), light(x.id), ctx.defs, labels)).join("");
  const reach = slLight(step);
  const plain = `<div class="sl-plain" role="group" aria-label="${esc(`The plain: ${m.label}'s key numbers as spren, the neediest first`)}" style="--sl-reach:${reach};--sl-lx:${pathNum(lantern.x / 10)}%;--sl-ly:${pathNum(lantern.y / 6)}%"><svg class="sl-sky" viewBox="0 0 1000 600" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path class="sl-wall" d="${slWall(slHash(view))}"/><path class="sl-ground" d="M0 500 Q500 450 1000 500"/>${threads}</svg><span class="sl-lantern" aria-hidden="true"></span><ol class="sl-field">${keys}</ol>${kinHtml ? `<ul class="sl-kin" aria-label="Bonded spren beyond these numbers">${kinHtml}</ul>` : ""}</div>`;
  // The header: where you are, the headline, the next gesture, the steps (a trail back), list or scene, the guide.
  const trail = SL_STEPS.map((s) => `<li><button type="button" class="sl-step" id="sl-step-${v}-${s.id}" data-sl-step="${s.id}"${s.id === step ? ' aria-current="step"' : ""}><span class="sl-step-n">${s.name}</span> <span class="sl-step-p">${s.plain}</span></button></li>`).join("");
  const guide = slWorld.guide;
  const coach = m.coachLine ? `<p class="coach-line"><a href="#coach">${esc(m.coachLine)}</a></p>` : "";
  const head = `<header class="sl-head"><p class="sl-region"><span class="sl-gem" aria-hidden="true">◆</span> ${esc(m.label)} <span class="sl-flav">· a reach of the plain</span></p>${m.lens}<p class="headline" aria-live="polite">${esc(m.headline)}</p>${coach}<p class="sl-hint"><b>Next</b> ${esc(slHint(step, mode))}</p><nav class="sl-trail" aria-label="How close you have called it"><ol>${trail}</ol></nav><div class="sl-tools"><button type="button" class="sl-tool" id="sl-mode-${v}" data-sl-mode aria-pressed="${mode === "list"}">List mode</button><button type="button" class="sl-tool" id="sl-guide-b-${v}" data-sl-guide aria-expanded="${guide}"${guide ? ` aria-controls="sl-guide-${v}"` : ""}>How to read this scene</button></div></header>`;
  const guideHtml = guide ? `<aside class="sl-guide" id="sl-guide-${v}" aria-labelledby="sl-guide-h-${v}"><h3 id="sl-guide-h-${v}">How to read this scene</h3><ol>${SL_GUIDE.map(([b, t]) => `<li class="sl-guide-s"><b>${b}</b> ${t}</li>`).join("")}</ol><button type="button" class="btn" id="sl-guide-x-${v}" data-sl-guide>Got it</button></aside>` : "";
  // The ring reads the items afresh each time it is entered.
  if (step === "inside" && slWorld.steps.get(view) !== "inside") slWorld.wire.clear();
  slWorld.steps.set(view, step);
  const ring = step === "inside" ? slRing(view, slWireEntry(view, metric, ctx.items), row) : "";
  const open = m.details.open;
  const details = m.details.toggle ? `<button type="button" class="btn sl-details" data-act="details" aria-expanded="${open}" aria-controls="det-${v}">${open ? "Close the sphere: hide details" : "Open the sphere: show details"}</button>` : "";
  const sig = slHash(nums.map((k) => k.display).join("|"));
  return `<div class="sl sl-m-${mode} sl-s-${step}" data-sl-view="${v}" data-sl-at="${step}" data-sl-metric="${esc(metric ?? "")}" data-sl-worst="${esc(nums[0].id)}" data-sl-sig="${sig}">${head}${guideHtml}${plain}${held ? slHand(view, held, m, ctx, bonds, step) : ""}${ring}${m.extraHtml ? `<div class="sl-notes">${cvFramed("stormlight", m)}</div>` : ""}${details}</div>`;
}

// ---------- the stones ----------
/** The ten views as quiet Herald stones on the rail (the shell's ids and roles; the stone is decoration). */
export const slNav = (views) => views.map((v) => `<a href="#${v.key}" role="tab" id="tab-${v.key}" data-view="${v.key}" aria-controls="panel-${v.key}" class="sl-stone"><span class="sl-stone-g" aria-hidden="true"></span><span class="sl-stone-l">${esc(v.label)}</span></a>`).join("");

// ---------- the wiring (mount) ----------
const SL_ARROWS = ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"];
const SL_GLIDE = { duration: 560, easing: "cubic-bezier(.3,0,.2,1)" };

/**
 * The page's wiring while Stormlight is the design: list or scene (the saved choice, else the width and
 * motion) and the reading guide (until dismissed); clicks follow bonds through the page's go() (so the
 * scope is kept), move along the steps, let go, open a mote, flip the mode and the guide; Escape lets go
 * one step; the arrow keys move between spren (by where they stand in the scene, up and down in the
 * list); a press on the plain's open ground moves the lantern. After each draw it compares the view,
 * the held spren and the numbers with the last: a new view glides in, a newly held spren comes to hand,
 * refreshed numbers bring a highstorm across the wall (none under reduced motion); the shell's stale
 * mark dims the spheres. A hidden tab stills the scene. Returns the dispose that removes all of it.
 */
export function slMount(doc, win, page) {
  slWorld.page = page;
  const root = doc.documentElement;
  const main = doc.getElementById("main") ?? doc.body;
  const reduce = () => win.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const get = (k) => { try { return win.localStorage?.getItem(k) ?? null; } catch { return null; } };
  const put = (k, v) => { try { win.localStorage?.setItem(k, v); } catch { /* the choice just isn't kept */ } };
  const mode = slModeFor({ saved: get("wit-sl-mode"), reduce: reduce(), width: win.innerWidth });
  const guide = get("wit-sl-guide") !== "seen";
  const changed = mode !== slWorld.mode || guide !== slWorld.guide;
  Object.assign(slWorld, { mode, guide });
  let last = null;
  let drag = null;

  const onClick = (e) => {
    const t = e.target;
    const go = t.closest("[data-sl-go]");
    if (go) {
      e.preventDefault();
      const d = go.dataset;
      return page.go({ view: d.slView, metric: d.slTo ?? null, details: d.slDetails != null, alt: null });
    }
    const st = t.closest("[data-sl-step]");
    if (st) return page.go(slStepPatch(st.dataset.slStep, { metric: page.state().metric ?? null, worst: st.closest(".sl").dataset.slWorst }));
    if (t.closest("[data-sl-back]")) {
      const p = slBack(slStepOf(page.state()));
      if (p) page.go(p);
      return;
    }
    const mote = t.closest("[data-sl-row]");
    if (mote) {
      const i = Number(mote.dataset.slRow);
      return page.go({ alt: slAltFor(slParseAlt(page.state().alt)?.row === i ? null : i) });
    }
    if (t.closest("[data-sl-mode]")) {
      slWorld.mode = slWorld.mode === "list" ? "scene" : "list";
      put("wit-sl-mode", slWorld.mode);
      return page.rerender();
    }
    if (t.closest("[data-sl-guide]")) {
      slWorld.guide = !slWorld.guide;
      if (!slWorld.guide) put("wit-sl-guide", "seen");
      return page.rerender();
    }
    if (t.closest("[data-sl-retry]")) {
      slWorld.wire.clear();
      page.rerender();
    }
  };
  const onKey = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (e.key === "Escape") {
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) || doc.getElementById("pop-wrap")?.hidden === false) return;
      const p = slBack(slStepOf(page.state()));
      if (!p) return;
      e.preventDefault();
      return page.go(p);
    }
    const sp = t.closest(".sl-spren");
    if (!sp || !SL_ARROWS.includes(e.key)) return;
    const all = [...doc.querySelectorAll(".sl-spren")];
    let to = null;
    if (slWorld.mode === "scene") {
      const id = slNearest(all.map((li) => ({ id: li.dataset.slId, x: Number(li.dataset.slX), y: Number(li.dataset.slY) })), sp.dataset.slId, e.key);
      to = all.find((li) => li.dataset.slId === id);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") to = all[all.indexOf(sp) + (e.key === "ArrowDown" ? 1 : -1)];
    if (!to) return;
    e.preventDefault();
    to.querySelector(".sl-main,.sl-go").focus();
  };

  const at = (e) => ({ x: clamp((e.clientX - drag.r.left) / drag.r.width, 0, 1) * SL_BOX.w, y: clamp((e.clientY - drag.r.top) / drag.r.height, 0, 1) * SL_BOX.h });
  const onDown = (e) => {
    const plain = e.target.closest(".sl-plain");
    if (!plain || slWorld.mode !== "scene" || e.button !== 0 || e.target.closest(".sl-spren")) return;
    drag = { plain, r: plain.getBoundingClientRect() };
  };
  const onMove = (e) => {
    if (!drag) return;
    const p = at(e);
    drag.plain.style.setProperty("--sl-lx", `${pathNum(p.x / 10)}%`);
    drag.plain.style.setProperty("--sl-ly", `${pathNum(p.y / 6)}%`);
  };
  const onCancel = () => { drag = null; };
  const onUp = (e) => {
    if (!drag) return;
    const p = at(e);
    drag = null;
    slWorld.lantern = { x: Math.round(p.x), y: Math.round(p.y) };
    page.rerender();
  };

  /** A new view glides in from the side it lies on. */
  const glide = (sc) => sc.querySelector(".sl-plain").animate([{ transform: "translateX(48px)", opacity: 0.35 }, { transform: "none", opacity: 1 }], SL_GLIDE);
  /** A newly held spren swells as it comes to your hand. */
  const hold = (sc) => sc.querySelector(".sl-held").querySelector(".sl-body").animate([{ transform: "scale(.7)" }, { transform: "scale(1.15)", offset: 0.6 }, { transform: "none" }], { duration: 480, easing: "ease-out" });
  /** A highstorm: the wall flashes as the spheres are lit again. */
  const storm = (sc) => sc.querySelector(".sl-wall").animate([{ opacity: 1 }, { opacity: 0.2, offset: 0.15 }, { opacity: 1, offset: 0.3 }, { opacity: 0.45, offset: 0.45 }, { opacity: 1 }], { duration: 1400, easing: "ease-out" });

  const sync = () => {
    const stale = !!doc.getElementById("stamp")?.classList.contains("stale");
    if (stale) root.classList.add("sl-stale");
    else root.classList.remove("sl-stale");
    if (stale !== slWorld.stale) {
      slWorld.stale = stale;
      page.rerender();
    }
    const sc = doc.querySelector(".sl");
    if (!sc) return;
    const now = { view: sc.dataset.slView, metric: sc.dataset.slMetric, sig: sc.dataset.slSig };
    if (last && !reduce()) {
      if (last.view !== now.view) glide(sc);
      else if (now.metric && now.metric !== last.metric) hold(sc);
      else if (now.sig !== last.sig) storm(sc);
    }
    last = now;
  };
  const onVisible = () => (doc.hidden ? root.classList.add("sl-still") : root.classList.remove("sl-still"));

  const obs = new win.MutationObserver(sync);
  obs.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  onVisible();
  sync();
  const listeners = [["click", onClick], ["keydown", onKey], ["pointerdown", onDown], ["pointermove", onMove], ["pointerup", onUp], ["pointercancel", onCancel], ["visibilitychange", onVisible]];
  for (const [k, f] of listeners) doc.addEventListener(k, f);
  if (changed) page.rerender();
  return () => {
    for (const [k, f] of listeners) doc.removeEventListener(k, f);
    obs.disconnect();
    root.classList.remove("sl-still");
    root.classList.remove("sl-stale");
    Object.assign(slWorld, { page: null, mode: "list", guide: false, lantern: null, stale: false });
    drag = null;
  };
}

// ---------- tokens ----------
const SL_SERIF = 'ui-serif, "Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif';
const SL_SANS = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const SL_MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

/** One theme's tokens from its palette: the shell's own variables (so Classic's details wear the plain too) and sl-* ones. */
const slTokensOf = (t, storm) => ({
  "--bg": t.bg, "--surface": t.surface, "--ink": t.ink, "--ink-2": t.ink2, "--muted": t.muted, "--line": t.line,
  "--new": t.light, "--new-bg": t.surface2, "--ok": t.ink2, "--ok-bg": t.surface2, "--part": t.ink2, "--part-bg": t.surface2,
  "--s1": t.ink2, "--miss": t.bad, "--miss-bg": t.surface2, "--run": t.ink2, "--run-bg": t.surface2, "--code-bg": t.surface2,
  "--shadow": `0 18px 40px -28px ${t.light}`,
  "--display": SL_SERIF, "--body": SL_SANS, "--mono": SL_MONO,
  "--sl-plain": t.plain, "--sl-light": t.light, "--sl-on-light": t.onLight, "--sl-gem": t.gem, "--sl-bad-edge": t.badEdge, "--sl-storm": storm,
});
const slTokens = { light: slTokensOf(SL_PALETTE.light, "#c5d2e6"), dark: slTokensOf(SL_PALETTE.dark, "#1a2540") };

// ---------- CSS ----------
const SL_S = ':root[data-paradigm="stormlight"]';
/** One rule with every selector in the list scoped to the stormlight paradigm. */
const slRule = (sels, body) => `${sels.split(",").map((s) => `${SL_S} ${s.trim()}`).join(",")}{${body}}`;
const slMedia = (q, rules) => `@media ${q}{${rules.join("")}}`;
const SL_GLOW = "color-mix(in srgb,var(--sl-light) 16%,transparent)";
const SL_FOCUS = "outline:3px solid var(--sl-light);outline-offset:2px";

const slCss = [
  // The page: a dusk sky over the plain.
  slRule("body", `background:radial-gradient(ellipse 120% 60% at 50% -10%,${SL_GLOW},transparent 70%),var(--bg)`),
  slRule(".top", "background:var(--bg);border-bottom:1px solid var(--line)"),
  slRule(".brand", "font:600 21px var(--display);letter-spacing:.01em"),
  slRule("#tab-title", "font:600 clamp(30px,4.6vw,50px)/1.05 var(--display);letter-spacing:-.01em"),
  slRule(".lede", "font-family:var(--display);font-style:italic"),
  slRule(".wrap a", "color:var(--sl-light)"),
  // The stones: a quiet rail of the ten views.
  slRule("#tabbar", "gap:2px"),
  slRule(".sl-stone", "display:flex;align-items:center;gap:8px;padding:10px 14px 9px;color:var(--muted);font:600 13.5px var(--body);text-decoration:none;white-space:nowrap;border-bottom:2px solid transparent"),
  slRule(".sl-stone-g", "flex:none;width:10px;height:12px;background:var(--line);clip-path:polygon(50% 0,100% 32%,84% 100%,16% 100%,0 32%)"),
  slRule(".sl-stone:hover", "color:var(--ink)"),
  slRule('.sl-stone[aria-selected="true"]', "color:var(--ink);border-bottom-color:var(--sl-light)"),
  slRule('.sl-stone[aria-selected="true"] .sl-stone-g', "background:var(--sl-light)"),
  slRule(".sl-stone:focus-visible", "outline:2px solid var(--sl-light);outline-offset:-4px"),

  // The scene's frame: the header, the steps, the tools.
  slRule(".sl", "display:flex;flex-direction:column;gap:20px;min-width:0;position:relative"),
  slRule(".sl-head", "display:flex;flex-direction:column;gap:10px;min-width:0"),
  slRule(".sl-region", "margin:0;font:700 12px var(--body);letter-spacing:.14em;text-transform:uppercase;color:var(--muted)"),
  slRule(".sl-gem", "color:var(--sl-gem)"),
  slRule(".sl-flav", "font-style:italic;letter-spacing:0;text-transform:none"),
  slRule(".sl-head .headline", "max-width:34ch;font:600 clamp(22px,2.6vw,32px)/1.2 var(--display);text-wrap:balance"),
  slRule(".sl-hint", "margin:0;font-size:14px;color:var(--ink-2)"),
  slRule(".sl-hint b", "margin-right:8px;font:800 11px var(--body);letter-spacing:.14em;text-transform:uppercase;color:var(--sl-light)"),
  slRule(".sl-trail ol", "list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:6px"),
  slRule(".sl-step", "all:unset;box-sizing:border-box;cursor:pointer;display:flex;flex-direction:column;padding:6px 14px;border:1px solid var(--line);border-radius:999px;background:var(--surface);color:var(--ink)"),
  slRule(".sl-step-n", "font:700 13px var(--body)"),
  slRule(".sl-step-p", "font:12px var(--body);color:var(--muted)"),
  slRule(".sl-step:hover", "background:var(--code-bg)"),
  slRule('.sl-step[aria-current="step"]', "background:var(--sl-light);border-color:var(--sl-light);color:var(--sl-on-light)"),
  slRule('.sl-step[aria-current="step"] .sl-step-p', "color:var(--sl-on-light)"),
  slRule(".sl-step:focus-visible,.sl-tool:focus-visible,.sl-btn:focus-visible,.sl-mote-b:focus-visible,.sl-go:focus-visible,.sl-bond:focus-visible", SL_FOCUS),
  slRule(".sl-tools", "display:flex;flex-wrap:wrap;gap:8px"),
  slRule(".sl-tool,.sl-btn", "font:600 13px var(--body);padding:6px 12px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink);cursor:pointer"),
  slRule('.sl-tool[aria-pressed="true"],.sl-tool[aria-expanded="true"]', "background:var(--code-bg);border-color:var(--sl-light)"),
  slRule(".sl-guide", "padding:16px 20px;border:1px dashed var(--sl-light);border-radius:14px;background:var(--surface)"),
  slRule(".sl-guide h3", "font:600 19px var(--display)"),
  slRule(".sl-guide ol", "margin:10px 0 12px;padding-left:20px;display:flex;flex-direction:column;gap:6px"),

  // The plain, as a list (the default): the spren stacked by need, the relatives as chips below.
  slRule(".sl-plain", "position:relative;min-width:0;padding:14px;border:1px solid var(--line);border-radius:18px;background:var(--sl-plain)"),
  slRule(".sl-sky,.sl-lantern", "display:none"),
  slRule(".sl-field", "list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px"),
  slRule(".sl-spren", "position:relative;min-width:0"),
  slRule(".sl-num", "position:relative;display:flex;align-items:flex-start;gap:6px;min-width:0;padding:0;background:var(--surface);border:1px solid var(--line);border-radius:14px;box-shadow:none"),
  slRule(".sl-main", "all:unset;box-sizing:border-box;cursor:pointer;flex:1;min-width:0;display:grid;grid-template-columns:auto minmax(0,1fr);grid-template-areas:\"body label\" \"body val\" \"body band\" \"body meta\" \"body verb\";column-gap:14px;row-gap:2px;padding:12px 40px 12px 12px;border-radius:14px"),
  slRule(".sl-main:focus-visible", "outline:3px solid var(--sl-light);outline-offset:-3px"),
  slRule(".sl-body", "grid-area:body;align-self:center;display:block;width:calc(var(--r) * 2);height:calc(var(--r) * 2)"),
  slRule(".sl-body svg", "display:block;width:100%;height:100%;overflow:visible"),
  slRule(".sl-halo", `fill:${SL_GLOW}`),
  slRule(".sl-shape", "fill:none;stroke:var(--ink-2);stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;vector-effect:non-scaling-stroke"),
  slRule(".sl-v-good .sl-shape", "stroke:var(--sl-light)"),
  slRule(".sl-v-warn .sl-shape", "stroke:var(--sl-gem)"),
  slRule(".sl-v-bad .sl-shape", "stroke:var(--sl-bad-edge);stroke-width:2.2"),
  slRule(".sl-v-bad .sl-num", "border-color:var(--sl-bad-edge)"),
  slRule(".sl-sphere", "fill:var(--sl-light);stroke:var(--ink-2);stroke-width:1;vector-effect:non-scaling-stroke"),
  slRule(".sl-g2", "fill-opacity:.6"), slRule(".sl-g1", "fill-opacity:.28"), slRule(".sl-g0", "fill:none;stroke-dasharray:2 2"),
  `${SL_S}.sl-stale .sl-sphere{fill-opacity:.35}`,
  slRule(".sl-main .num-label", "grid-area:label;font:600 13.5px var(--body);color:var(--muted)"),
  slRule(".sl-main .num-val", "grid-area:val;font:600 clamp(24px,2.6vw,32px)/1.1 var(--display);color:var(--ink);font-variant-numeric:tabular-nums;gap:8px"),
  slRule(".sl-main .trend", "font-size:.5em;font-weight:700"),
  slRule(".sl-main .num-band", "grid-area:band;font:800 12.5px var(--body);letter-spacing:.05em;text-transform:uppercase;color:var(--ink-2)"),
  slRule(".sl-v-bad .num-band,.sl-vd-bad", "color:var(--miss)"),
  slRule(".sl-meta", "grid-area:meta;font-size:12.5px;color:var(--muted)"),
  slRule(".sl-verb", "grid-area:verb;justify-self:start;margin-top:4px;font:800 11.5px var(--body);letter-spacing:.08em;text-transform:uppercase;color:var(--sl-light)"),
  slRule(".sl-num .info", "position:absolute;top:8px;right:8px;z-index:2"),
  slRule(".sl-held .sl-num", "border-color:var(--sl-light);box-shadow:0 0 0 2px var(--sl-light)"),
  slRule(".sl-kin", "list-style:none;margin:14px 0 0;padding:12px 0 0;border-top:1px dashed var(--line);display:flex;flex-wrap:wrap;gap:8px"),
  slRule(".sl-go", "display:grid;grid-template-columns:auto minmax(0,1fr);grid-template-areas:\"body name\" \"body why\";align-items:center;column-gap:8px;padding:6px 14px 6px 6px;border:1px solid var(--line);border-radius:14px;background:var(--surface);color:var(--ink);text-decoration:none"),
  slRule(".sl-go .sl-body", "width:30px;height:30px"),
  slRule(".sl-name", "grid-area:name;font:600 13.5px var(--body)"),
  slRule(".sl-why", "grid-area:why;font-size:12px;color:var(--muted)"),
  slRule(".sl-go:hover", "border-color:var(--sl-light)"),

  // The hand.
  slRule(".sl-hand", `padding:20px 22px;min-width:0;background:var(--surface);border:1px solid var(--sl-light);border-radius:18px;box-shadow:0 0 0 4px ${SL_GLOW}`),
  slRule(".sl-hand h3", "font:600 23px var(--display)"),
  slRule(".sl-hand h3 .sl-flav", "display:block;font:italic 13px var(--body);color:var(--muted)"),
  slRule(".sl-facts", "display:grid;gap:8px;margin:12px 0 0"),
  slRule(".sl-facts > div,.sl-row-dl > div", "display:grid;grid-template-columns:7.5em minmax(0,1fr);gap:12px"),
  slRule(".sl-facts dt,.sl-row-dl dt,.sl-bond-k", "font:800 11px var(--body);letter-spacing:.1em;text-transform:uppercase;color:var(--muted)"),
  slRule(".sl-facts dd,.sl-row-dl dd", "margin:0;min-width:0;overflow-wrap:anywhere"),
  slRule(".sl-big", "font:600 28px/1 var(--display)"),
  slRule(".sl-bonds", "margin-top:16px;padding-top:14px;border-top:1px dashed var(--line)"),
  slRule(".sl-bonds h4", "margin:0;font:600 16px var(--display)"),
  slRule(".sl-bonds ul", "list-style:none;margin:8px 0 0;padding:0;display:flex;flex-direction:column;gap:6px"),
  slRule(".sl-bond-k", "margin-right:8px"),
  slRule(".sl-bond", "color:var(--sl-light);font-weight:600"),
  slRule("button.sl-bond", "all:unset;cursor:pointer;color:var(--sl-light);font-weight:600;text-decoration:underline;text-underline-offset:3px"),
  slRule(".sl-hand-acts", "display:flex;flex-wrap:wrap;gap:8px;margin-top:16px"),
  slRule(".sl-hand .why", "margin-top:16px;padding:16px 0 0;border:0;border-top:1px dashed var(--line);border-radius:0;background:transparent"),

  // Look inside: the ring of motes.
  slRule(".sl-ring", "padding:20px 22px;min-width:0;background:var(--surface);border:1px solid var(--line);border-radius:18px"),
  slRule(".sl-ring h3", "font:600 21px var(--display)"),
  slRule(".sl-motes", "list-style:none;margin:14px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:8px"),
  slRule(".sl-mote", "min-width:0;max-width:100%"),
  slRule(".sl-mote-b", "all:unset;box-sizing:border-box;cursor:pointer;display:flex;align-items:center;gap:8px;max-width:100%;padding:5px 12px 5px 5px;border:1px solid var(--line);border-radius:999px;background:var(--surface);color:var(--ink);font-size:13.5px"),
  slRule(".sl-mote-t", "min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"),
  slRule(".sl-mote-n", "flex:none;display:inline-grid;place-items:center;width:24px;height:24px;border-radius:50%;background:var(--sl-light);color:var(--sl-on-light);font:800 12px var(--body)"),
  slRule(".sl-mote-open .sl-mote-b", "border-color:var(--sl-light);background:var(--code-bg)"),
  slRule(".sl-row", "margin-top:16px;padding:14px 16px;border-radius:12px;background:var(--code-bg)"),
  slRule(".sl-row-t", "margin:0 0 8px;font-weight:700;overflow-wrap:anywhere"),
  slRule(".sl-row-dl", "display:grid;gap:6px;margin:0"),
  slRule(".sl-row-open", "display:inline-block;margin-top:8px;font-weight:700"),
  slRule(".sl-st", "margin:10px 0 0"),
  slRule(".sl-notes", "display:flex;flex-direction:column;gap:20px;min-width:0"),
  slRule(".sl-details", "align-self:flex-start"),

  // The scene (wide screens, in scene mode): the plain with its storm wall, the lantern and the spren where the layout put them.
  slMedia("(min-width:600px)", [
    slRule(".sl-m-scene .sl-plain", "height:clamp(560px,66vh,680px);padding:0;overflow:hidden;background:linear-gradient(180deg,var(--sl-storm) 0,var(--sl-plain) 38%,var(--bg) 100%)"),
    slRule(".sl-m-scene .sl-sky", "display:block;position:absolute;inset:0;width:100%;height:100%;pointer-events:none"),
    slRule(".sl-wall", "fill:var(--sl-storm)"),
    slRule(".sl-ground", "fill:none;stroke:var(--line);stroke-width:1;vector-effect:non-scaling-stroke"),
    slRule(".sl-thread", "stroke:var(--sl-light);stroke-width:1.2;stroke-dasharray:3 6;opacity:.45;vector-effect:non-scaling-stroke"),
    slRule(".sl-strong", "stroke-width:2;stroke-dasharray:none;opacity:.9"),
    slRule(".sl-m-scene .sl-lantern", `display:block;position:absolute;left:var(--sl-lx);top:var(--sl-ly);width:calc(var(--sl-reach) * 2px);height:calc(var(--sl-reach) * 2px);translate:-50% -50%;border-radius:50%;pointer-events:none;background:radial-gradient(circle,${SL_GLOW},transparent 68%);animation:sl-flicker 7s ease-in-out infinite`),
    slRule(".sl-m-scene .sl-field,.sl-m-scene .sl-kin", "position:absolute;inset:0;display:block;margin:0;padding:0;border:0;pointer-events:none"),
    slRule(".sl-m-scene .sl-spren", "position:absolute;left:var(--x);top:var(--y);width:186px;translate:-50% -50%;pointer-events:auto;animation:sl-drift var(--dur) ease-in-out var(--delay) infinite alternate"),
    slRule(".sl-m-scene .sl-rel", "width:150px"),
    slRule(".sl-m-scene .sl-num", "flex-direction:column;align-items:center;background:transparent;border:0;box-shadow:none"),
    slRule(".sl-m-scene .sl-main", "grid-template-columns:minmax(0,1fr);grid-template-areas:\"body\" \"label\" \"val\" \"band\" \"meta\" \"verb\";justify-items:center;text-align:center;padding:4px 6px 8px;background:var(--sl-plain);border-radius:16px"),
    slRule(".sl-m-scene .sl-verb", "justify-self:center"),
    slRule(".sl-m-scene .sl-meta", "font-size:11.5px"),
    slRule(".sl-m-scene .num-val", "font-size:clamp(22px,2vw,28px)"),
    slRule(".sl-m-scene .sl-num .info", "top:0;right:4px"),
    slRule(".sl-m-scene .sl-held .sl-num", "box-shadow:none"),
    slRule(".sl-m-scene .sl-held .sl-main", "box-shadow:0 0 0 2px var(--sl-light)"),
    slRule(".sl-m-scene .sl-go", "grid-template-columns:minmax(0,1fr);grid-template-areas:\"body\" \"name\" \"why\";justify-items:center;text-align:center;padding:4px 8px;background:var(--sl-plain);border-color:transparent"),
    slRule(".sl-m-scene .sl-go .sl-body", "width:44px;height:44px"),
    slRule(".sl-m-scene .sl-lit .sl-halo", `fill:color-mix(in srgb,var(--sl-light) 28%,transparent)`),
    slRule(".sl-m-scene .sl-fog .sl-body", "opacity:.32;filter:blur(1.2px)"),
    slRule(".sl-m-scene .sl-fog .num-val", "font-size:19px;color:var(--muted)"),
    slRule(".sl-m-scene .sl-fog .num-label,.sl-m-scene .sl-fog .sl-name", "color:var(--muted)"),
    // The ring as a ring: twelve motes round the held spren.
    slRule(".sl-m-scene .sl-motes", "position:relative;display:block;height:360px"),
    slRule(".sl-m-scene .sl-mote", "position:absolute;left:calc(50% + cos(var(--a)) * 38%);top:calc(50% + sin(var(--a)) * 40%);translate:-50% -50%;max-width:210px"),
  ]),
  // Narrow: always the list; the switch has nothing to switch to.
  slMedia("(max-width:599px)", [
    slRule(".sl-tool[data-sl-mode]", "display:none"),
    slRule(".sl-facts > div,.sl-row-dl > div", "grid-template-columns:minmax(0,1fr);gap:2px"),
    slRule(".sl-hand,.sl-ring", "padding:16px"),
    slRule("#ranges button", "padding:5px 6px;font-size:12px;white-space:nowrap"),
  ]),
  `@keyframes sl-drift{from{transform:translate(0,0)}to{transform:translate(var(--dx),var(--dy))}}`,
  `@keyframes sl-flicker{0%,100%{opacity:.85}50%{opacity:1}}`,
  `${SL_S}.sl-still .sl-spren,${SL_S}.sl-still .sl-lantern{animation-play-state:paused}`,
  // Reduced motion: the scene stands still; holding and travelling just happen.
  `@media (prefers-reduced-motion: reduce){${slRule("*,*::before,*::after", "animation:none!important;transition:none!important")}}`,
].join("\n");

export const stormlightParadigm = {
  id: "stormlight",
  label: "Stormlight",
  blurb: "A living scene: numbers are spren on a dusk plain, lit only near your lantern; hold one, follow its bonds.",
  tokens: slTokens,
  // The Code view: the shared renderers lit by stormlight, a cycle at the storm's edge.
  css: `${slCss}\n${cvFrameCss("stormlight", { node: "var(--surface)", nodeInk: "var(--ink)", edge: "var(--sl-gem)", cycle: "var(--sl-bad-edge)", heat: ["color-mix(in srgb,var(--sl-light) 10%,var(--surface))", "color-mix(in srgb,var(--sl-light) 26%,var(--surface))", "color-mix(in srgb,var(--sl-storm) 60%,var(--surface))", "color-mix(in srgb,var(--sl-bad-edge) 22%,var(--surface))", "color-mix(in srgb,var(--sl-bad-edge) 40%,var(--surface))"], none: "var(--code-bg)" }, [[".cv-node rect", "stroke:var(--sl-gem)"]])}`,
  nav: slNav,
  present: slPresent,
  mount: slMount,
};
