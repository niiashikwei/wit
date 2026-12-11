// Bleach's pure helpers: how the key numbers are laid out as manga panels (wider and taller the more
// a number needs a look), the seeded "reiatsu" burst drawn behind each number, the geometry of the
// Slash (a drag across a panel becomes a cut edge to edge and the two halves it leaves), the three
// Release states against the URL's metric and details, one sentence on what moved most, and the
// palette with the pairs whose contrast is tested. No DOM and no clock: the same input always gives the
// same output. The page bundle shares one scope: every top-level name here starts with `bl` or `BL_`.
import { pathNum, TAU } from "./geometry.js";
import { pctText, SEVERITY } from "./shared.js";

// ---------- seeds ----------
/** A seeded generator of numbers in [0, 1) (mulberry32): the same seed, the same sequence. */
export function blRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A string's seed (FNV-1a), so a number always has the same burst. */
export function blHash(s) {
  let h = 2166136261;
  for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

// ---------- the panels ----------
/** How many panels on each row: up to three on one row, four as two and two, more in threes. */
export function blRows(n) {
  if (n === 4) return [2, 2];
  return Array.from({ length: Math.ceil(n / 3) }, (_, i) => Math.min(3, n - i * 3));
}
/** How much room a verdict asks for, against the others on its row. */
const BL_WEIGHT = { bad: 4, warn: 2, good: 1, unknown: 1 };

/**
 * The panels for these verdicts, in order: { span, col, row, tier }. Each row fills twelve columns;
 * no panel has fewer than three, and the rest are shared out by how much each needs a look (largest
 * remainder, the earlier panel on a tie). The tier is that need: 3 bad, 2 warn, 1 good, 0 not judged.
 */
export function blPanelLayout(verdicts) {
  const out = [];
  let at = 0;
  for (const [row, k] of blRows(verdicts.length).entries()) {
    const vs = verdicts.slice(at, at + k);
    at += k;
    const spare = 12 - 3 * k;
    const total = vs.reduce((s, v) => s + BL_WEIGHT[v], 0);
    const shares = vs.map((v, i) => ({ i, share: (spare * BL_WEIGHT[v]) / total }));
    const spans = shares.map((s) => 3 + Math.floor(s.share));
    const left = 12 - spans.reduce((a, b) => a + b, 0);
    [...shares].sort((a, b) => (b.share % 1) - (a.share % 1) || a.i - b.i).slice(0, left).forEach((s) => { spans[s.i] += 1; });
    let col = 1;
    vs.forEach((v, i) => {
      out.push({ span: spans[i], col, row, tier: SEVERITY[v] });
      col += spans[i];
    });
  }
  return out;
}

// ---------- the burst ----------
/** Each band's burst: how many rays, how far past the rim they reach at least, and how much that varies. */
const BL_BURST = { good: { n: 12, reach: 0.1, jag: 0.04, lines: 0 }, warn: { n: 18, reach: 0.22, jag: 0.14, lines: 9 }, bad: { n: 26, reach: 0.4, jag: 0.3, lines: 18 } };

/**
 * The path of a number's burst around an ellipse of radii rx and ry centred on 0,0: a closed star
 * whose rays calm (few, short, even) when the number is good and flare (many, long, jagged) when it
 * is bad. A number that is not judged gets a ring of dots, no rays. The same seed draws the same burst.
 */
export function blBurstPath({ band, seed, rx, ry }) {
  const at = (a, k) => `${pathNum(rx * k * Math.cos(a))} ${pathNum(ry * k * Math.sin(a))}`;
  const b = BL_BURST[band];
  if (!b) {
    const dots = Array.from({ length: 24 }, (_, i) => `M${at((i / 24) * TAU, 1.08)}h0.01`);
    return dots.join("");
  }
  const rand = blRandom(seed);
  const pts = [];
  for (let i = 0; i < b.n; i++) {
    pts.push(`${i ? "L" : "M"}${at((i / b.n) * TAU, 1)}`);
    pts.push(`L${at(((i + 0.5) / b.n) * TAU, 1 + b.reach + b.jag * rand())}`);
  }
  return `${pts.join(" ")} Z`;
}

/**
 * Speed lines streaming outward past a number's burst: a few for a number that needs a look, many
 * and long for a bad one, none when it is good or not judged. The same seed draws the same lines.
 */
export function blRaysPath({ band, seed, rx, ry }) {
  const b = BL_BURST[band];
  const rand = blRandom(seed + 101);
  const n = b ? b.lines : 0;
  return Array.from({ length: n }, () => {
    const a = rand() * TAU;
    const from = 1.5 + rand() * 0.25;
    const to = from + 0.25 + rand() * b.reach * 2.2;
    return `M${pathNum(rx * from * Math.cos(a))} ${pathNum(ry * from * Math.sin(a))}L${pathNum(rx * to * Math.cos(a))} ${pathNum(ry * to * Math.sin(a))}`;
  }).join(" ");
}

// ---------- the Slash ----------
/** The shortest drag, and the shortest cut through a panel, in pixels. */
export const BL_SLASH_MIN = 40;

/** The part of a polygon on one side of the line a→b (side 1: left of it, -1: right), by Sutherland–Hodgman. */
function blSide(poly, a, b, side) {
  const f = (p) => side * ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));
  const out = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length];
    const fp = f(p);
    const fq = f(q);
    if (fp >= 0) out.push(p);
    if ((fp > 0 && fq < 0) || (fp < 0 && fq > 0)) {
      const t = fp / (fp - fq);
      out.push({ x: p.x + t * (q.x - p.x), y: p.y + t * (q.y - p.y) });
    }
  });
  return `polygon(${out.map((p) => `${pathNum(p.x)}px ${pathNum(p.y)}px`).join(", ")})`;
}

/**
 * The cut a drag from p0 to p1 makes across a panel of size {w, h} (points relative to its corner):
 * the line extended to the panel's edges, a = the left end of it, b = the right end (or the upper
 * one when upright), its angle in degrees, the unit normal the halves part along, and the two halves
 * as CSS polygons in pixels. A drag under 40 px, a line that misses the panel or only runs along an
 * edge, or a cut under 40 px long is no cut: null.
 */
export function blSlash({ w, h }, p0, p1) {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const len = Math.hypot(dx, dy);
  if (len < BL_SLASH_MIN) return null;
  let t0 = -Infinity;
  let t1 = Infinity;
  for (const [p, q] of [[-dx, p0.x], [dx, w - p0.x], [-dy, p0.y], [dy, h - p0.y]]) {
    if (p === 0) {
      if (q < 0) return null;
    } else if (p < 0) t0 = Math.max(t0, q / p);
    else t1 = Math.min(t1, q / p);
  }
  if (t0 >= t1) return null;
  let a = { x: p0.x + t0 * dx, y: p0.y + t0 * dy };
  let b = { x: p0.x + t1 * dx, y: p0.y + t1 * dy };
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  if ((t1 - t0) * len < BL_SLASH_MIN || mid.x <= 0 || mid.x >= w || mid.y <= 0 || mid.y >= h) return null;
  if (a.x > b.x || (a.x === b.x && a.y > b.y)) [a, b] = [b, a];
  const cx = (b.x - a.x) / Math.hypot(b.x - a.x, b.y - a.y);
  const cy = (b.y - a.y) / Math.hypot(b.x - a.x, b.y - a.y);
  const rect = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  return { a, b, angle: (Math.atan2(cy, cx) * 180) / Math.PI, normal: { x: -cy, y: cx }, halves: [blSide(rect, a, b, 1), blSide(rect, a, b, -1)] };
}

// ---------- the Release states ----------
/** The three releases: its themed name, its plain one beside it, and what it does. */
export const BL_RELEASE = [
  { id: "sealed", name: "Sealed", plain: "Overview", hint: "The headline and the key numbers, nothing cut open." },
  { id: "shikai", name: "Shikai", plain: "Worst number open", hint: "The number that needs a look most, cut open." },
  { id: "bankai", name: "Bankai", plain: "Everything and the items", hint: "Every detail, and the real items behind the numbers." },
];

/** The release a page state is in: details open is Bankai, else a metric open is Shikai, else Sealed. */
export const blReleaseOf = (s) => (s.details ? "bankai" : s.metric ? "shikai" : "sealed");

/**
 * The URL state a release means ({ metric, details }). Shikai keeps the metric already open, or opens
 * `worst`; Bankai keeps it too (the items are those of that number); Sealed closes both.
 */
export function blReleasePatch(release, { metric, worst } = {}) {
  if (release === "sealed") return { metric: null, details: false };
  if (release === "shikai") return { metric: metric ?? worst ?? null, details: false };
  return { metric: metric ?? null, details: true };
}

// ---------- the narration ----------
/** One sentence on what moved most over the range: the key number whose trend is biggest. */
export function blNarration(keyNumbers) {
  const moved = keyNumbers.filter((k) => k.trend && k.trend.dir !== "flat").sort((a, b) => Math.abs(b.trend.pct) - Math.abs(a.trend.pct))[0];
  if (!moved) return "Nothing has moved much over this range.";
  const up = moved.trend.dir === "up";
  return `Biggest move: ${moved.label} is ${up ? "rising" : "falling"}, ${up ? "up" : "down"} ${pctText(moved.trend.pct)}.`;
}

// ---------- the palette ----------
/**
 * The two pages: warm paper and ink with one vermilion; the dark page is the negative (light ink on
 * dark paper, the same red lightened). redText is the red for words on paper, onRed the ink on a red
 * fill, redWash the pale ground behind a bad number's burst.
 */
export const BL_PALETTE = {
  light: { paper: "#f4eee0", panel: "#fffaf0", paper2: "#e9e0cb", ink: "#15110e", ink2: "#2d261f", muted: "#5b5145", line: "#a89c84", red: "#d23a1f", redText: "#a81f0d", redWash: "#f5d6cc", onRed: "#fffaf0" },
  dark: { paper: "#0e0c0a", panel: "#181410", paper2: "#231e18", ink: "#f3ecdd", ink2: "#d9d1bf", muted: "#b0a692", line: "#5a5143", red: "#ff5a3c", redText: "#ff8a72", redWash: "#3a1812", onRed: "#140c09" },
};

/** Every pair of colours the page draws one on the other: [text or mark, ground, least contrast, what it is]. */
export const BL_PAIRS = [
  ["ink", "paper", 4.5, "body text on the page"],
  ["ink", "panel", 4.5, "text in a panel"],
  ["ink", "paper2", 4.5, "text on a hover or a code ground"],
  ["ink2", "panel", 4.5, "second-line text and links"],
  ["muted", "paper", 4.5, "labels on the page"],
  ["muted", "panel", 4.5, "labels in a panel"],
  ["muted", "paper2", 4.5, "labels on a hover or a code ground"],
  ["ink2", "paper2", 4.5, "a good number's word on a wash"],
  ["redText", "paper", 4.5, "a bad number's word on the page"],
  ["redText", "panel", 4.5, "a bad number's word in a panel"],
  ["redText", "paper2", 4.5, "a bad word on a wash"],
  ["redText", "redWash", 4.5, "a bad word on its pale red ground"],
  ["ink", "redWash", 4.5, "a number over its bad burst"],
  ["onRed", "red", 4.5, "ink on a red fill"],
  ["paper", "ink", 4.5, "the open chapter tab"],
  ["panel", "ink", 4.5, "the page's ink caption and bars"],
  ["ink", "panel", 3, "the focus ring on a panel"],
  ["red", "paper", 3, "the slash on the page"],
  ["red", "panel", 3, "the slash in a panel"],
];
