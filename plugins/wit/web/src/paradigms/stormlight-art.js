// Stormlight's pure helpers: what kind of spren a number is and how big, its seeded drift and ink
// shape, the storm wall on the horizon, where every spren stands on the plain (a small, bounded
// relaxation, no physics library), what the lantern lights, the bonds a number has (from stored
// relations only), a sphere's light, the four steps against the URL's metric, details and alt, the
// hint line, the nearest spren by arrow key, list or scene, and the palette with the pairs whose
// contrast is tested. No DOM and no clock: the same input always gives the same output.
// The page bundle shares one scope: every top-level name here starts with `sl` or `SL_`.
import { byId, KEY_NUMBERS, VIEWS } from "../nav.js";
import { pathNum, TAU } from "./geometry.js";

// ---------- seeds ----------
/** A seeded generator of numbers in [0, 1) (mulberry32): the same seed, the same sequence. */
export function slRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A string's seed (FNV-1a), so a spren always drifts and looks the same. */
export function slHash(s) {
  let h = 2166136261;
  for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}
const slR1 = (v) => Math.round(v * 10) / 10;

// ---------- spren ----------
/** Each kind's flavour name: a label beside the plain name, never instead of it. */
export const SL_KIND_NAME = {
  wind: "windspren", flame: "flamespren", pain: "painspren", rot: "rotspren", glory: "gloryspren", anticipation: "anticipationspren",
  logic: "logicspren", creation: "creationspren", cryptic: "fractal spren", concentration: "concentrationspren", oath: "an oath to keep",
};
/** The kind a view's numbers are by default. */
const SL_KIND_BY_VIEW = { overview: "glory", flow: "wind", quality: "concentration", cost: "flame", practices: "logic", setup: "creation", coach: "cryptic", discover: "cryptic", improvements: "anticipation" };

/** A number's spren: a flaky test rots, a bad number pains, waiting or running work anticipates; else its view's kind. */
export function slKind(id, view, verdict) {
  if (id === "tests.flaky") return "rot";
  if (verdict === "bad") return "pain";
  if (String(id).startsWith("status.")) return "anticipation";
  return SL_KIND_BY_VIEW[view] ?? "cryptic";
}

/** A spren's radius in pixels: the more it needs a look, the bigger. */
const SL_SIZE = { bad: 46, warn: 38, good: 32, unknown: 27 };
export const slSize = (verdict) => SL_SIZE[verdict] ?? SL_SIZE.unknown;

/** How each verdict drifts: how far (px) and how long one sway takes (s). Not judged stays still. */
const SL_DRIFT = { good: { amp: 5, dur: 16 }, warn: { amp: 9, dur: 7 }, bad: { amp: 14, dur: 3 } };
/** A spren's drift from its seed: where it sways to, how long, and a negative delay so each starts part-way. */
export function slDrift(seed, verdict) {
  const d = SL_DRIFT[verdict];
  if (!d) return { dx: 0, dy: 0, dur: 0, delay: 0 };
  const rand = slRandom(seed);
  const a = rand() * TAU;
  const f = 0.9 + 0.2 * rand();
  const dur = slR1(d.dur * (0.9 + 0.2 * rand()));
  return { dx: slR1(d.amp * f * Math.cos(a)), dy: slR1(d.amp * f * Math.sin(a)), dur, delay: slR1(-rand() * dur) };
}

// ---------- shapes ----------
const slP = (x, y) => `${pathNum(x)} ${pathNum(y)}`;
const slLoop = (x, y, rr) => `M${slP(x - rr, y)}A${slP(rr, rr)} 0 1 0 ${slP(x + rr, y)}A${slP(rr, rr)} 0 1 0 ${slP(x - rr, y)}`;
const slStar = (n, outer, inner, rand, r) => `${Array.from({ length: 2 * n }, (_, i) => {
  const a = (i / (2 * n)) * TAU;
  const k = i % 2 ? inner : outer + 0.25 * rand();
  return `${i ? "L" : "M"}${slP(r * k * Math.sin(a), -r * k * Math.cos(a))}`;
}).join("")}Z`;
/** Each kind's ink, drawn in a box of radius r around 0,0 from a seeded generator. */
const SL_SHAPE = {
  wind: (r, rand) => [-1, 0, 1].map((i) => { const y = i * r * 0.45 + (rand() - 0.5) * r * 0.2; return `M${slP(-r, y)}Q${slP(0, y - r * (0.4 + 0.3 * rand()))} ${slP(r, y)}`; }).join(""),
  flame: (r, rand) => { const j = 1.15 + 0.3 * rand(); return `M${slP(0, r)}C${slP(-r, r * 0.3)} ${slP(-r * 0.4, -r * 0.3)} ${slP(0, -r * j)}C${slP(r * 0.4, -r * 0.3)} ${slP(r, r * 0.3)} ${slP(0, r)}Z`; },
  pain: (r, rand) => slStar(7, 1.15, 0.42, rand, r),
  rot: (r, rand) => Array.from({ length: 5 }, () => slLoop((rand() - 0.5) * r * 1.4, (rand() - 0.5) * r * 1.4, r * 0.18)).join(""),
  glory: (r, rand) => Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * TAU; const k = 1 + 0.3 * rand(); return `M${slP(r * 0.55 * Math.sin(a), -r * 0.55 * Math.cos(a))}L${slP(r * k * Math.sin(a), -r * k * Math.cos(a))}`; }).join(""),
  anticipation: (r, rand) => `M${slP(0, r)}C${slP(-r * 0.8, r * 0.4)} ${slP(r * 0.8, -r * 0.2)} ${slP(0, -r * 0.5)}S${slP(-r * 0.3 * rand(), -r * 1.1)} ${slP(r * 0.4, -r * 1.3)}`,
  logic: (r, rand) => `${Array.from({ length: 6 }, (_, i) => { const a = (i / 6) * TAU + 0.3 * rand(); const k = i % 2 ? 0.7 : 1.05; return `${i ? "L" : "M"}${slP(r * k * Math.sin(a), -r * k * Math.cos(a))}`; }).join("")}Z`,
  creation: (r, rand) => [0, 1, 2].map((i) => { const a = (i / 3) * TAU + rand() * 0.4; return slLoop(r * 0.5 * Math.sin(a), -r * 0.5 * Math.cos(a), r * 0.32); }).join(""),
  cryptic: (r, rand) => [1, 0.62, 0.36].map((k, n) => { const off = n * (TAU / 6) + 0.2 * rand(); return `${[0, 1, 2].map((i) => { const a = off + (i / 3) * TAU; return `${i ? "L" : "M"}${slP(r * k * Math.sin(a), -r * k * Math.cos(a))}`; }).join("")}Z`; }).join(""),
  concentration: (r, rand) => [1, 0.66, 0.32].map((k) => slLoop(0, 0, r * k * (0.92 + 0.08 * rand()))).join(""),
  oath: (r) => `M${slP(0, -r)}L${slP(r * 0.7, 0)}L${slP(0, r)}L${slP(-r * 0.7, 0)}ZM${slP(0, -r * 0.5)}L${slP(0, r * 0.5)}`,
};
/** A spren's ink: its kind's shape at radius r, jittered by its seed. An unknown kind is the fractal. */
export const slShape = (kind, seed, r) => (SL_SHAPE[kind] ?? SL_SHAPE.cryptic)(r, slRandom(seed));

/** The storm wall along the top of the plain (a 1000 × 600 box): a seeded ragged cloud edge. */
export function slWall(seed) {
  const rand = slRandom(seed);
  const pts = [];
  for (let x = 1000; x >= 0; x -= 50) pts.push(`L${x} ${pathNum(56 + rand() * 44)}`);
  return `M0 0 L1000 0 ${pts.join(" ")} Z`;
}

// ---------- the scene ----------
/** The plain's own coordinates: positions are drawn as a share of this box. */
export const SL_BOX = { w: 1000, h: 600 };
/** The most rounds of the relaxation, so a crowd that cannot fit still comes back. */
const SL_ROUNDS = 120;

/**
 * Where each spren stands: nodes [{ id, r, ry?, ring, near? }] (r and ry the half-width and half-height
 * of its box, ry defaulting to r; ring 0 the view's key numbers, in order of need; ring 1 the relatives,
 * each near the key spren it is bonded to) → [{ id, x, y, r, ry }] in SL_BOX. Key spren start round the
 * lantern, the neediest nearest; relatives further out beside what they are bonded to; then overlapping
 * boxes are pushed apart along the shallower side (the outer ring gives way more) and everything is held
 * inside the plain, for at most SL_ROUNDS rounds. The same nodes and seed give the same scene.
 */
export function slLayout(nodes, seed) {
  const rand = slRandom(seed);
  const cx = SL_BOX.w / 2;
  const cy = SL_BOX.h / 2;
  const keys = nodes.filter((n) => !n.ring);
  const off = rand() * TAU;
  const angle = new Map(keys.map((n, i) => [n.id, off + (i / keys.length) * TAU]));
  const kin = new Map();
  const ps = nodes.map((n, idx) => {
    let a;
    let d;
    if (!n.ring) {
      a = angle.get(n.id);
      d = keys.length === 1 ? 0 : 150 + keys.indexOf(n) * 18;
    } else {
      const k = kin.get(n.near) ?? 0;
      kin.set(n.near, k + 1);
      a = (angle.get(n.near) ?? off + idx * 2.4) + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.5;
      d = 310;
    }
    return { id: n.id, r: n.r, ry: n.ry ?? n.r, w: n.ring ? 0.7 : 0.3, x: cx + d * 1.3 * Math.sin(a), y: cy - d * 0.75 * Math.cos(a) };
  });
  const hold = (p) => {
    p.x = Math.min(SL_BOX.w - p.r, Math.max(p.r, p.x));
    p.y = Math.min(SL_BOX.h - p.ry, Math.max(p.ry, p.y));
  };
  ps.forEach(hold);
  for (let round = 0; round < SL_ROUNDS; round++) {
    let moved = false;
    for (let i = 0; i < ps.length; i++) {
      for (let j = i + 1; j < ps.length; j++) {
        const a = ps[i];
        const b = ps[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const px = a.r + b.r - Math.abs(dx);
        const py = a.ry + b.ry - Math.abs(dy);
        if (px <= 0 || py <= 0) continue;
        moved = true;
        const share = a.w / (a.w + b.w);
        // Along the shallower side; the same pair always parts the same way when they sit on each other.
        const sign = (v) => (v > 0 ? 1 : v < 0 ? -1 : (i + j) % 2 ? 1 : -1);
        if (px / (a.r + b.r) < py / (a.ry + b.ry)) {
          const push = (px + 0.5) * sign(dx);
          a.x -= push * share;
          b.x += push * (1 - share);
        } else {
          const push = (py + 0.5) * sign(dy);
          a.y -= push * share;
          b.y += push * (1 - share);
        }
      }
    }
    ps.forEach(hold);
    if (!moved) break;
  }
  return ps.map((p) => ({ id: p.id, x: slR1(p.x), y: slR1(p.y), r: p.r, ry: p.ry }));
}

/** How far the lantern's light reaches at each step: wider the closer you have called a spren. */
const SL_LIGHT = { notice: 260, hold: 320, open: 380, inside: 440 };
export const slLight = (step) => SL_LIGHT[step] ?? SL_LIGHT.notice;

/** The most spren readable at once: the rest is fog. */
export const SL_LIT_MAX = 12;
/**
 * What is lit, in order: the spren in your hand, then its bonds, then what stands within `radius` of
 * the lantern (nearest first); never more than SL_LIT_MAX.
 * @param {{ id: string, x: number, y: number }[]} points
 * @param {{ x: number, y: number }} lantern
 * @param {number} radius
 * @param {string | null} [focus]
 * @param {string[]} [bonded]
 */
export function slLit(points, lantern, radius, focus = null, bonded = []) {
  const near = points.map((p) => ({ id: p.id, d: Math.hypot(p.x - lantern.x, p.y - lantern.y) })).filter((p) => p.d <= radius).sort((a, b) => a.d - b.d).map((p) => p.id);
  return new Set([...new Set([...(focus ? [focus] : []), ...bonded, ...near])].slice(0, SL_LIT_MAX));
}

// ---------- bonds ----------
const slLeads = (view, id) => KEY_NUMBERS[view].some((k) => k.id === id);
/**
 * Where following a bond to a metric travels: its home view when that view leads with it, else another
 * view that does, else its Glossary entry (no view holds it as a key number). Null when it has no definition.
 */
export function slWhere(id, defs) {
  const d = byId(defs, id);
  if (!d) return null;
  if (slLeads(d.view, id)) return d.view;
  return Object.keys(KEY_NUMBERS).find((v) => slLeads(v, id)) ?? "glossary";
}
/**
 * The bonds a number has, from what is stored and nothing else: its definition's related ids (never
 * itself, never one with no definition), its home view when that is another view, the view's actions
 * for it, and the list of items behind it (`items`, its title, when the view has one). Each in plain words.
 */
export function slBonds(id, { defs, actions, view, items }) {
  const def = id ? byId(defs, id) : null;
  if (!def) return [];
  const out = [];
  const seen = new Set([id]);
  for (const r of def.related) {
    const d = byId(defs, r);
    if (!d || seen.has(r)) continue;
    seen.add(r);
    out.push({ kind: "related", to: r, label: "related metric", view: slWhere(r, defs), name: d.name });
  }
  const home = VIEWS.find((v) => v.key === def.view && v.key !== "glossary");
  if (home && home.key !== view) out.push({ kind: "home", to: `view:${home.key}`, label: "its home view", view: home.key, name: home.label });
  for (const a of actions.filter((x) => x.metric === id)) out.push({ kind: "action", to: `action:${a.id}`, label: "an action for this", view: "improvements", name: a.what });
  if (items) out.push({ kind: "items", to: "ring", label: "the items behind it", view, name: items });
  return out;
}

// ---------- spheres ----------
const SL_SPHERE = { measured: [3, "Bright: measured from this range's data"], estimate: [2, "Dim: an estimate (≈)"], early: [1, "Faint: still calibrating"], none: [0, "Dun: no data yet"] };
/** A sphere's light (0 dun to 3 bright) and its words, from how sure the number is; stale numbers dim it one step. */
export function slSphere(certainty, fresh = true) {
  const [level, word] = SL_SPHERE[certainty] ?? SL_SPHERE.none;
  if (fresh || !level) return { level, word };
  return { level: level - 1, word: `${word}, not refreshed lately` };
}

// ---------- the steps ----------
/** How close you have called a spren: its themed name, the plain one beside it. */
export const SL_STEPS = [
  { id: "notice", name: "Notice", plain: "The scene" },
  { id: "hold", name: "Hold", plain: "One number in hand" },
  { id: "open", name: "Open the sphere", plain: "Details" },
  { id: "inside", name: "Look inside", plain: "The items" },
];
/** An `alt` from the URL as the ring's open row ({ row: n | null }), or null when it is not one of ours. */
export function slParseAlt(alt) {
  const m = /^ring(?::r(\d{1,3}))?$/.exec(alt ?? "");
  return m ? { row: m[1] == null ? null : Number(m[1]) } : null;
}
/** The `alt` for the ring, with a row open or none. */
export const slAltFor = (row) => (row == null ? "ring" : `ring:r${row}`);
/** The step a page state is at: the ring (our alt), else details (open), a metric (hold), or the scene. */
export function slStepOf({ metric, details, alt } = {}) {
  const a = slParseAlt(alt);
  if (a) return { step: "inside", row: a.row };
  return { step: details ? "open" : metric ? "hold" : "notice", row: null };
}
/** The URL state a step means: holding keeps the spren in hand, or brings the worst one; the scene lets go of everything. */
export function slStepPatch(step, { metric, worst } = {}) {
  const held = metric ?? worst ?? null;
  if (step === "notice") return { metric: null, details: false, alt: null };
  if (step === "hold") return { metric: held, details: false, alt: null };
  if (step === "open") return { metric: held, details: true, alt: null };
  return { metric: held, details: true, alt: "ring" };
}
/** Letting go: one step back (an open item, the ring, the sphere, the hand); null when nothing is held. */
export function slBack({ step, row }) {
  if (step === "inside") return row != null ? { alt: "ring" } : { alt: null };
  if (step === "open") return { details: false };
  if (step === "hold") return { metric: null };
  return null;
}

/** The next sensible gesture, in a sentence, for a step and a mode. */
export function slHint(step, mode) {
  if (step === "hold") return "Follow a bond to travel there, Open the sphere for the details, or press Esc to let go.";
  if (step === "open") return "Look inside for the real items behind it, or press Esc to close the sphere.";
  if (step === "inside") return "Open a mote to read one item; Esc steps back.";
  return mode === "scene"
    ? "Hold a spren (click it or press Enter) to read it; drag the plain to move your lantern; ⌘K calls one by name."
    : "Hold a spren (click it or press Enter) to read it; ⌘K calls one by name.";
}

/** Each arrow's direction on the plain. */
const SL_DIRS = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
/** The spren an arrow key moves to from `from`: the nearest that way (along it, then least to the side), or null. */
export function slNearest(points, from, key) {
  const dir = SL_DIRS[key];
  const at = points.find((p) => p.id === from);
  if (!dir || !at) return null;
  let best = null;
  for (const p of points) {
    const dx = p.x - at.x;
    const dy = p.y - at.y;
    const along = dx * dir[0] + dy * dir[1];
    if (p.id === from || along <= 0) continue;
    const cost = along + 2 * Math.abs(dx * dir[1] - dy * dir[0]);
    if (!best || cost < best.cost) best = { id: p.id, cost };
  }
  return best?.id ?? null;
}

/** List or scene: the choice kept in the browser, else the list on narrow screens (720 px or less) and under reduced motion. */
export function slModeFor({ saved, reduce, width }) {
  if (saved === "scene" || saved === "list") return saved;
  return reduce || width <= 720 ? "list" : "scene";
}

// ---------- the palette ----------
/**
 * Dark is a night plain (dusk blue, storm grey, Stormlight white-blue, one warm gem); light is a
 * stormlit day, the same names inverted. bad is the red for words, badEdge for a bad spren's rim,
 * onLight the ink on a lit (Stormlight-filled) control.
 */
export const SL_PALETTE = {
  light: { bg: "#eef3fa", plain: "#e4ecf7", surface: "#ffffff", surface2: "#dfe8f5", ink: "#0e1930", ink2: "#22324f", muted: "#475775", line: "#8b9dbd", light: "#1b5f9e", onLight: "#ffffff", gem: "#9a5600", bad: "#a8261b", badEdge: "#c63a2c" },
  dark: { bg: "#0a1020", plain: "#0f182b", surface: "#16223a", surface2: "#1e2c49", ink: "#edf2fc", ink2: "#cdd9f0", muted: "#a3b3d1", line: "#3b4e74", light: "#8fd3ff", onLight: "#08101e", gem: "#f2b14c", bad: "#ff9a85", badEdge: "#ff6e59" },
};
/** Every pair the page draws one on the other: [text or mark, ground, least contrast, what it is]. */
export const SL_PAIRS = [
  ["ink", "bg", 4.5, "body text on the page"],
  ["ink", "plain", 4.5, "a lit spren's words on the plain"],
  ["ink", "surface", 4.5, "text in the hand and the ring"],
  ["ink", "surface2", 4.5, "text on a hover or a code ground"],
  ["ink2", "surface", 4.5, "second-line text"],
  ["ink2", "plain", 4.5, "second-line text on the plain"],
  ["muted", "bg", 4.5, "labels on the page"],
  ["muted", "plain", 4.5, "a dimmed spren's words in the fog"],
  ["muted", "surface", 4.5, "labels in the hand"],
  ["muted", "surface2", 4.5, "labels on a hover ground"],
  ["light", "plain", 4.5, "links and the lit step on the plain"],
  ["light", "surface", 4.5, "links in the hand"],
  ["light", "surface2", 4.5, "a link on a hover ground"],
  ["onLight", "light", 4.5, "ink on a lit control"],
  ["bad", "bg", 4.5, "a bad word on the page"],
  ["bad", "plain", 4.5, "a bad spren's word on the plain"],
  ["bad", "surface", 4.5, "a bad word in the hand"],
  ["bad", "surface2", 4.5, "a bad word on a wash"],
  ["gem", "plain", 3, "the warm gem mark"],
  ["badEdge", "plain", 3, "a bad spren's rim"],
  ["light", "bg", 3, "the focus ring on the page"],
];
