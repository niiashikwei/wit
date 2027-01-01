// Matrix: follow the code down, green on black. Six levels, each showing more going in and more
// context going out:
//   0 Construct  every project as a terminal on an empty floor, its health in cells
//   1 Mainframe  the project's views (seven) as a grid of terminals, each with its headline and verdict
//   2 Operator   the view's key numbers as signal columns and cards (the default: what Classic shows)
//   3 Source     one metric opened: its Why?, definition, bands and trend
//   4 Code       its series and tables (Classic's details), as blocks of code
//   5 Wire       the real items behind it (ctx.items), a log stream you walk by keyboard
// Levels 2–4 are the shell's own disclosure state (metric, details); 0, 1 and 5 are Matrix's own place
// in the URL (`alt`: "l0", "l1", "l5", "l5:r3" for a selected row), so a shared link reopens there.
// Within a level the picture zooms and pans continuously (wheel, pinch, drag, + −, arrows); past a
// threshold it goes to the next level, anchored on the point under the pointer. The camera lives in
// module state keyed by view, level and focus, so the shell's live re-render never resets or replays it;
// the dissolve between levels is a Web Animation run only when the level changes, and the Operator's
// numbers decode from glyphs only when they arrive. Reduced motion jumps, decodes nothing and stills
// the rain. The rain is a canvas behind the page drawn from our own glyph set by a seeded generator.
// Every picture is aria-hidden with a text equivalent beside it (cards, lists, the table); a verdict is
// always a glyph and a word, never a colour alone. The page bundle shares one scope, and
// build/inline.ts lists one file per paradigm: every top-level name here starts with `matrix` or `MATRIX_`.
import { countOf, esc } from "../format.js";
import { briefFor, briefTabParts } from "../briefing.js";
import { byId, fmtMetric, numberTile, pageKey, VIEWS } from "../nav.js";
import { PICS } from "../code/pics.js";
import { clamp, pathNum } from "./geometry.js";
import { BAND_WORD, cvFrameCss, cvFramed, pctText, SEVERITY, tallyOf } from "./shared.js";
import { scOutside } from "../scene/stage.js";

/** A count as a word, "One" to "Twenty" (the figure past that): the Mainframe counts its views with it. */
export const matrixCountWord = (n) => ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen", "Twenty"][n - 1] ?? String(n);
/** How many views there are, as a word (2.16's seven tabs: "Seven"), from VIEWS, so the Mainframe never says a stale count. */
const MATRIX_COUNT = matrixCountWord(VIEWS.length);

// ---------- the six levels ----------
/** Each level: its name, its depth on the gauge and what it shows. */
export const MATRIX_LEVELS = [
  { key: "construct", label: "Construct", depth: "00", hint: "Every project" },
  { key: "mainframe", label: "Mainframe", depth: "01", hint: `The ${MATRIX_COUNT.toLowerCase()} views` },
  { key: "operator", label: "Operator", depth: "02", hint: "Key numbers" },
  { key: "source", label: "Source", depth: "03", hint: "One metric" },
  { key: "code", label: "Code", depth: "04", hint: "Series and tables" },
  { key: "wire", label: "Wire", depth: "05", hint: "The items" },
];
/** The default level: where the parity gate holds. */
export const MATRIX_DEFAULT = 2;

/** The levels a view can be at: the Glossary has no numbers, so it stops at its Operator. */
export const matrixRange = (view) => ({ min: 0, max: view === "glossary" ? MATRIX_DEFAULT : MATRIX_LEVELS.length - 1 });

/**
 * An `alt` from the URL as { level, focus }, or null when it is not one of Matrix's. The Wire's focus is
 * a selected row ("l5:r3" → 3); the Source's ("l3:cost.estimated") is kept as text; a bad focus is dropped.
 */
export function matrixParseAlt(alt) {
  const m = /^l([0-5])(?::([a-z0-9][\w.-]{0,47}))?$/i.exec(alt ?? "");
  if (!m) return null;
  const level = Number(m[1]);
  const f = m[2] ?? null;
  const row = /^r(\d{1,3})$/.exec(f ?? "");
  const focus = level === 5 ? (row ? Number(row[1]) : null) : level === 3 ? f : null;
  return { level, focus };
}

/**
 * The `alt` for a level Matrix keeps itself (0, 1, 5 and a selected row); null for 2–4, which the shell's state says.
 * @param {number} level
 * @param {number | string | null} [focus]
 */
export function matrixAltFor(level, focus = null) {
  if (level === 0 || level === 1) return `l${level}`;
  if (level !== 5) return null;
  return Number.isInteger(focus) && focus >= 0 && focus < 1000 ? `l5:r${focus}` : "l5";
}

/** The level a page state is at: Matrix's own alt (0, 1, 5), else details (4), an open Why? (3) or the Operator (2). */
export function matrixLevelOf(view, ctx, m) {
  const a = matrixParseAlt(ctx?.alt);
  const own = a && a.level !== 3 && a.level !== 4 && a.level !== 2 ? a.level : null;
  if (view === "glossary") return own != null && own < MATRIX_DEFAULT ? own : MATRIX_DEFAULT;
  if (own != null) return own;
  if (ctx?.details) return 4;
  return m?.why?.metric ? 3 : MATRIX_DEFAULT;
}

/** The level at a continuous zoom z: its whole part, held to the six levels. */
export const matrixLevelAt = (z) => clamp(Math.floor(z), 0, MATRIX_LEVELS.length - 1);

/**
 * The URL change that goes to `target`: s = { view, metric, first, row } where `first` is the key
 * number the Source opens when none is (the one that most needs a look). Null when there is nowhere to go.
 */
export function matrixPatchTo(target, s) {
  const r = matrixRange(s.view);
  if (!(target >= r.min && target <= r.max)) return null;
  if (target < MATRIX_DEFAULT) return { alt: matrixAltFor(target), metric: null, details: false };
  if (target === MATRIX_DEFAULT) return { view: s.view, alt: null, metric: null, details: false };
  if (target === 3) {
    const metric = s.metric ?? s.first ?? null;
    return metric ? { view: s.view, alt: null, metric, details: false } : null;
  }
  if (target === 4) return { view: s.view, alt: null, details: true };
  return { view: s.view, alt: matrixAltFor(5, s.row ?? null), details: true };
}

/**
 * One level in (dir 1) or out (−1) from s.level, towards s.focus (a view from the Mainframe, a metric
 * from the Operator). Out of the Code with no Why? open lands back on the Operator.
 */
export function matrixStepPatch(dir, s) {
  if (dir < 0 && s.level === 4) return { alt: null, details: false };
  if (dir > 0 && s.level === 1) return matrixPatchTo(MATRIX_DEFAULT, { ...s, view: s.focus ?? s.view });
  if (dir > 0 && s.level === MATRIX_DEFAULT) return matrixPatchTo(3, { ...s, metric: s.focus ?? s.metric });
  return matrixPatchTo(s.level + dir, s);
}

// ---------- the camera: continuous zoom and pan within a level ----------
/** How much the picture magnifies across one level, the pan slack at rest, and how long a change of level locks the wheel. */
export const MATRIX_K = 2.5;
export const MATRIX_SLACK = 0.08;
export const MATRIX_LOCK_MS = 450;
/** A camera at rest: no zoom into the level yet (f = 0), centred, unlocked. */
export const matrixCamRest = () => ({ f: 0, x: 0, y: 0, lock: 0 });

/** The picture's scale at f, the way through a level (0..1). */
export const matrixScale = (f) => MATRIX_K ** clamp(f, 0, 1);

/** The camera zoomed to f2 keeping the anchor (px from the stage's centre) still under the pointer. */
export function matrixZoomAt(cam, f2, anchor) {
  const ratio = matrixScale(f2) / matrixScale(cam.f);
  return { ...cam, f: clamp(f2, 0, 1), x: anchor.x - (anchor.x - cam.x) * ratio, y: anchor.y - (anchor.y - cam.y) * ratio };
}

/** How far the picture may pan from centre at scale k across `size` px: its overhang plus a little slack. */
export const matrixPanLimit = (k, size) => Math.max(0, ((k - 1) * size) / 2) + size * MATRIX_SLACK;

/** The camera with its pan held inside the limits for a w × h stage. */
export function matrixClampCam(cam, w, h) {
  const k = matrixScale(cam.f);
  const lx = matrixPanLimit(k, w);
  const ly = matrixPanLimit(k, h);
  return { ...cam, x: clamp(cam.x, -lx, lx), y: clamp(cam.y, -ly, ly) };
}

/** The camera panned by (dx, dy) px, held to its limits. */
export const matrixPan = (cam, dx, dy, w, h) => matrixClampCam({ ...cam, x: cam.x + dx, y: cam.y + dy }, w, h);

/**
 * A wheel or pinch step: { dy, pinch, lines } at time `now` on a stage { level, min, max, w, h, anchor }.
 * Zooms the camera about the anchor; crossing the level's end goes there (fly ±1) and locks the wheel for
 * a moment so one flick never skips two levels. At the outermost or innermost level it holds.
 */
export function matrixWheel(cam, input, now, st) {
  if (now < cam.lock) return { cam, fly: 0 };
  const d = -input.dy * (input.lines ? 16 : 1) * (input.pinch ? 0.012 : 0.0025);
  const f = cam.f + d;
  const rest = { ...matrixCamRest(), lock: now + MATRIX_LOCK_MS };
  if (f >= 1 && st.level < st.max) return { cam: rest, fly: 1 };
  if (f < 0 && cam.f <= 0 && st.level > st.min) return { cam: rest, fly: -1 };
  return { cam: matrixClampCam(matrixZoomAt(cam, clamp(f, 0, 1), st.anchor), st.w, st.h), fly: 0 };
}

/** The camera's CSS transform. */
export const matrixTransform = (cam) => `translate(${pathNum(cam.x)}px,${pathNum(cam.y)}px) scale(${pathNum(matrixScale(cam.f))})`;

// ---------- the glyphs and the generator ----------
/** Our own glyph set: half-width katakana, then the digits. Drawn with the system's fonts, never a web font. */
export const MATRIX_KANA = "ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜｦﾝ";
export const MATRIX_GLYPHS = `${MATRIX_KANA}0123456789`;
/** The monospace system stack every Matrix text uses. */
export const MATRIX_MONO = 'ui-monospace, "SF Mono", "Cascadia Mono", Menlo, Consolas, "Liberation Mono", monospace';

/** A seeded generator of numbers in [0, 1) (mulberry32): the same seed, the same sequence. */
export function matrixRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** One glyph from the set, chosen by rand. */
export const matrixGlyph = (rand, set = MATRIX_GLYPHS) => set.charAt(Math.floor(rand() * set.length));
/** A string's seed (FNV-1a), so every picture of the same place has the same glyphs. */
export function matrixHash(s) {
  let h = 2166136261;
  for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}
/** n glyphs in a row. */
const matrixRun = (rand, n) => Array.from({ length: n }, () => matrixGlyph(rand)).join("");

// ---------- the rain ----------
/** The rain's cell (px), how often it steps (ms), and its brightest head and trail (opacity): low contrast, so text stays AA. */
export const MATRIX_RAIN = { cell: 18, ms: 70, head: 0.3, tail: 0.18 };

/** A drop: where its head is (row), its trail's length, its speed and a glyph per row. The first drops start anywhere. */
function matrixDrop(rows, rand, first) {
  return {
    y: first ? Math.floor(rand() * rows * 2) - rows : -1 - Math.floor(rand() * rows),
    len: 6 + Math.floor(rand() * 14),
    speed: rand() < 0.3 ? 2 : 1,
    glyphs: Array.from({ length: rows }, () => matrixGlyph(rand)),
  };
}
/** The rain for a cols × rows grid. */
export const matrixRainInit = (cols, rows, rand) => ({ rows, cols: Array.from({ length: cols }, () => matrixDrop(rows, rand, true)) });

/** One step: each drop falls, its head gets a fresh glyph, now and then a trail glyph flips, and a drop gone past the bottom starts again above. */
export function matrixRainStep(state, rand) {
  for (const c of state.cols) {
    c.y += c.speed;
    if (c.y >= 0 && c.y < state.rows) c.glyphs[c.y] = matrixGlyph(rand);
    if (rand() < 0.02) c.glyphs[Math.floor(rand() * state.rows)] = matrixGlyph(rand);
    if (c.y - c.len >= state.rows) Object.assign(c, matrixDrop(state.rows, rand, false));
  }
  return state;
}

/** Draws the rain on a 2D context: each drop's head brightest, its trail fading, only the cells on screen. */
export function matrixRainDraw(g, state, cell, colour) {
  g.clearRect(0, 0, state.cols.length * cell, state.rows * cell);
  g.fillStyle = colour;
  g.font = `${cell - 4}px ${MATRIX_MONO}`;
  g.textBaseline = "top";
  state.cols.forEach((c, i) => {
    for (let k = 0; k < c.len; k++) {
      const row = c.y - k;
      if (row < 0 || row >= state.rows) continue;
      g.globalAlpha = k === 0 ? MATRIX_RAIN.head : MATRIX_RAIN.tail * (1 - k / c.len);
      g.fillText(c.glyphs[row], i * cell, row * cell);
    }
  });
  g.globalAlpha = 1;
}

/**
 * The rain behind the page: an aria-hidden canvas the size of the window, drawn at once and then
 * stepped by animation frames, paused while the tab is hidden and never moving under reduced motion
 * (a still frame). Without a 2D context there is no rain. Returns { stop } that removes it all.
 */
export function matrixRainStart(doc, win, seed = 7) {
  const cv = doc.createElement("canvas");
  const g = cv.getContext?.("2d");
  if (!g) return { stop() {} };
  cv.id = "mx-rain";
  cv.className = "mx-rain";
  cv.setAttribute("aria-hidden", "true");
  doc.body.appendChild(cv);
  const cell = MATRIX_RAIN.cell;
  const rand = matrixRandom(seed);
  let state = null;
  let raf = 0;
  let at = -Infinity;
  const colour = () => win.getComputedStyle(doc.documentElement).getPropertyValue("--mx-rain").trim() || "#1fbf5a";
  const size = () => {
    cv.width = win.innerWidth;
    cv.height = win.innerHeight;
    state = matrixRainInit(Math.ceil(cv.width / cell), Math.ceil(cv.height / cell), rand);
  };
  const paint = () => matrixRainDraw(g, state, cell, colour());
  const moving = () => !doc.hidden && !win.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const frame = (t) => {
    raf = 0;
    if (t - at >= MATRIX_RAIN.ms) {
      at = t;
      matrixRainStep(state, rand);
      paint();
    }
    schedule();
  };
  const schedule = () => {
    if (!raf && moving()) raf = win.requestAnimationFrame(frame);
    cv.setAttribute("data-mx-rain", raf ? "running" : "paused");
  };
  const onVis = () => {
    if (doc.hidden && raf) {
      win.cancelAnimationFrame(raf);
      raf = 0;
    }
    schedule();
  };
  const onResize = () => { size(); paint(); };
  size();
  paint();
  schedule();
  doc.addEventListener("visibilitychange", onVis);
  win.addEventListener("resize", onResize);
  return {
    stop() {
      if (raf) win.cancelAnimationFrame(raf);
      raf = 0;
      doc.removeEventListener("visibilitychange", onVis);
      win.removeEventListener("resize", onResize);
      cv.remove();
    },
  };
}

// ---------- the decode: numbers resolve from glyphs to digits ----------
/** How many frames a decode takes and how long each is. */
export const MATRIX_DECODE = { steps: 12, ms: 45 };

/** `text` t of the way through its decode: each digit a glyph until its turn (left to right), everything else as it is. */
export function matrixDecodeAt(text, t, rand) {
  const s = [...String(text)];
  const digits = s.flatMap((c, i) => (/\d/.test(c) ? [i] : []));
  return s.map((c, i) => {
    const k = digits.indexOf(i);
    return k < 0 || t >= (k + 1) / (digits.length + 1) ? c : matrixGlyph(rand, MATRIX_KANA);
  }).join("");
}

/**
 * Decodes the scene's key numbers once: over each value an aria-hidden overlay runs from glyphs to the
 * number while the value itself (still the button's name) is hidden from sight, then the overlays go.
 * Returns how many numbers it decodes.
 */
export function matrixDecodeRun(doc, win, sc, seed) {
  const cards = [...sc.querySelectorAll("[data-mx-display]")];
  if (!cards.length) return 0;
  const rand = matrixRandom(seed);
  const spans = cards.map((li) => {
    const s = doc.createElement("span");
    s.className = "mx-dec";
    s.setAttribute("aria-hidden", "true");
    s.textContent = matrixDecodeAt(li.dataset.mxDisplay, 0, rand);
    li.querySelector(".num-val").appendChild(s);
    return [s, li.dataset.mxDisplay];
  });
  sc.classList.add("mx-decoding");
  let step = 0;
  const tick = () => {
    step++;
    if (step >= MATRIX_DECODE.steps) {
      for (const [s] of spans) s.remove();
      sc.classList.remove("mx-decoding");
      return;
    }
    for (const [s, t] of spans) s.textContent = matrixDecodeAt(t, step / MATRIX_DECODE.steps, rand);
    win.setTimeout(tick, MATRIX_DECODE.ms);
  };
  win.setTimeout(tick, MATRIX_DECODE.ms);
  return spans.length;
}

// ---------- module state: what Matrix remembers while the page is open ----------
/**
 * The page's hooks (set by mount), the projects the shell lists, each view's last answer (for the
 * Mainframe and the Construct's health), each place's camera and each Wire's items.
 */
/** @type {{ page: any, projects: { root: string, name: string | undefined, sessions: number | null, current: boolean }[], memo: Map<string, any>, cams: Map<string, any>, wire: Map<string, any>, lastLevel: Map<string, number> }} */
export const matrixWorld = { page: null, projects: [], memo: new Map(), cams: new Map(), wire: new Map(), lastLevel: new Map() };
/** Forgets everything (a new page, or a test). */
export function matrixReset() {
  matrixWorld.page = null;
  matrixWorld.projects = [];
  for (const k of ["memo", "cams", "wire", "lastLevel"]) matrixWorld[k].clear();
}
/** The page's current state from its hooks, or {} before mount. */
const matrixState = () => matrixWorld.page?.state() ?? {};
/** The scope a remembered answer or item list belongs to. */
const matrixScopeKey = (s) => [s.project, s.range, s.product, s.branch, s.session].map((x) => x ?? "").join("|");
/** Where a camera is kept: one per view, level and focus. */
export const matrixCamKey = (view, level, focus) => `${view}|${level}|${focus ?? ""}`;
export const matrixCamOf = (key) => matrixWorld.cams.get(key) ?? matrixCamRest();

/** The worst verdict among key numbers (bad, warn, good, else unknown). */
export const matrixWorst = (nums) => nums.reduce((w, k) => (SEVERITY[k.verdict] > SEVERITY[w] ? k.verdict : w), "unknown");

/** Remembers a page's answer for the Mainframe and the Construct: headline, verdicts, worst; a View's under "<view>:<pic>". */
export function matrixRemember(view, m) {
  matrixWorld.memo.set(`${matrixState().project ?? ""}|${pageKey(view, m.pic)}`, { headline: m.headline, verdicts: m.keyNumbers.map((k) => k.verdict), worst: matrixWorst(m.keyNumbers) });
}
const matrixMemoAt = (key) => matrixWorld.memo.get(`${matrixState().project ?? ""}|${key}`) ?? null;
/**
 * A view's remembered answer for its terminal: the view's own, or on a tab with Views (Code,
 * Practices, Improvements) the worst of the Views read so far (its headline with it), so one
 * terminal stands for the tab.
 */
function matrixMemoOf(view) {
  if (!PICS[view]) return matrixMemoAt(view);
  const read = PICS[view].map((p) => matrixMemoAt(pageKey(view, p.key))).filter(Boolean);
  return read.reduce((w, r) => (!w || SEVERITY[r.worst] > SEVERITY[w.worst] ? r : w), null);
}

/** The shell's projects as nodes: root, its folder name, sessions and which one is open (listed first when it has no transcripts yet). */
export function matrixProjectsFrom(list, current) {
  const node = (p) => ({ root: p.root, name: p.root.split("/").pop(), sessions: p.sessions ?? null, current: p.root === current });
  const nodes = (list ?? []).map(node);
  return current && !nodes.some((n) => n.current) ? [node({ root: current }), ...nodes] : nodes;
}

/** The open project's health from the views read so far: judged key numbers that are good. */
export function matrixHealth() {
  const p = `${matrixState().project ?? ""}|`;
  const judged = [...matrixWorld.memo].filter(([k]) => k.startsWith(p)).flatMap(([, v]) => v.verdicts).filter((v) => v !== "unknown");
  const regions = [...matrixWorld.memo.keys()].filter((k) => k.startsWith(p)).length;
  return { good: judged.filter((v) => v === "good").length, judged: judged.length, regions };
}

// ---------- shared marks and the field of glyphs ----------
/** A verdict's glyph, always beside its word: never a colour alone. */
export const MATRIX_MARK = { good: "✓", warn: "▲", bad: "✕", unknown: "○" };
/** An action's status glyph. */
const MATRIX_FLAG = { worked: "✓", didnt: "✕", measured: "·", applied: "◆", measuring: "◆" };
/** A number as two digits. */
const matrixPad = (n) => String(n).padStart(2, "0");

/** A field of faint glyph columns across a w × h picture: n columns, each of its own length and brightness, the same every time for a seed. */
function matrixField(seed, w, h, n) {
  const rand = matrixRandom(seed);
  return Array.from({ length: n }, (_, i) => {
    const len = 3 + Math.floor(rand() * 10);
    const y = Math.floor(rand() * h) - len * 8;
    const b = ["mx-c1", "mx-c1", "mx-c2", "mx-c3"][Math.floor(rand() * 4)];
    return `<text class="mx-col ${b}" x="${pathNum(((i + 0.5) * w) / n)}" y="${y}">${matrixRun(rand, len)}</text>`;
  }).join("");
}

// ---------- level 0: the Construct ----------
/** Where the i-th of n projects stands on the Construct's floor: spread across it, alternately nearer. */
export function matrixNodePlace(i, n) {
  const step = Math.min(110, 520 / Math.max(1, n - 1));
  return { x: 320 + (i - (n - 1) / 2) * step, y: 236 + (i % 2 ? 44 : 0) };
}
/** What the Construct knows of a project's health, in words and as a share (null when not known here). */
function matrixNodeHealth(p) {
  if (!p.current) return { share: null, text: "Health not read from here: enter it to read it" };
  const h = matrixHealth();
  if (!h.judged) return { share: null, text: "Health not judged yet: visit its views" };
  return { share: h.good / h.judged, text: `${h.good} of ${h.judged} judged numbers good, across ${h.regions} ${h.regions === 1 ? "view" : "views"} read` };
}
/** The nodes on the Construct: the shell's projects, or this one alone when it lists none. */
const matrixNodes = () => (matrixWorld.projects.length ? matrixWorld.projects : [{ root: "", name: "This project", sessions: null, current: true }]);

/** Health as ten cells under a terminal, lit by the share good; a dashed outline when it is not known. */
function matrixCells(x, y, share) {
  if (share == null) return `<rect class="mx-cells-none" x="${pathNum(x - 30)}" y="${y}" width="60" height="8" rx="1"/>`;
  const on = Math.round(share * 10);
  return Array.from({ length: 10 }, (_, k) => `<rect class="mx-cell${k < on ? " mx-on" : ""}" x="${pathNum(x - 30 + k * 6)}" y="${y}" width="5" height="8"/>`).join("");
}

/** Level 0's picture: an empty white-room floor in perspective, each project a terminal standing on it with its health. */
export function matrixConstructMap() {
  const ps = matrixNodes().slice(0, 12);
  const rays = Array.from({ length: 17 }, (_, i) => -320 + i * 80).map((x) => `M${pathNum(320 + (x - 320) * 0.12)} 150 L${x} 360`).join(" ");
  const rungs = [0.06, 0.16, 0.3, 0.5, 0.76].map((t) => `M0 ${pathNum(150 + 210 * t)} H640`).join(" ");
  const nodes = ps.map((p, i) => {
    const at = matrixNodePlace(i, ps.length);
    const h = matrixNodeHealth(p);
    return `<g class="mx-node${p.current ? " mx-here" : ""}" data-mx-project="${esc(p.root)}"><path class="mx-stand" d="M${pathNum(at.x)} ${at.y - 18} V${at.y + 6}"/><rect class="mx-node-b" x="${pathNum(at.x - 34)}" y="${at.y - 62}" width="68" height="44" rx="3"/><text class="mx-node-g" x="${pathNum(at.x)}" y="${at.y - 35}">${matrixRun(matrixRandom(matrixHash(p.root) + 1), 4)}</text>${matrixCells(at.x, at.y + 10, h.share)}<text class="mx-node-l" x="${pathNum(at.x)}" y="${at.y + 36}">${esc(String(p.name).split("/").pop().slice(0, 16))}</text></g>`;
  }).join("");
  return `<svg class="mx-construct" viewBox="0 0 640 360" aria-hidden="true" focusable="false"><g class="mx-field">${matrixField(11, 640, 150, 26)}</g><path class="mx-floor" d="${rays} ${rungs}"/><path class="mx-horizon" d="M0 150 H640"/>${nodes}</svg>`;
}

/** Level 0's text: every project as a terminal to enter, the open one marked, and a note when only it is known. */
export function matrixConstructPanel() {
  const ps = matrixNodes();
  const items = ps.map((p) => {
    const h = matrixNodeHealth(p);
    return `<li class="mx-card mx-proj${p.current ? " mx-here" : ""}"><button type="button" class="mx-go" data-mx-to="1"${p.root ? ` data-mx-project="${esc(p.root)}"` : ""}${p.current ? ' aria-current="true"' : ""}><span class="mx-go-t">${esc(p.name)}</span><span class="mx-go-s">${p.current ? "You are here · " : ""}${p.sessions == null ? "" : `${p.sessions} ${p.sessions === 1 ? "session" : "sessions"} · `}${esc(h.text)}</span></button></li>`;
  }).join("");
  const note = matrixWorld.projects.length > 1 ? "" : `<p class="meta mx-note">Only this project is listed here. Other projects appear as terminals once Wit has read their Claude Code sessions.</p>`;
  return `<section class="mx-panel" aria-labelledby="mx-ph"><h2 id="mx-ph">Projects on this machine</h2><ul class="mx-cards">${items}</ul>${note}</section>`;
}

// ---------- level 1: the Mainframe ----------
/**
 * A view's verdict on the Mainframe: what was read for it (the open view live), else not read yet.
 * On a tab with Views the open View live, unless another View read this visit needs a look more.
 */
function matrixTermOf(view, current, m) {
  const memo = matrixMemoOf(view);
  if (view === current && m && !m.loading) {
    const live = { headline: m.headline, worst: matrixWorst(m.keyNumbers), read: true };
    return PICS[view] && memo && SEVERITY[memo.worst] > SEVERITY[live.worst] ? { headline: memo.headline, worst: memo.worst, read: true } : live;
  }
  return memo ? { headline: memo.headline, worst: memo.worst, read: true } : { headline: null, worst: "unknown", read: false };
}


/** Level 1's picture: every view as a grid of terminals, a signal bar per step of how much each needs a look. */
export function matrixMainframeMap(view, m) {
  const terms = VIEWS.map((v, n) => {
    const x = 40 + (n % 5) * 148;
    const y = 40 + Math.floor(n / 5) * 190;
    const r = matrixTermOf(v.key, view, m);
    const rand = matrixRandom(matrixHash(v.key));
    const rows = [0, 1, 2].map((j) => `<text class="mx-term-g" x="${x + 12}" y="${y + 74 + j * 20}">${matrixRun(rand, 7 - j * 2)}</text>`).join("");
    const bars = Array.from({ length: 1 + SEVERITY[r.worst] }, (_, j) => `<rect class="mx-bar" x="${x + 12 + j * 14}" y="${y + 156 - 10 - j * 8}" width="10" height="${10 + j * 8}"/>`).join("");
    return `<g class="mx-term mx-t-${r.worst}${v.key === view ? " mx-here" : ""}${r.read ? "" : " mx-unread"}" data-mx-focus="${v.key}"><rect class="mx-term-b" x="${x}" y="${y}" width="132" height="170" rx="4"/><path class="mx-term-bar" d="M${x} ${y + 22} H${x + 132}"/><text class="mx-term-l" x="${x + 12}" y="${y + 46}">${esc(v.label)}</text>${rows}${bars}</g>`;
  }).join("");
  // Five terminals to a row; the picture is as tall as its rows.
  const h = 60 + Math.ceil(VIEWS.length / 5) * 190;
  return `<svg class="mx-mainframe" viewBox="0 0 800 ${h}" aria-hidden="true" focusable="false"><g class="mx-field">${matrixField(21, 800, h, 34)}</g>${terms}</svg>`;
}

/**
 * A terminal as the briefing reads it (OVER-1): the tab whose page is this view, its band (none is
 * good: nothing to act on), its line as text, and below the button its parts (briefTabParts): the #n
 * links made from the tab's item ids and what it can't rank. Null when the briefing isn't read or
 * names no tab for the view.
 */
function matrixBriefTerm(key, b) {
  const t = b?.tabs.find((x) => x.page.view === key);
  if (!t) return null;
  const parts = briefTabParts(b, t);
  const refs = parts.items.length ? `In the briefing: ${parts.refs}` : "";
  return { headline: t.line, worst: t.band ?? "good", read: true, brief: refs || parts.why ? `<p class="mx-brief">${refs}${parts.why}</p>` : "" };
}

/** Level 1's text: each view as a terminal to enter, with its verdict (glyph and word) and headline (or its question, not read yet); on Overview, each read from the briefing where it names the view. */
export function matrixMainframePanel(view, m) {
  const items = VIEWS.map((v) => {
    const r = matrixBriefTerm(v.key, m?.briefing) ?? matrixTermOf(v.key, view, m);
    const word = r.read ? BAND_WORD[r.worst] ?? "Read in context" : "Not read yet";
    return `<li class="mx-card mx-t-${r.worst}${v.key === view ? " mx-here" : ""}"><button type="button" class="mx-go" data-mx-to="2" data-mx-focus="${v.key}"${v.key === view ? ' aria-current="true"' : ""}><span class="mx-go-t"><span class="mx-mark" aria-hidden="true">${MATRIX_MARK[r.worst]}</span>${esc(v.label)} <span class="mx-go-v">${esc(word)}</span></span><span class="mx-go-s">${esc(r.headline ?? v.question)}</span></button>${r.brief ?? ""}</li>`;
  }).join("");
  return `<section class="mx-panel" aria-labelledby="mx-ch"><h2 id="mx-ch">The project's ${MATRIX_COUNT.toLowerCase()} views</h2><ul class="mx-cards mx-terms">${items}</ul><p class="meta mx-note">Views you have not opened this visit show their question; enter one to read it.</p></section>`;
}

// ---------- level 2: the Operator (Classic's level, as signals) ----------
/** How long a signal's column is: the more it needs a look, the longer it falls. */
const matrixSigLen = (verdict) => [4, 6, 9, 12][SEVERITY[verdict]];

/**
 * The Operator's picture: a field of rain with one bright column per key number, as long as it needs
 * a look, its numbered head at the foot. A picture only: aria-hidden, nothing in it is a control (a
 * column names its metric for the pointer's way in).
 */
export function matrixSignal(view, m) {
  const nums = m.keyNumbers;
  const rand = matrixRandom(matrixHash(view));
  const sigs = nums.map((k, i) => {
    const x = nums.length > 1 ? 150 + (i * 340) / (nums.length - 1) : 320;
    const len = matrixSigLen(k.verdict);
    const open = k.open ? " mx-open" : "";
    return `<g class="mx-sig mx-p-${esc(k.verdict)}${open}" data-mx-focus="${esc(k.id)}"><text class="mx-col mx-sig-col" x="${pathNum(x)}" y="${268 - len * 20}">${matrixRun(rand, len)}</text>${k.open ? `<rect class="mx-halo" x="${pathNum(x - 26)}" y="270" width="52" height="52" rx="4"/>` : ""}<rect class="mx-head" x="${pathNum(x - 19)}" y="277" width="38" height="38" rx="3"/><text class="mx-head-n" x="${pathNum(x)}" y="302">${i + 1}</text></g>`;
  }).join("");
  return `<svg class="mx-signal" viewBox="0 0 640 360" aria-hidden="true" focusable="false"><g class="mx-field">${matrixField(matrixHash(`${view}:field`), 640, 360, 28)}</g><path class="mx-base" d="M60 333 H580"/>${sigs}</svg>`;
}

/** The trace: each key number as a terminal line (number, name, value, glyph and word), then what to do next. */
export function matrixTrace(view, m) {
  if (!m.keyNumbers.length) return "";
  const first = m.actions[0];
  // On Overview the next thing is the briefing's #1, as every design ranks it.
  const top = m.briefing?.items[0];
  const brief = top ? `Briefing #1: ${top.title} (${top.tier === 1 ? top.impact : top.expectedUsdMonth != null ? `≈$${Math.round(top.expectedUsdMonth)} a month expected` : "not priced"})` : null;
  // A signal still waiting for its answer (Overview's briefing tiles, PERF-6) is not read yet, as its tile says: no value, no band word.
  const said = (k) => (k.pending ? '<span class="mx-lv">Not read yet</span>' : `<span class="mx-lv">${esc(k.display)}</span><span class="mx-lw"><span aria-hidden="true">${MATRIX_MARK[k.verdict]}</span> ${esc(BAND_WORD[k.verdict] ?? "Not judged")}</span>`);
  const lines = m.keyNumbers.map((k, i) => `<li class="mx-line mx-p-${esc(k.verdict)}"><span class="mx-ln" aria-hidden="true">${matrixPad(i + 1)}</span><span class="mx-lk">${esc(k.label)}</span>${said(k)}</li>`).join("");
  const next = `<li class="mx-line mx-next"><span class="mx-ln" aria-hidden="true">&gt;</span><span class="mx-lk">Next</span><span class="mx-lv">${brief ? esc(brief) : first ? `${esc(first.what)} (${esc(first.impact)})` : "Read the code for the full detail."}</span></li>`;
  return `<section class="mx-trace" aria-labelledby="mx-trace-${esc(view)}"><h2 id="mx-trace-${esc(view)}">Trace</h2><ol class="mx-lines">${lines}${next}</ol></section>`;
}

const matrixStatusWord = { suggested: "Suggested", applied: "Applied", measuring: "Measuring", worked: "Worked", didnt: "Didn't help", measured: "Measured", dismissed: "Dismissed" };
/** Anomalies: the view's actions (findings with a fix), where Classic's summary does not already list them; status as a glyph and a word. */
export function matrixAnomalies(view, m) {
  if (view === "overview" || view === "improvements" || !m.actions.length) return "";
  const name = (id) => m.keyNumbers.find((k) => k.id === id)?.label ?? id;
  const items = m.actions.map((a) => `<li class="mx-flag mx-f-${esc(a.status)}"><span class="mx-flag-g" aria-hidden="true">${MATRIX_FLAG[a.status] ?? "○"}</span><span class="mx-flag-b"><b>${esc(a.what)}</b> <span class="mx-flag-s">${esc(matrixStatusWord[a.status] ?? a.status)}</span><span class="meta">${esc(a.impact)}${a.metric ? ` · on ${esc(name(a.metric))}` : ""}</span></span></li>`);
  return `<section class="mx-flags" aria-labelledby="mx-flags-${esc(view)}"><h2 id="mx-flags-${esc(view)}">Anomalies</h2><ul>${items.join("")}</ul><p class="meta">Open a signal above for its fix.</p></section>`;
}

/** The signals counted by band, in words: "4 signals · 1 bad · 2 need a look". */
const MATRIX_TALLY = { bad: "bad", warn: (n) => (n === 1 ? "needs a look" : "need a look"), good: "good" };
function matrixTally(nums) {
  const parts = tallyOf(nums.map((k) => k.verdict), MATRIX_TALLY).map(([, t]) => t);
  return `<p class="mx-tally">${countOf(nums.length, "signal")}${parts.map((x) => ` · ${x}`).join("")}</p>`;
}

/** The key numbers as numbered cards (the columns' text equivalent, and the Why? and ⓘ controls); each carries its value for the decode. */
function matrixCards(m, compact = false) {
  // A number still waiting for its answer (PERF-6) carries no value to decode.
  const cards = m.keyNumbers.map((k, i) => `<li class="mx-pm"${k.pending ? "" : ` data-mx-display="${esc(k.display)}"`}><span class="mx-badge mx-b-${esc(k.verdict)}" aria-hidden="true">${i + 1}</span>${numberTile({ id: k.id, name: k.label, display: k.display, status: k.verdict, trend: k.trend, value: k.value, pending: k.pending }, k.open)}</li>`).join("");
  return `<ol class="mx-pms${compact ? " mx-pms-s" : ""}" aria-label="${compact ? "Nearby: the view's key numbers" : "Signals: the key numbers"}">${cards}</ol>`;
}

/** The details control in Matrix's words: down into the code, or back up from it (Classic's data-act). */
function matrixDetailsBtn(view, m) {
  if (!m.details.toggle) return "";
  const open = m.details.open;
  return `<button type="button" class="btn mx-descend" data-act="details" aria-expanded="${open}" aria-controls="det-${esc(view)}">${open ? `Back to ${m.why.metric ? "the Source" : "the Operator"} · Hide details` : "Read the code · Show details"}</button>`;
}
const matrixNotes = (m) => (m.briefingParts ? `<div class="mx-notes">${briefFor(m.briefingParts, MATRIX_BRIEF)}</div>` : m.extraHtml ? `<div class="mx-notes">${cvFramed("matrix", m)}</div>` : "");

/** The terminal card over the picture: prompt line, lens note, headline, a line of context and the coach line. */
function matrixLoc(eyebrow, m, extra = "") {
  return `<div class="mx-loc"><p class="mx-eyebrow"><span class="mx-cur" aria-hidden="true"></span>${esc(eyebrow)}</p>${m.lens}<p class="headline">${m.headlineHtml}</p>${m.alert}${extra}${m.coachLine ? `<p class="coach-line"><a href="#coach">${esc(m.coachLine)}</a></p>` : ""}</div>`;
}

// ---------- level 3: the Source ----------
/** The Source's picture: the metric as a core of nested frames in the rain, its neighbours as nodes wired to it. */
export function matrixSourceMap(m, id) {
  const k = m.keyNumbers.find((n) => n.id === id);
  const verdict = k ? k.verdict : "unknown";
  const others = m.keyNumbers.filter((n) => n.id !== id).map((n, i, all) => {
    const a = Math.PI * (0.18 + (0.64 * (i + 0.5)) / Math.max(1, all.length)) * 2;
    const x = 320 + 220 * Math.sin(a);
    const y = 150 - 105 * Math.cos(a);
    return `<g class="mx-near mx-p-${esc(n.verdict)}" data-mx-focus="${esc(n.id)}"><path class="mx-link" d="M320 150 L${pathNum(x)} ${pathNum(y)}"/><rect class="mx-near-b" x="${pathNum(x - 15)}" y="${pathNum(y - 15)}" width="30" height="30" rx="3"/></g>`;
  }).join("");
  const rings = [64, 46, 30].map((r) => `<rect class="mx-core-r" x="${320 - r}" y="${150 - r}" width="${r * 2}" height="${r * 2}" rx="4"/>`).join("");
  return `<svg class="mx-source-map" viewBox="0 0 640 300" aria-hidden="true" focusable="false"><g class="mx-field">${matrixField(matrixHash(`${id}:source`), 640, 300, 30)}</g>${others}<g class="mx-core mx-p-${esc(verdict)}">${rings}<rect class="mx-head" x="302" y="132" width="36" height="36" rx="3"/></g></svg>`;
}

/** A metric's bands in words, from its definition: where good ends and where it turns bad. */
export function matrixBands(def) {
  const b = def?.bands;
  if (!b) return "This number has no bands: read it against its trend and its neighbours.";
  const dir = def.direction === "lower" ? "at most" : "at least";
  const t = (v) => fmtMetric(def, v);
  if ("elite" in b) return `Elite ${dir} ${t(b.elite)}, high ${dir} ${t(b.high)}, medium ${dir} ${t(b.medium)}; anything else is low.`;
  return `Good ${dir} ${t(b.good)}, worth a look ${dir} ${t(b.ok)}; anything else needs attention.`;
}

/** The Source's facts: the value, its verdict (glyph and word) and trend, the definition and how sure the reading is. */
export function matrixSourceFacts(m, def, id) {
  const k = m.keyNumbers.find((n) => n.id === id) ?? null;
  const v = k?.verdict ?? "unknown";
  const verdict = k ? BAND_WORD[v] ?? "Read in context" : "Not a key number of this view";
  const trend = !k?.trend ? "No trend: too few points in this range" : k.trend.dir === "flat" ? "Flat over the range" : `${k.trend.dir === "up" ? "Rising" : "Falling"} ${pctText(k.trend.pct)} over the range`;
  const sure = k?.value == null ? "No data yet in this range, so there is nothing to be sure of." : "Measured from this range's data. No interval is computed for this number; read it against its bands.";
  const better = def ? (def.direction === "neutral" ? "read in context" : `${def.direction} is better`) : "–";
  return `<section class="mx-panel mx-facts" aria-labelledby="mx-fh"><h2 id="mx-fh">${esc(def?.name ?? id)}</h2><dl class="mx-dl"><div><dt>Now</dt><dd><b class="mx-big">${esc(k?.display ?? "–")}</b> <span class="mx-verdict mx-v-${esc(v)}"><span aria-hidden="true">${MATRIX_MARK[v]}</span> ${esc(verdict)}</span></dd></div><div><dt>Trend</dt><dd>${esc(trend)}</dd></div><div><dt>What it is</dt><dd>${esc(def?.definition ?? "Its definition is still loading.")}</dd></div><div><dt>Formula</dt><dd><code>${esc(def?.formula ?? "–")}</code></dd></div><div><dt>Bands</dt><dd>${esc(matrixBands(def))} <span class="meta">(${esc(better)})</span></dd></div><div><dt>How sure</dt><dd>${esc(sure)}</dd></div></dl></section>`;
}

// ---------- level 4: the Code ----------
/** The Code's picture: one block of code per detail section, its lines indented as code is. */
export function matrixCodeMap(m) {
  const secs = m.details.sections;
  const w = 600 / Math.max(1, secs.length);
  const blocks = secs.map((s, i) => {
    const x = 20 + i * w;
    const rand = matrixRandom(matrixHash(s.key));
    const lines = Array.from({ length: 9 }, (_, j) => {
      const indent = [0, 1, 2, 2, 1, 2, 3, 1, 0][j];
      const len = (0.35 + rand() * 0.5) * (w - 52 - indent * 14);
      return `<rect class="mx-code-l${j % 4 === 0 ? " mx-kw" : ""}" x="${pathNum(x + 34 + indent * 14)}" y="${66 + j * 21}" width="${pathNum(len)}" height="7" rx="2"/><text class="mx-ln-n" x="${pathNum(x + 24)}" y="${73 + j * 21}">${j + 1}</text>`;
    }).join("");
    return `<g class="mx-block"><rect class="mx-block-b" x="${pathNum(x + 6)}" y="20" width="${pathNum(w - 12)}" height="248" rx="4"/><text class="mx-block-l" x="${pathNum(x + 18)}" y="44">${esc(s.label)}</text>${lines}</g>`;
  }).join("");
  return `<svg class="mx-code-map" viewBox="0 0 640 280" aria-hidden="true" focusable="false">${blocks}</svg>`;
}
/** The Code's text: each section of the details, a button that takes you to it. */
function matrixCodePanel(view, m) {
  const items = m.details.sections.map((s, i) => `<li><button type="button" class="mx-go mx-lot-b" data-mx-jump="v-${esc(s.key)}"><span class="mx-go-n" aria-hidden="true">${matrixPad(i + 1)}</span><span class="mx-go-t">${esc(s.label)}</span><span class="mx-go-s">Its charts and tables, below</span></button></li>`).join("");
  return `<section class="mx-panel" aria-labelledby="mx-dh-${esc(view)}"><h2 id="mx-dh-${esc(view)}">The code: ${esc(m.label)}'s series and tables</h2><ul class="mx-lots">${items}</ul></section>`;
}

// ---------- level 5: the Wire ----------
/**
 * A Wire's items: the cached entry for this view, metric and scope, or a new one that starts loading
 * through `load` (ctx.items). When it settles the page is drawn again (matrixWorld.page.rerender). No
 * loader (not connected) is an error at once.
 */
export function matrixWireEntry(view, metric, load) {
  const key = `${matrixScopeKey(matrixState())}|${view}|${metric ?? ""}`;
  const have = matrixWorld.wire.get(key);
  if (have) return have;
  if (typeof load !== "function") {
    const e = { status: "error", error: "Wit isn't connected." };
    matrixWorld.wire.set(key, e);
    return e;
  }
  const entry = { status: "loading" };
  matrixWorld.wire.set(key, entry);
  const done = (patch) => { Object.assign(entry, patch); matrixWorld.page?.rerender(); };
  Promise.resolve().then(() => load(view, metric)).then((list) => done({ status: "ok", list }), (err) => done({ status: "error", error: String(err?.message ?? err) }));
  return entry;
}
/** Forgets every Wire's items, so the next visit reads them afresh. */
export const matrixWireForget = () => matrixWorld.wire.clear();

/** The Wire's picture: a log streaming past, one line per item (a dozen at most), the cursor at its end. */
export function matrixWireMap(n) {
  const rand = matrixRandom(n + 5);
  const k = Math.min(12, n);
  // The items are the bright lines; the rest of the screen is the log's faint backlog.
  const lines = Array.from({ length: 12 }, (_, i) => `<text class="mx-wt${i < k ? "" : " mx-wt-f"}" x="20" y="${21 + i * 12}">${matrixRun(rand, 4)}</text><rect class="${i < k ? "mx-wl" : "mx-wl-f"}" x="78" y="${14 + i * 12}" width="${pathNum(160 + rand() * 360)}" height="6" rx="2"/>`).join("");
  return `<svg class="mx-wire-map" viewBox="0 0 640 160" preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false"><g class="mx-field">${matrixField(31 + n, 640, 160, 30)}</g>${lines}<rect class="mx-cursor" x="78" y="${14 + k * 12}" width="9" height="9"/></svg>`;
}

/** The selected row's card (i is a row of the list): each column's value, its reason and a link to open it, when it has them. */
function matrixRowCard(list, i) {
  const row = list.rows[i];
  const cells = list.columns.map((c, j) => `<div><dt>${esc(c)}</dt><dd>${esc(row.cells[j] ?? "")}</dd></div>`).join("");
  return `<section class="mx-panel mx-row-card" aria-labelledby="mx-rh"><h3 id="mx-rh">Row ${i + 1} of ${list.rows.length}</h3><dl class="mx-dl">${cells}${row.why ? `<div><dt>Why it is here</dt><dd>${esc(row.why)}</dd></div>` : ""}</dl>${row.href ? `<a class="btn mx-open-row" href="${esc(row.href)}">Open it in its view</a>` : ""}</section>`;
}

/**
 * The Wire's table: the items' title and count, columns and rows (plain text from Wit, escaped here),
 * each row's first cell a button (one tab stop; arrows walk the rows), the selected row's card and
 * "more" when the list was cut. Loading, error (not connected, or an exported snapshot) and empty say so.
 * @param {string} view
 * @param {any} entry
 * @param {number | null} [sel]
 * @param {boolean} [live] whether its lines may speak: false on Code in History, whose stage holds the one live region (UX-26)
 */
export function matrixWireTable(view, entry, sel = null, live = true) {
  const st = live ? ' role="status"' : "";
  if (entry.status === "loading") return `<section class="mx-panel mx-wire"${live ? ' aria-busy="true"' : ""} aria-labelledby="mx-sh"><h2 id="mx-sh">The wire</h2><p class="mx-st-msg"${st}>Reading the items behind these numbers…</p><div class="mx-skel" aria-hidden="true"><span></span><span></span><span></span></div></section>`;
  if (entry.status === "error") return `<section class="mx-panel mx-wire mx-st-err" aria-labelledby="mx-sh"><h2 id="mx-sh">The wire</h2><p class="mx-st-msg"${st}>The items are read live from Wit on your machine, and this page can't reach it (an exported snapshot, or Wit isn't running), so there are none to show here.</p><p class="meta">${esc(entry.error)}</p><button type="button" class="btn" id="mx-retry" data-mx-retry="${esc(view)}">Try again</button></section>`;
  const list = entry.list;
  if (!list.rows.length) return `<section class="mx-panel mx-wire" aria-labelledby="mx-sh"><h2 id="mx-sh">${esc(list.title || "The wire")}</h2><p class="mx-st-msg"${st}>Nothing here in this range: no ${esc((list.title || "items").toLowerCase())} to list.</p></section>`;
  const on = sel != null && sel < list.rows.length ? sel : null;
  const tab = on ?? 0;
  const head = list.columns.map((c) => `<th scope="col">${esc(c)}</th>`).join("");
  const rows = list.rows.map((r, i) => `<tr class="mx-tr${i === on ? " mx-sel" : ""}"${i === on ? ' aria-selected="true"' : ""}><td><button type="button" class="mx-row" id="mx-row-${i}" data-mx-row="${i}" aria-pressed="${i === on}" tabindex="${i === tab ? 0 : -1}">${esc(r.cells[0] ?? "")}</button></td>${r.cells.slice(1).map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("");
  const more = list.more ? `<p class="meta mx-more">and ${list.more} more not listed here: the full list is in the view's details (one level up).</p>` : "";
  return `<section class="mx-panel mx-wire" aria-labelledby="mx-sh"><h2 id="mx-sh">${esc(list.title)}</h2><p class="meta">${list.rows.length} ${list.rows.length === 1 ? "item" : "items"}${list.more ? `, ${list.more} more` : ""}. Use the arrow keys to walk the rows; Enter selects one.</p><div class="mx-items-wrap"><table class="mx-items"><caption class="sr">${esc(list.title)}</caption><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>${more}${on == null ? "" : matrixRowCard(list, on)}</section>`;
}

// ---------- the chrome every level shares ----------
/** The path from the Construct to here: each level above a button that goes back to it, this one marked. */
export function matrixBreadcrumb(view, level, m, ctx) {
  const viewLabel = VIEWS.find((v) => v.key === view)?.label ?? view;
  const metric = m?.why?.metric ? m.keyNumbers.find((k) => k.id === m.why.metric)?.label ?? byId(ctx?.defs, m.why.metric)?.name ?? m.why.metric : null;
  const proj = matrixNodes().find((p) => p.current)?.name ?? "This project";
  const parts = [["Construct", 0], [proj, 1], [viewLabel, 2], [metric ?? "Source", 3], ["Code", 4], ["Wire", 5]].slice(0, level + 1);
  const li = parts.map(([t, n]) => (n === level ? `<li><span aria-current="location">${esc(t)}</span></li>` : `<li><button type="button" class="mx-crumb" data-mx-to="${n}">${esc(t)}</button></li>`)).join("");
  return `<nav class="mx-crumbs" aria-label="Depth path"><ol>${li}</ol></nav>`;
}

/** Where the gauge's marker sits: the level and the zoom within it, top (Construct) to bottom (Wire), as a percentage. */
const matrixGaugeAt = (level, f) => `${pathNum(((level + clamp(f, 0, 1)) / MATRIX_LEVELS.length) * 100)}%`;

/** The depth gauge: the six levels top to bottom, each a button that goes there, this one marked; the marker shows the zoom within it. */
export function matrixGauge(view, level, f) {
  const r = matrixRange(view);
  const marks = MATRIX_LEVELS.map((l, n) => {
    const here = n === level;
    const off = n > r.max;
    return `<li class="mx-rung${here ? " mx-on" : ""}"><button type="button" class="mx-rung-b" data-mx-to="${n}"${here ? ' aria-current="step"' : ""}${off ? " disabled" : ""}><span class="mx-rung-l">${l.label}</span><span class="sr">: ${l.hint}${off ? " (not here)" : ""}</span><span class="mx-rung-e" aria-hidden="true">${l.depth}</span></button></li>`;
  }).join("");
  return `<div class="mx-gauge"><p class="mx-gauge-h" id="mx-gauge-h-${esc(view)}">Depth</p><ol aria-labelledby="mx-gauge-h-${esc(view)}">${marks}</ol><span class="mx-gauge-at" aria-hidden="true" style="--mx-at:${matrixGaugeAt(level, f)}"></span></div>`;
}

/** One pill: its colour, what it does (data), and its words (the button's name). */
const matrixPill = (kind, data, sub) => `<button type="button" class="mx-pill mx-${kind}" id="mx-${kind}" ${data}><span class="mx-pill-i" aria-hidden="true"></span><span class="mx-pill-t">${kind === "red" ? "Red" : "Blue"} pill</span><span class="mx-pill-s">${sub}</span></button>`;

/**
 * The two-choice for depth: the blue pill goes back (straight to the Operator's summary from below it,
 * up one level above it), the red pill goes one level deeper; each says where in its own words, and a
 * disabled end says why. Then the pan pad.
 */
export function matrixPills(view, level) {
  const r = matrixRange(view);
  const up = level > MATRIX_DEFAULT ? MATRIX_DEFAULT : level - 1;
  const blue = level > r.min ? matrixPill("blue", `data-mx-to="${up}"`, level > MATRIX_DEFAULT ? "Back to: Operator summary" : `Up: ${MATRIX_LEVELS[up].label}`) : matrixPill("blue", "disabled", "Already at the Construct");
  const red = level < r.max ? matrixPill("red", 'data-mx-step="1"', `Deeper: ${MATRIX_LEVELS[level + 1].label}`) : matrixPill("red", 'data-mx-step="1" disabled', level === MATRIX_LEVELS.length - 1 ? "Already at the Wire" : "The Glossary goes no deeper");
  const pan = [["u", "↑", "Pan up"], ["l", "←", "Pan left"], ["r", "→", "Pan right"], ["d", "↓", "Pan down"]].map(([d, g, t]) => `<button type="button" class="mx-pan mx-pan-${d}" id="mx-pan-${d}" data-mx-pan="${d}" aria-label="${t}"><span aria-hidden="true">${g}</span></button>`).join("");
  return `<div class="mx-pills" role="group" aria-label="Choose your depth">${blue}${red}</div><div class="mx-pad" role="group" aria-label="Pan">${pan}</div>`;
}

/** The status line: where you are, in words (the scene's label). */
export const matrixStatusText = (view, level, m) => `Depth: ${MATRIX_LEVELS[level].label}, ${level === 0 ? "every project" : level === 1 ? "this project" : VIEWS.find((v) => v.key === view)?.label ?? view}${level === 3 && m?.why?.metric ? `, ${m.keyNumbers.find((k) => k.id === m.why.metric)?.label ?? m.why.metric}` : ""}`;

const MATRIX_HINT = "Scroll or pinch to go deeper · drag to pan · double-click to enter · Esc to go up";

/** The screen: the focusable stage (picture, camera), the terminal card over it, and the controls. */
function matrixViewport(view, level, picture, loc, cam) {
  const L = MATRIX_LEVELS[level];
  return `<div class="mx-viewport mx-vp-${L.key}"><div class="mx-stage" id="mx-stage" tabindex="0" role="group" aria-roledescription="terminal" aria-label="${esc(`${L.label} terminal. + and − go deeper or up, arrows pan, Enter goes deeper, Escape goes up.`)}"><div class="mx-layer" style="transform:${matrixTransform(cam)}">${picture}</div></div>${loc}<div class="mx-ctl">${matrixPills(view, level)}${matrixGauge(view, level, cam.f)}</div><p class="mx-hint" aria-hidden="true">${MATRIX_HINT}</p></div>`;
}

// ---------- the view at its level ----------
const matrixFirstMetric = (m) => [...m.keyNumbers].sort((a, b) => SEVERITY[b.verdict] - SEVERITY[a.verdict])[0]?.id ?? null;

/** Each level's picture, terminal card and panels. */
function matrixLevelBody(view, level, m, ctx) {
  const L = MATRIX_LEVELS[level].label;
  if (level === 0) {
    const n = matrixNodes().length;
    return { picture: matrixConstructMap(), loc: `<div class="mx-loc"><p class="mx-eyebrow"><span class="mx-cur" aria-hidden="true"></span>Construct · every project</p><p class="mx-loc-t">${n} ${n === 1 ? "project" : "projects"} on this machine</p><p class="meta">Choose one to enter its views.</p></div>`, panels: matrixConstructPanel() };
  }
  if (level === 1) {
    const proj = matrixNodes().find((p) => p.current)?.name ?? "This project";
    return { picture: matrixMainframeMap(view, m), loc: `<div class="mx-loc"><p class="mx-eyebrow"><span class="mx-cur" aria-hidden="true"></span>Mainframe · ${esc(proj)}</p><p class="mx-loc-t">${MATRIX_COUNT} views, ${MATRIX_COUNT.toLowerCase()} terminals</p><p class="meta">The more signal bars, the more a view needs a look.</p></div>`, panels: matrixMainframePanel(view, m) };
  }
  const label = `${L} · ${m.label}`;
  if (level === MATRIX_DEFAULT) {
    return {
      picture: matrixSignal(view, m),
      loc: matrixLoc(label, m, matrixTally(m.keyNumbers)),
      panels: `${matrixCards(m)}${matrixTrace(view, m)}${matrixAnomalies(view, m)}${matrixNotes(m)}${matrixDetailsBtn(view, m)}`,
    };
  }
  if (level === 3) {
    // An open Why? always has its definition (nav.js whyPanel draws none without one).
    const def = byId(ctx.defs, m.why.metric);
    return {
      picture: matrixSourceMap(m, m.why.metric),
      loc: matrixLoc(`${label} · ${def.name}`, m),
      panels: `<div class="mx-source-grid">${matrixSourceFacts(m, def, m.why.metric)}<div class="mx-why">${m.why.html}</div></div>${matrixCards(m, true)}${matrixNotes(m)}<div class="mx-acts">${matrixDetailsBtn(view, m)}</div>`,
    };
  }
  if (level === 4) {
    return {
      picture: matrixCodeMap(m),
      loc: matrixLoc(label, m, `<p class="meta">${m.details.sections.map((s) => esc(s.label)).join(" · ")}</p>`),
      panels: `${matrixCodePanel(view, m)}${matrixCards(m, true)}${m.why.html ? `<div class="mx-why">${m.why.html}</div>` : ""}${matrixNotes(m)}<div class="mx-acts">${matrixDetailsBtn(view, m)}<button type="button" class="btn mx-descend mx-to-wire" data-mx-to="5">Down to the Wire · the items</button></div>`,
    };
  }
  const entry = matrixWireEntry(view, ctx.metric ?? null, ctx.items);
  const sel = matrixParseAlt(ctx.alt)?.focus ?? null;
  const n = entry.status === "ok" ? entry.list.rows.length : 0;
  return { picture: matrixWireMap(n), loc: matrixLoc(label, m, `<p class="meta">${entry.status === "ok" ? `${esc(entry.list.title)}: ${n} ${n === 1 ? "item" : "items"}` : "The items behind the numbers"}</p>`), panels: matrixWireTable(view, entry, sel, m.headlineLive) };
}

/** A view at its level, or null (Classic's skeleton) while a numbers level is still loading. */
function matrixPresent(view, m, ctx) {
  if (view === "glossary") return null;
  const level = matrixLevelOf(view, ctx, m);
  if (m.loading && level >= MATRIX_DEFAULT) return null;
  if (!m.loading) matrixRemember(view, m);
  const was = matrixWorld.lastLevel.get(view);
  matrixWorld.lastLevel.set(view, level);
  if (level === 5 && was !== 5) matrixWireForget();
  const focus = level === 3 ? m.why.metric : level === 5 ? matrixParseAlt(ctx.alt)?.focus ?? null : null;
  const cam = matrixCamOf(matrixCamKey(view, level, focus));
  const b = matrixLevelBody(view, level, m, ctx);
  return `${matrixViewport(view, level, b.picture, b.loc, cam)}<div class="mx-panels">${b.panels}</div>`;
}

const matrixAcquire = `<div class="mx-acquire" aria-hidden="true"><span class="mx-acq-g">${MATRIX_KANA.slice(0, 14)}</span><span>Decoding the signal…</span></div>`;
/**
 * The scene: a labelled region at its level (the breadcrumb and the status line above the screen),
 * marked with what the wiring needs (view, level, the camera's key, the key number the Source opens
 * first). While a numbers level loads, the "decoding" overlay over Classic's skeleton.
 */
function matrixFrame(view, html, ctx, model) {
  const level = matrixLevelOf(view, ctx, model);
  const body = model.loading && level >= MATRIX_DEFAULT ? `${matrixAcquire}${html}` : html;
  const focus = level === 3 ? model.why.metric : level === 5 ? matrixParseAlt(ctx.alt)?.focus ?? null : null;
  const first = model.loading ? null : matrixFirstMetric(model);
  const status = matrixStatusText(view, level, model);
  return `<section class="mx-scene mx-l${level}" data-mx-view="${esc(view)}" data-mx-level="${level}" data-mx-cam="${esc(matrixCamKey(view, level, focus))}"${first ? ` data-mx-first="${esc(first)}"` : ""} aria-labelledby="mx-status-${esc(view)}"><div class="mx-top">${matrixBreadcrumb(view, level, model, ctx)}<p class="mx-status" id="mx-status-${esc(view)}">${esc(status)}<span class="mx-eye" aria-hidden="true"> · depth ${MATRIX_LEVELS[level].depth}</span></p></div>${body}</section>`;
}

// ---------- the wiring (mount) ----------
const MATRIX_PAN_STEP = 48;
const MATRIX_PAN_DIR = { u: [0, 1], d: [0, -1], l: [1, 0], r: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [1, 0], ArrowRight: [-1, 0] };
const MATRIX_FLY = { duration: 620, easing: "cubic-bezier(.5,0,.2,1)" };

/**
 * The page's wiring while Matrix is the design: the rain behind the page; wheel and pinch zoom the
 * picture (crossing a level goes there), dragging pans it, a double-click (or a click on a node) goes in
 * there, + − and the arrows work on the focused picture, Esc and Backspace go up a level, and the Wire's
 * rows walk by arrow keys. After each draw it compares the level with the last: a change dissolves (a Web
 * Animation from the point you chose; none under reduced motion) and is announced, and the Operator's
 * numbers decode when they arrive; a live re-render at the same level does nothing.
 * Returns the dispose that removes every listener, observer, the rain and the announcer.
 */
export function matrixMount(doc, win, page) {
  matrixWorld.page = page;
  const say = doc.createElement("p");
  say.id = "mx-announce";
  say.className = "sr";
  say.setAttribute("role", "status");
  doc.body.appendChild(say);
  const rain = matrixRainStart(doc, win);
  let last = null;
  let shown = null;
  let pending = null;
  let drag = null;
  let swallow = false;
  const motion = () => !win.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const sceneOf = (el) => el?.closest?.(".mx-scene");
  const infoOf = (sc) => ({ sc, view: sc.dataset.mxView, level: Number(sc.dataset.mxLevel), first: sc.dataset.mxFirst ?? null, cam: sc.dataset.mxCam });
  const stageBox = (sc) => sc.querySelector(".mx-stage").getBoundingClientRect();
  const anchorOf = (sc, e) => {
    const r = stageBox(sc);
    return { x: e.clientX - (r.left + r.width / 2), y: e.clientY - (r.top + r.height / 2), w: r.width, h: r.height };
  };
  const apply = (i, cam) => {
    matrixWorld.cams.set(i.cam, cam);
    const layer = i.sc.querySelector(".mx-layer");
    layer.style.transform = matrixTransform(cam);
    i.sc.querySelector(".mx-gauge-at")?.style.setProperty("--mx-at", matrixGaugeAt(i.level, cam.f));
  };
  /** Goes to `to` (a level) or one step (dir) towards `focus`, from `anchor`; a project switches first. */
  const fly = (i, { to = null, dir = 0, focus = null, row = null, anchor = null, keyboard = false, project = null }) => {
    const s = { view: i.view, level: i.level, metric: page.state().metric ?? null, first: i.first, focus, row };
    const patch = to == null ? matrixStepPatch(dir, s) : matrixPatchTo(to, to === 2 && focus ? { ...s, view: focus } : to === 3 && focus ? { ...s, metric: focus } : s);
    if (!patch) return false;
    pending = { anchor, dir: to == null ? dir : Math.sign(to - i.level), keyboard };
    if (project && project !== page.projects().current) page.setProject(project);
    page.go(patch);
    return true;
  };
  const panBy = (i, dx, dy) => {
    const r = stageBox(i.sc);
    apply(i, matrixPan(matrixCamOf(i.cam), dx, dy, r.width, r.height));
  };

  const onClick = (e) => {
    if (swallow) {
      swallow = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const sc = sceneOf(e.target);
    if (!sc) return;
    const i = infoOf(sc);
    const t = e.target.closest("[data-mx-to],[data-mx-step],[data-mx-row],[data-mx-retry],[data-mx-jump],[data-mx-pan],[data-mx-focus],[data-mx-project]");
    if (!t) return;
    const d = t.dataset;
    if (d.mxPan) return panBy(i, ...MATRIX_PAN_DIR[d.mxPan].map((v) => v * MATRIX_PAN_STEP));
    if (d.mxJump) return doc.getElementById(d.mxJump)?.scrollIntoView({ block: "start", behavior: motion() ? "smooth" : "auto" });
    if (d.mxRetry) { matrixWireForget(); return page.rerender(); }
    if (d.mxRow) return page.go({ alt: matrixAltFor(5, Number(d.mxRow) === matrixParseAlt(page.state().alt)?.focus ? null : Number(d.mxRow)) });
    const anchor = t.closest(".mx-stage") ? anchorOf(sc, e) : null;
    if (d.mxStep) return fly(i, { dir: Number(d.mxStep), keyboard: e.detail === 0 });
    if (d.mxTo) return fly(i, { to: Number(d.mxTo), focus: d.mxFocus ?? null, project: d.mxProject ?? null, anchor, keyboard: e.detail === 0 });
    // A node in the picture: go in there; at the Source, a neighbouring node opens that metric instead.
    const hot = { focus: d.mxFocus ?? null, project: d.mxProject ?? null, anchor };
    if (i.level === 3 && hot.focus) return fly(i, { to: 3, ...hot });
    fly(i, { dir: 1, ...hot });
  };
  const onDbl = (e) => {
    const sc = sceneOf(e.target);
    if (!sc || !e.target.closest(".mx-stage")) return;
    const i = infoOf(sc);
    if (Date.now() < matrixCamOf(i.cam).lock) return;
    const hot = e.target.closest("[data-mx-focus],[data-mx-project]");
    fly(i, { dir: 1, focus: hot?.dataset.mxFocus ?? null, project: hot?.dataset.mxProject ?? null, anchor: anchorOf(sc, e) });
  };
  const onWheel = (e) => {
    const sc = sceneOf(e.target);
    if (!sc || !e.target.closest(".mx-viewport")) return;
    e.preventDefault();
    const i = infoOf(sc);
    const a = anchorOf(sc, e);
    const r = matrixRange(i.view);
    const res = matrixWheel(matrixCamOf(i.cam), { dy: e.deltaY, pinch: e.ctrlKey, lines: e.deltaMode === 1 }, Date.now(), { level: i.level, min: r.min, max: r.max, w: a.w, h: a.h, anchor: a });
    if (!res.fly) return apply(i, res.cam);
    const hot = e.target.closest("[data-mx-focus],[data-mx-project]");
    if (fly(i, { dir: res.fly, focus: res.fly > 0 ? hot?.dataset.mxFocus ?? null : null, project: res.fly > 0 ? hot?.dataset.mxProject ?? null : null, anchor: a })) matrixWorld.cams.set(i.cam, { ...matrixCamRest(), lock: res.cam.lock });
  };
  const onDown = (e) => {
    const sc = sceneOf(e.target);
    if (!sc || e.button !== 0 || !e.target.closest(".mx-stage")) return;
    drag = { i: infoOf(sc), x: e.clientX, y: e.clientY, cam: matrixCamOf(infoOf(sc).cam), moved: false };
  };
  const onMove = (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.moved ||= Math.hypot(dx, dy) >= 5;
    if (!drag.moved) return;
    const r = stageBox(drag.i.sc);
    apply(drag.i, matrixPan(drag.cam, dx, dy, r.width, r.height));
    drag.i.sc.classList.add("mx-dragging");
  };
  const onUp = () => {
    if (!drag) return;
    const d = drag;
    drag = null;
    d.i.sc.classList.remove("mx-dragging");
    if (!d.moved) return;
    swallow = true;
    win.setTimeout(() => { swallow = false; }, 0);
  };
  const onKey = (e) => {
    const row = e.target.closest?.("[data-mx-row]");
    if (row && ["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) {
      const rows = [...doc.querySelectorAll("[data-mx-row]")];
      const at = rows.indexOf(row);
      const j = e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1 : clamp(at + (e.key === "ArrowDown" ? 1 : -1), 0, rows.length - 1);
      e.preventDefault();
      for (const r of rows) r.tabIndex = -1;
      rows[j].tabIndex = 0;
      rows[j].focus();
      return;
    }
    const sc = sceneOf(e.target);
    if (!sc || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (doc.getElementById("pop-wrap")?.hidden === false) return;
    const i = infoOf(sc);
    if (e.key === "Escape" || e.key === "Backspace") {
      if (fly(i, { dir: -1, keyboard: true })) e.preventDefault();
      return;
    }
    if (!e.target.closest(".mx-stage")) return;
    const pan = MATRIX_PAN_DIR[e.key];
    if (pan) {
      e.preventDefault();
      return panBy(i, pan[0] * MATRIX_PAN_STEP, pan[1] * MATRIX_PAN_STEP);
    }
    const dir = e.key === "Enter" || e.key === "+" || e.key === "=" ? 1 : e.key === "-" || e.key === "_" ? -1 : 0;
    if (dir && fly(i, { dir, keyboard: true })) e.preventDefault();
  };

  /**
   * After each draw: a new level dissolves in from the last (unless reduced motion) and is announced;
   * the Operator's numbers decode when they arrive there; the same level redrawn is left alone.
   */
  const sync = () => {
    const sc = doc.querySelector(".mx-scene[data-mx-level]");
    if (!sc) return;
    const i = infoOf(sc);
    const key = `${i.view}|${i.level}`;
    const layer = sc.querySelector(".mx-layer");
    if (last && last.key !== key) {
      say.textContent = sc.querySelector(".mx-status").firstChild.textContent;
      const p = pending ?? { anchor: null, dir: i.level > last.level ? 1 : -1, keyboard: false };
      if (motion() && layer && last.layer) matrixDissolve(doc, sc, layer, last.layer, p);
      if (p.keyboard && (doc.activeElement === doc.body || !doc.activeElement)) sc.querySelector(".mx-stage").focus({ preventScroll: true });
    }
    if (layer) {
      if (i.level === MATRIX_DEFAULT && shown !== key && motion()) matrixDecodeRun(doc, win, sc, matrixHash(key));
      shown = key;
    }
    pending = null;
    last = { key, level: i.level, layer };
  };
  const readProjects = () => {
    // The Construct's nodes and every breadcrumb name the projects: draw again only when the list changed.
    const before = JSON.stringify(matrixWorld.projects);
    const p = page.projects();
    matrixWorld.projects = matrixProjectsFrom(p.list, p.current);
    if (JSON.stringify(matrixWorld.projects) !== before && doc.querySelector(".mx-scene")) page.rerender();
  };
  const main = doc.getElementById("main") ?? doc.body;
  // Each draw: the shell's projects are read again (a switch draws the page), then the scene is synced; a change inside the Map's stage is its own (UX-22).
  const redraw = () => {
    readProjects();
    sync();
  };
  const obs = new win.MutationObserver((recs) => scOutside(recs) && redraw());
  obs.observe(main, { childList: true, subtree: true });
  readProjects();
  sync();
  const listeners = [["click", onClick, true], ["dblclick", onDbl, false], ["wheel", onWheel, { passive: false }], ["pointerdown", onDown, false], ["pointermove", onMove, false], ["pointerup", onUp, false], ["pointercancel", onUp, false], ["keydown", onKey, false]];
  for (const [k, f, o] of listeners) doc.addEventListener(k, f, o);
  return () => {
    for (const [k, f, o] of listeners) doc.removeEventListener(k, f, o);
    obs.disconnect();
    rain.stop();
    say.remove();
    matrixWorld.page = null;
    drag = null;
  };
}

/**
 * The dissolve between levels: the old picture grows and blurs away (going in) or shrinks away (going
 * out) about the point you chose, a curtain of glyphs falls across the screen, the new picture comes up
 * from the other size, and the panels rise in.
 */
export function matrixDissolve(doc, sc, layer, old, p) {
  const stage = sc.querySelector(".mx-stage");
  const r = stage.getBoundingClientRect();
  const origin = p.anchor ? `${pathNum(50 + (p.anchor.x / Math.max(1, r.width)) * 100)}% ${pathNum(50 + (p.anchor.y / Math.max(1, r.height)) * 100)}%` : "50% 50%";
  const ghost = old;
  ghost.classList.add("mx-ghost");
  ghost.setAttribute("aria-hidden", "true");
  stage.appendChild(ghost);
  const base = ghost.style.transform || "none";
  ghost.style.transformOrigin = origin;
  layer.style.transformOrigin = origin;
  const out = p.dir > 0 ? 2.4 : 0.45;
  const inn = p.dir > 0 ? 0.5 : 2;
  ghost.animate([{ transform: base, opacity: 1, filter: "none" }, { transform: `${base} scale(${out})`, opacity: 0, filter: "blur(6px)" }], { ...MATRIX_FLY, fill: "forwards" }).onfinish = () => ghost.remove();
  layer.animate([{ transform: `${layer.style.transform} scale(${inn})`, opacity: 0 }, { transform: layer.style.transform, opacity: 1 }], MATRIX_FLY);
  const curtain = doc.createElement("div");
  curtain.className = "mx-curtain";
  curtain.setAttribute("aria-hidden", "true");
  curtain.textContent = matrixRun(matrixRandom(matrixHash(origin) + p.dir), 360);
  stage.appendChild(curtain);
  const fall = p.dir > 0 ? ["-35%", "35%"] : ["35%", "-35%"];
  curtain.animate([{ opacity: 0, transform: `translateY(${fall[0]})` }, { opacity: 0.9, offset: 0.35 }, { opacity: 0, transform: `translateY(${fall[1]})` }], { ...MATRIX_FLY, easing: "linear", fill: "forwards" }).onfinish = () => curtain.remove();
  sc.querySelector(".mx-panels")?.animate([{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }], { ...MATRIX_FLY, duration: 420, delay: 160, fill: "backwards" });
}

// ---------- the tabs ----------
const matrixNav = (views) => views.map((v, i) => `<a href="#${v.key}" role="tab" id="tab-${v.key}" data-view="${v.key}" aria-controls="panel-${v.key}" class="mx-tab"><span class="mx-tab-n" aria-hidden="true">${matrixPad(i)}</span><span class="mx-tab-l">${esc(v.label)}</span></a>`).join("");

// ---------- tokens and CSS ----------
const matrixTokens = {
  light: {
    "--bg": "#e8efe9", "--surface": "#f6faf6", "--ink": "#0b2a16", "--ink-2": "#143d22", "--muted": "#3b5b45", "--line": "#b9cdbd",
    "--new": "#0a6a2d", "--new-bg": "#d3eacb", "--ok": "#136b2f", "--ok-bg": "#dcf0e0", "--part": "#7a4a00", "--part-bg": "#fbecd0",
    "--miss": "#a8201a", "--miss-bg": "#f9e0dd", "--run": "#0a6a2d", "--run-bg": "#d3eacb", "--code-bg": "#e1ebe3",
    "--shadow": "0 1px 0 rgba(11,42,22,.06),0 12px 28px rgba(11,42,22,.12)",
    "--display": MATRIX_MONO, "--body": MATRIX_MONO, "--mono": MATRIX_MONO,
    "--mx-card": "#fbfdfb", "--mx-screen": "#f1f7f2", "--mx-hi": "#00300f", "--mx-glow": "rgba(10,106,45,0)",
    "--mx-rain": "#86b795", "--mx-dim": "#8fb69a", "--mx-faint": "#c3d9c8", "--mx-scan": "rgba(11,42,22,.035)",
    "--mx-hud": "#0b2a16", "--mx-hud-ink": "#d9f5e0",
    "--mx-rail": "#f2f7f2", "--mx-rail-ink": "#3b5b45", "--mx-rail-on": "#0b2a16", "--mx-rail-on-bg": "#d3eacb",
    "--mx-map-ink": "#0b2a16",
    "--mx-p-good": "#136b2f", "--mx-p-warn": "#e0a100", "--mx-p-bad": "#b3261e", "--mx-p-unknown": "#55675b",
    "--mx-p-ink": "#ffffff", "--mx-p-ink-warn": "#1a1200",
    "--mx-red": "#c0362c", "--mx-red-bg": "#fbe3e0", "--mx-red-ink": "#7a1610",
    "--mx-blue": "#2a5bd7", "--mx-blue-bg": "#e2eafb", "--mx-blue-ink": "#12337f",
  },
  dark: {
    "--bg": "#020803", "--surface": "#06110a", "--ink": "#c8f7d4", "--ink-2": "#9fe6b2", "--muted": "#73c48d", "--line": "#1c3b26",
    "--new": "#5cff94", "--new-bg": "#0c2a17", "--ok": "#6ee79a", "--ok-bg": "#0d2a17", "--part": "#ffc861", "--part-bg": "#2b2209",
    "--miss": "#ff8279", "--miss-bg": "#33110f", "--run": "#5cff94", "--run-bg": "#0c2a17", "--code-bg": "#071a0e",
    "--shadow": "0 0 0 1px rgba(92,255,148,.06),0 18px 40px rgba(0,0,0,.65)",
    "--display": MATRIX_MONO, "--body": MATRIX_MONO, "--mono": MATRIX_MONO,
    "--mx-card": "#030a05", "--mx-screen": "#000000", "--mx-hi": "#e8ffee", "--mx-glow": "rgba(92,255,148,.38)",
    "--mx-rain": "#1fbf5a", "--mx-dim": "#1e6b38", "--mx-faint": "#0f3a1d", "--mx-scan": "rgba(92,255,148,.035)",
    "--mx-hud": "#000000", "--mx-hud-ink": "#9ff5b9",
    "--mx-rail": "#010502", "--mx-rail-ink": "#7fd39a", "--mx-rail-on": "#e8ffee", "--mx-rail-on-bg": "#0f2c19",
    "--mx-map-ink": "#b8f5c8",
    "--mx-p-good": "#4dff88", "--mx-p-warn": "#ffc861", "--mx-p-bad": "#ff6b63", "--mx-p-unknown": "#8aa894",
    "--mx-p-ink": "#02140a", "--mx-p-ink-warn": "#1a1200",
    "--mx-red": "#ff6b63", "--mx-red-bg": "#2e0b0a", "--mx-red-ink": "#ffb3ad",
    "--mx-blue": "#6fa4ff", "--mx-blue-bg": "#0b1a33", "--mx-blue-ink": "#b9d3ff",
  },
};

const MATRIX_S = ':root[data-paradigm="matrix"]';
/** One rule with every selector in the list scoped to the matrix paradigm. */
const matrixRule = (sels, body) => `${sels.split(",").map((s) => `${MATRIX_S} ${s.trim()}`).join(",")}{${body}}`;
const matrixMedia = (q, rules) => `@media ${q}{${rules.join("")}}`;
/** The screen's surface: faint scanlines over the screen colour. */
const MATRIX_SCREEN = "repeating-linear-gradient(0deg,var(--mx-scan) 0 1px,transparent 1px 3px),radial-gradient(ellipse 90% 80% at 50% 40%,color-mix(in srgb,var(--mx-faint) 45%,var(--mx-screen)),var(--mx-screen) 75%)";

const matrixCss = [
  // The rain: fixed behind the page, out of the reading column, never a target.
  matrixRule("#mx-rain", "position:fixed;inset:0;width:100%;height:100%;z-index:-1;pointer-events:none;mask-image:linear-gradient(90deg,#000 0,rgba(0,0,0,.55) 12%,transparent 26%,transparent 74%,rgba(0,0,0,.55) 88%,#000 100%)"),
  matrixMedia("(max-height:359px)", [matrixRule("#mx-rain", "display:none")]),
  // Page and header: a terminal.
  matrixRule("body", "background:radial-gradient(1200px 520px at 50% -260px,var(--new-bg),transparent 70%),var(--bg);letter-spacing:.005em"),
  matrixRule(".top", "background:color-mix(in srgb,var(--mx-rail) 92%,transparent);border-bottom:1px solid var(--line);backdrop-filter:blur(2px)"),
  matrixRule(".brand", "font:700 16px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--new);text-shadow:0 0 12px var(--mx-glow)"),
  matrixRule(".cmdk", "border-radius:3px;border-color:var(--line);background:var(--surface);color:var(--muted);font-family:var(--mono)"),
  matrixRule(".cmdk kbd", "font:600 11px var(--mono);border:1px solid var(--line);border-radius:2px;padding:1px 5px;background:var(--code-bg)"),
  matrixRule(".theme", "border-radius:3px"),
  // Tabs: terminal tabs, numbered.
  matrixRule("#tabbar", "gap:2px"),
  matrixRule(".mx-tab", "display:flex;align-items:baseline;gap:7px;padding:9px 12px 8px;border:0;border-bottom:2px solid transparent;border-radius:3px 3px 0 0;color:var(--mx-rail-ink);font:600 13px var(--mono);letter-spacing:.04em;text-decoration:none;white-space:nowrap"),
  matrixRule(".mx-tab-n", "font-size:11px;opacity:.75"),
  matrixRule(".mx-tab:hover", "color:var(--ink);background:var(--code-bg)"),
  matrixRule('.mx-tab[aria-selected="true"]', "color:var(--mx-rail-on);background:var(--mx-rail-on-bg);border-bottom-color:var(--new);text-shadow:0 0 10px var(--mx-glow)"),
  matrixRule(".mx-tab:focus-visible", "outline:2px solid var(--mx-hi);outline-offset:-2px"),
  // The view heading, with a block cursor, and the scope bar as a command line.
  matrixRule("#tab-title", "font:700 clamp(26px,3.4vw,38px)/1.1 var(--mono);letter-spacing:-.01em;color:var(--mx-hi);text-shadow:0 0 18px var(--mx-glow)"),
  matrixRule("#tab-title::after", 'content:"";display:inline-block;width:.5em;height:.82em;margin-left:.18em;vertical-align:-.06em;background:var(--new);animation:mx-blink 1.1s steps(1) infinite'),
  matrixRule(".crumbs", "display:none"),
  matrixRule(".scopebar", "background:var(--surface);border:1px solid var(--line);border-left:3px solid var(--new);border-radius:3px;padding:10px 14px"),
  matrixRule(".scopebar select,.scopebar .btn,.scopebar .seg,#ranges button", "border-radius:2px;font-family:var(--mono)"),
  matrixRule('#ranges button[aria-pressed="true"]', "background:var(--new);color:var(--bg)"),
  matrixRule("#lens .chip", "border-radius:2px;font-family:var(--mono)"),
  matrixRule('#lens .chip[aria-pressed="true"]', "background:var(--new-bg);color:var(--ink);border-color:var(--new)"),
  // The scene: breadcrumb and status, the screen (stage, terminal card, controls), then the level's panels.
  matrixRule(".summary", "gap:22px"),
  matrixRule(".mx-scene", "display:flex;flex-direction:column;gap:16px;min-width:0"),
  matrixRule(".mx-top", "display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 18px"),
  matrixRule(".mx-crumbs ol", "list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;align-items:center;gap:2px;font:600 12.5px var(--mono);letter-spacing:.06em;text-transform:uppercase"),
  matrixRule(".mx-crumbs li", "display:flex;align-items:center"),
  matrixRule(".mx-crumbs li + li::before", 'content:"/";margin:0 6px;color:var(--muted)'),
  matrixRule(".mx-crumb", "border:0;background:transparent;color:var(--new);font:inherit;letter-spacing:inherit;text-transform:inherit;padding:4px 6px;border-radius:2px;cursor:pointer;text-decoration:underline;text-underline-offset:3px"),
  matrixRule(".mx-crumb:hover", "background:var(--new-bg)"),
  matrixRule('.mx-crumbs [aria-current="location"]', "padding:4px 10px;border-radius:2px;background:var(--mx-hud);color:var(--mx-hud-ink);box-shadow:inset 0 0 0 1px var(--line)"),
  matrixRule(".mx-status", "margin:0;font:600 12px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--muted)"),
  matrixRule(".mx-viewport", `position:relative;isolation:isolate;overflow:hidden;min-height:470px;border-radius:6px;display:flex;align-items:flex-start;padding:24px;background:${MATRIX_SCREEN};border:1px solid var(--line);box-shadow:inset 0 0 60px color-mix(in srgb,var(--mx-faint) 60%,transparent),var(--shadow);touch-action:none`),
  matrixRule(".mx-stage", "position:absolute;inset:0;z-index:0;cursor:grab;outline:none"),
  matrixRule(".mx-dragging .mx-stage", "cursor:grabbing"),
  matrixRule(".mx-stage:focus-visible", "box-shadow:inset 0 0 0 2px var(--mx-hi),inset 0 0 0 5px var(--mx-screen);border-radius:6px"),
  matrixRule(".mx-layer", "position:absolute;inset:0;display:grid;place-items:center;transform-origin:50% 50%;will-change:transform"),
  matrixRule(".mx-ghost", "pointer-events:none;z-index:1"),
  matrixRule(".mx-layer > svg", "display:block;max-width:100%;max-height:100%"),
  matrixRule(".mx-signal,.mx-construct,.mx-source-map,.mx-code-map", "width:min(calc(100% - 560px),680px);height:auto;margin:0 270px 0 auto"),
  matrixRule(".mx-vp-mainframe", "min-height:640px"),
  matrixRule(".mx-mainframe", "width:min(calc(100% - 330px),820px);height:auto;margin:120px 200px 0 0"),
  matrixRule(".mx-wire-map", "position:absolute;left:0;right:0;bottom:12px;width:100%;height:auto;max-height:66%"),
  matrixRule(".mx-wire-map .mx-col", "font-size:9px;letter-spacing:1px"),
  matrixRule(".mx-curtain", "position:absolute;inset:-10% 0;z-index:2;pointer-events:none;overflow:hidden;opacity:0;font:600 20px/1.15 var(--mono);letter-spacing:14px;word-break:break-all;writing-mode:vertical-rl;text-orientation:upright;color:var(--mx-hi);text-shadow:0 0 8px var(--mx-glow)"),
  // Picture paint: glyph columns, the floor, terminals, signals, the core, code and the log.
  matrixRule(".mx-col", "font:500 16px var(--mono);writing-mode:vertical-rl;text-orientation:upright;letter-spacing:3px;fill:var(--mx-dim)"),
  matrixRule(".mx-c1", "opacity:.35"),
  matrixRule(".mx-c2", "opacity:.6"),
  matrixRule(".mx-c3", "opacity:.9"),
  matrixRule(".mx-floor", "fill:none;stroke:var(--mx-dim);stroke-width:1;opacity:.55;vector-effect:non-scaling-stroke"),
  matrixRule(".mx-horizon", "stroke:var(--new);stroke-width:1.5;opacity:.6;vector-effect:non-scaling-stroke"),
  matrixRule(".mx-stand", "stroke:var(--mx-dim);stroke-width:2"),
  matrixRule(".mx-node-b", "fill:var(--mx-screen);stroke:var(--mx-dim);stroke-width:1.5"),
  matrixRule(".mx-node.mx-here .mx-node-b", "stroke:var(--new);stroke-width:2.5;filter:drop-shadow(0 0 6px var(--mx-glow))"),
  matrixRule(".mx-node-g", "font:600 13px var(--mono);text-anchor:middle;fill:var(--new);letter-spacing:2px"),
  matrixRule(".mx-node-l", "font:700 12.5px var(--mono);text-anchor:middle;fill:var(--mx-map-ink);paint-order:stroke;stroke:var(--mx-screen);stroke-width:4px;stroke-linejoin:round"),
  matrixRule(".mx-cell", "fill:var(--mx-faint);stroke:var(--mx-dim);stroke-width:.6"),
  matrixRule(".mx-cell.mx-on", "fill:var(--new);stroke:none"),
  matrixRule(".mx-cells-none", "fill:none;stroke:var(--mx-dim);stroke-width:1.2;stroke-dasharray:3 3"),
  matrixRule(".mx-term-b", "fill:var(--mx-screen);stroke:var(--mx-dim);stroke-width:1.5;transition:stroke .2s"),
  matrixRule(".mx-term-bar", "stroke:var(--mx-dim);stroke-width:1"),
  matrixRule(".mx-term-l", "font:700 14px var(--mono);fill:var(--mx-map-ink);letter-spacing:.04em"),
  matrixRule(".mx-term-g", "font:500 13px var(--mono);fill:var(--mx-dim);letter-spacing:3px"),
  matrixRule(".mx-bar", "fill:var(--mx-p-unknown)"),
  matrixRule(".mx-t-good .mx-bar", "fill:var(--mx-p-good)"),
  matrixRule(".mx-t-warn .mx-bar", "fill:var(--mx-p-warn)"),
  matrixRule(".mx-t-bad .mx-bar", "fill:var(--mx-p-bad)"),
  matrixRule(".mx-term.mx-here .mx-term-b", "stroke:var(--new);stroke-width:3;filter:drop-shadow(0 0 8px var(--mx-glow))"),
  matrixRule(".mx-term.mx-unread", "opacity:.62"),
  matrixRule(".mx-term:hover .mx-term-b,.mx-node:hover .mx-node-b", "stroke:var(--mx-hi)"),
  matrixRule(".mx-sig-col", "font-size:19px;opacity:1;fill:var(--new);filter:drop-shadow(0 0 4px var(--mx-glow))"),
  matrixRule(".mx-head", "stroke:var(--mx-screen);stroke-width:2"),
  matrixRule(".mx-head-n", "font:800 17px var(--mono);text-anchor:middle;fill:var(--mx-p-ink)"),
  matrixRule(".mx-p-good .mx-head,.mx-p-good .mx-near-b", "fill:var(--mx-p-good)"),
  matrixRule(".mx-p-warn .mx-head,.mx-p-warn .mx-near-b", "fill:var(--mx-p-warn)"),
  matrixRule(".mx-p-bad .mx-head,.mx-p-bad .mx-near-b", "fill:var(--mx-p-bad)"),
  matrixRule(".mx-p-unknown .mx-head,.mx-p-unknown .mx-near-b", "fill:var(--mx-p-unknown)"),
  matrixRule(".mx-p-warn .mx-head-n", "fill:var(--mx-p-ink-warn)"),
  matrixRule(".mx-p-bad .mx-sig-col", "fill:var(--mx-p-bad)"),
  matrixRule(".mx-p-warn .mx-sig-col", "fill:var(--mx-p-warn)"),
  matrixRule(".mx-halo", "fill:none;stroke:var(--mx-hi);stroke-width:2;transform-box:fill-box;transform-origin:center;animation:mx-pulse 2.4s ease-out infinite"),
  matrixRule(".mx-base", "stroke:var(--mx-dim);stroke-width:1;stroke-dasharray:2 6"),
  matrixRule(".mx-sig,.mx-node,.mx-term,.mx-near", "cursor:pointer"),
  matrixRule(".mx-core-r", "fill:none;stroke:var(--new);stroke-width:1.5;opacity:.55"),
  matrixRule(".mx-core-r:first-child", "stroke-dasharray:4 4;opacity:.4"),
  matrixRule(".mx-core .mx-head", "stroke-width:3;filter:drop-shadow(0 0 10px var(--mx-glow))"),
  matrixRule(".mx-link", "stroke:var(--mx-dim);stroke-width:1.5;stroke-dasharray:3 4"),
  matrixRule(".mx-near-b", "stroke:var(--mx-screen);stroke-width:2"),
  matrixRule(".mx-block-b", "fill:var(--mx-screen);stroke:var(--mx-dim);stroke-width:1.5"),
  matrixRule(".mx-block-l", "font:700 13px var(--mono);fill:var(--mx-map-ink)"),
  matrixRule(".mx-code-l", "fill:var(--mx-dim)"),
  matrixRule(".mx-code-l.mx-kw", "fill:var(--new)"),
  matrixRule(".mx-ln-n", "font:500 9px var(--mono);text-anchor:end;fill:var(--mx-dim)"),
  matrixRule(".mx-wl", "fill:var(--mx-dim);opacity:.85"),
  matrixRule(".mx-wt", "font:500 9px var(--mono);fill:var(--new);letter-spacing:1px"),
  matrixRule(".mx-wl-f", "fill:var(--mx-dim);opacity:.28"),
  matrixRule(".mx-wt-f", "opacity:.35"),
  matrixRule(".mx-cursor", "fill:var(--new);animation:mx-blink 1.1s steps(1) infinite"),
  // The terminal card over the screen.
  matrixRule(".mx-loc", "position:relative;z-index:2;display:flex;flex-direction:column;gap:9px;max-width:min(430px,44%);padding:16px 18px 18px;border-radius:4px;background:color-mix(in srgb,var(--mx-card) 94%,transparent);color:var(--ink);border:1px solid var(--line);border-top:2px solid var(--new);box-shadow:var(--shadow)"),
  matrixRule(".mx-eyebrow", "display:flex;align-items:center;gap:8px;margin:0;font:700 11.5px var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--new)"),
  matrixRule(".mx-cur", "width:8px;height:13px;background:var(--new);flex:none;animation:mx-blink 1.1s steps(1) infinite"),
  matrixRule(".mx-loc .headline,.mx-loc-t", "font:600 clamp(16px,1.7vw,19px)/1.45 var(--mono);letter-spacing:0;max-width:none;margin:0;color:var(--mx-hi);text-shadow:0 0 12px var(--mx-glow)"),
  matrixRule(".mx-tally", "font:600 12px var(--mono);color:var(--muted);letter-spacing:.04em;margin:0"),
  matrixRule(".mx-loc .coach-line a", "color:var(--new);font-weight:600"),
  matrixRule(".mx-l3 .mx-loc .headline,.mx-l4 .mx-loc .headline,.mx-l5 .mx-loc .headline", "font-size:15px"),
  // Controls: the pills, the pan pad and the depth gauge.
  matrixRule(".mx-ctl", "position:absolute;z-index:3;right:16px;top:16px;bottom:16px;display:flex;flex-direction:column;align-items:flex-end;gap:10px"),
  matrixRule(".mx-pills", "display:flex;flex-direction:column;gap:8px;align-items:stretch"),
  matrixRule(".mx-pill", "display:grid;grid-template-columns:auto 1fr;grid-template-rows:auto auto;column-gap:10px;align-items:center;text-align:left;min-width:196px;padding:8px 16px 8px 12px;border-radius:999px;border:1.5px solid;cursor:pointer;font:inherit;box-shadow:var(--shadow)"),
  matrixRule(".mx-pill-i", "grid-row:span 2;width:24px;height:12px;border-radius:999px;transform:rotate(-30deg)"),
  matrixRule(".mx-pill-t", "font:800 12.5px var(--mono);letter-spacing:.1em;text-transform:uppercase"),
  matrixRule(".mx-pill-s", "font:500 12px var(--mono)"),
  matrixRule(".mx-red", "background:var(--mx-red-bg);border-color:var(--mx-red);color:var(--mx-red-ink)"),
  matrixRule(".mx-red .mx-pill-i", "background:linear-gradient(90deg,var(--mx-red) 50%,color-mix(in srgb,var(--mx-red) 60%,#fff) 50%);box-shadow:0 0 8px color-mix(in srgb,var(--mx-red) 60%,transparent)"),
  matrixRule(".mx-blue", "background:var(--mx-blue-bg);border-color:var(--mx-blue);color:var(--mx-blue-ink)"),
  matrixRule(".mx-blue .mx-pill-i", "background:linear-gradient(90deg,var(--mx-blue) 50%,color-mix(in srgb,var(--mx-blue) 60%,#fff) 50%);box-shadow:0 0 8px color-mix(in srgb,var(--mx-blue) 60%,transparent)"),
  matrixRule(".mx-pill:hover:not(:disabled)", "filter:brightness(1.12)"),
  matrixRule(".mx-pill:disabled", "cursor:default;opacity:.6;box-shadow:none"),
  matrixRule(".mx-pad", "display:grid;grid-template-columns:repeat(3,30px);grid-template-rows:repeat(3,30px);gap:2px"),
  matrixRule(".mx-pan", "border:1px solid var(--line);border-radius:3px;background:var(--mx-card);color:var(--ink);font:600 14px/1 var(--mono);cursor:pointer;padding:0"),
  matrixRule(".mx-pan:hover", "background:var(--new-bg)"),
  matrixRule(".mx-pan-u", "grid-area:1/2"),
  matrixRule(".mx-pan-l", "grid-area:2/1"),
  matrixRule(".mx-pan-r", "grid-area:2/3"),
  matrixRule(".mx-pan-d", "grid-area:3/2"),
  matrixRule(".mx-gauge", "position:relative;display:flex;flex-direction:column;gap:4px;padding:10px 10px 10px 22px;border-radius:4px;background:color-mix(in srgb,var(--mx-card) 94%,transparent);border:1px solid var(--line);box-shadow:var(--shadow);margin-top:auto"),
  matrixRule(".mx-gauge-h", "margin:0 0 2px;font:700 10.5px var(--mono);letter-spacing:.16em;text-transform:uppercase;color:var(--muted)"),
  matrixRule(".mx-gauge ol", "list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px;position:relative"),
  matrixRule(".mx-gauge ol::before", 'content:"";position:absolute;left:-12px;top:10px;bottom:10px;width:2px;background:repeating-linear-gradient(180deg,var(--line) 0 3px,transparent 3px 6px)'),
  matrixRule(".mx-rung-b", "display:flex;justify-content:space-between;gap:12px;width:100%;min-width:132px;text-align:left;border:0;background:transparent;border-radius:2px;padding:4px 8px;cursor:pointer;color:var(--muted);position:relative"),
  matrixRule(".mx-rung-b::before", 'content:"";position:absolute;left:-16px;top:50%;width:9px;height:9px;margin-top:-4.5px;background:var(--mx-card);border:2px solid var(--muted);box-sizing:border-box'),
  matrixRule(".mx-rung-l", "font:700 12.5px var(--mono);color:var(--ink)"),
  matrixRule(".mx-rung-e", "font:500 11px var(--mono);color:var(--muted)"),
  matrixRule(".mx-on .mx-rung-b", "background:var(--new-bg)"),
  matrixRule(".mx-on .mx-rung-l", "color:var(--new)"),
  matrixRule(".mx-on .mx-rung-b::before", "background:var(--new);border-color:var(--new);box-shadow:0 0 8px var(--mx-glow)"),
  matrixRule(".mx-rung-b:hover:not(:disabled)", "background:var(--new-bg)"),
  matrixRule(".mx-rung-b:disabled", "cursor:default;opacity:.5"),
  matrixRule(".mx-gauge-at", "position:absolute;left:4px;top:calc(34px + var(--mx-at) * .8);width:7px;height:2px;background:var(--mx-hi);transition:top .2s"),
  matrixRule(".mx-hint", "position:absolute;z-index:2;left:24px;bottom:14px;margin:0;max-width:none;padding:6px 12px;border-radius:2px;background:var(--mx-hud);color:var(--mx-hud-ink);font:500 11.5px var(--mono);letter-spacing:.03em;border:1px solid var(--line)"),
  matrixRule(".mx-pill:focus-visible,.mx-pan:focus-visible,.mx-rung-b:focus-visible,.mx-crumb:focus-visible,.mx-go:focus-visible,.mx-row:focus-visible", "outline:2px solid var(--mx-hi);outline-offset:2px"),
  // Panels below the screen.
  matrixRule(".mx-panels", "display:flex;flex-direction:column;gap:20px;min-width:0"),
  matrixRule(".mx-panel,.mx-trace,.mx-flags", "display:flex;flex-direction:column;gap:12px;padding:16px 20px 18px;border:1px solid var(--line);border-radius:4px;background:var(--surface);min-width:0"),
  matrixRule(".mx-panel h2,.mx-trace h2,.mx-flags h2", "font:700 13px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--new);margin:0;display:flex;align-items:center;gap:10px"),
  matrixRule(".mx-panel h2::before,.mx-trace h2::before,.mx-flags h2::before", 'content:"";width:10px;height:10px;background:var(--new);box-shadow:0 0 8px var(--mx-glow)'),
  matrixRule(".mx-note", "margin:0"),
  matrixRule(".mx-cards", "list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,250px),1fr));gap:10px"),
  matrixRule(".mx-go", "display:flex;flex-direction:column;align-items:flex-start;gap:4px;width:100%;height:100%;text-align:left;padding:12px 14px;border:1px solid var(--line);border-radius:3px;background:var(--mx-card);color:var(--ink);font:inherit;cursor:pointer;box-sizing:border-box"),
  matrixRule(".mx-go:hover", "border-color:var(--new);background:var(--new-bg)"),
  matrixRule('.mx-go[aria-current="true"]', "border-color:var(--new);box-shadow:inset 3px 0 0 var(--new),0 0 0 1px var(--new)"),
  matrixRule(".mx-go-t", "display:flex;align-items:center;gap:8px;flex-wrap:wrap;font:700 14.5px var(--mono)"),
  matrixRule(".mx-go-v", "font:600 11px var(--mono);letter-spacing:.06em;text-transform:uppercase;color:var(--muted)"),
  matrixRule(".mx-go-s", "font-size:13px;color:var(--muted);line-height:1.45"),
  // A terminal the briefing names: its #n links and what it can't rank, below its button (links can't sit in a button).
  matrixRule(".mx-terms>.mx-card", "display:flex;flex-direction:column;gap:6px"),
  matrixRule(".mx-terms .mx-go", "flex:1;height:auto"),
  matrixRule(".mx-brief", "margin:0;padding:0 4px;display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;font:13px var(--mono);color:var(--muted)"),
  matrixRule(".mx-brief a", "display:inline-flex;align-items:center;min-height:24px;min-width:24px;justify-content:center"),
  matrixMedia("(pointer:coarse)", [matrixRule(".mx-brief a", "min-height:44px;min-width:44px")]),
  matrixRule(".mx-mark", "display:inline-grid;place-items:center;width:18px;height:18px;border-radius:2px;font-size:12px;background:var(--code-bg);color:var(--muted)"),
  matrixRule(".mx-t-good .mx-mark", "color:var(--ok);background:var(--ok-bg)"),
  matrixRule(".mx-t-warn .mx-mark", "color:var(--part);background:var(--part-bg)"),
  matrixRule(".mx-t-bad .mx-mark", "color:var(--miss);background:var(--miss-bg)"),
  matrixRule(".mx-lots", "list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:10px"),
  matrixRule(".mx-lot-b", "flex-direction:row;align-items:center;gap:12px"),
  matrixRule(".mx-lot-b .mx-go-s", "display:none"),
  matrixRule(".mx-go-n", "flex:none;font:700 12px var(--mono);color:var(--new)"),
  matrixRule(".mx-source-grid", "display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:18px;align-items:start"),
  matrixRule(".mx-dl", "margin:0;display:grid;gap:10px"),
  matrixRule(".mx-dl > div", "display:grid;grid-template-columns:110px minmax(0,1fr);gap:12px;align-items:baseline"),
  matrixRule(".mx-dl dt", "font:600 11.5px var(--mono);letter-spacing:.06em;text-transform:uppercase;color:var(--muted)"),
  matrixRule(".mx-dl dd", "margin:0;overflow-wrap:anywhere"),
  matrixRule(".mx-big", "font:750 30px/1.1 var(--mono);letter-spacing:-.02em;color:var(--mx-hi);text-shadow:0 0 14px var(--mx-glow)"),
  matrixRule(".mx-verdict", "font:600 12px var(--mono);letter-spacing:.04em;text-transform:uppercase;padding:2px 8px;border-radius:2px;background:var(--code-bg);margin-left:6px;vertical-align:4px"),
  matrixRule(".mx-v-good", "background:var(--ok-bg);color:var(--ok)"),
  matrixRule(".mx-v-warn", "background:var(--part-bg);color:var(--part)"),
  matrixRule(".mx-v-bad", "background:var(--miss-bg);color:var(--miss)"),
  matrixRule(".mx-acts", "display:flex;flex-wrap:wrap;gap:10px"),
  // The Wire: the items as a log.
  matrixRule(".mx-items-wrap", "overflow:auto;max-height:560px;border:1px solid var(--line);border-radius:3px;background:var(--mx-card)"),
  matrixRule(".mx-items", "width:100%;border-collapse:collapse;font:13px/1.5 var(--mono)"),
  matrixRule(".mx-items th", "position:sticky;top:0;z-index:1;background:var(--code-bg);text-align:left;font:700 11px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--muted);padding:8px 12px;border-bottom:1px solid var(--line)"),
  matrixRule(".mx-items td", "padding:5px 12px;vertical-align:top;overflow-wrap:anywhere;border-bottom:1px dashed color-mix(in srgb,var(--line) 70%,transparent)"),
  matrixRule(".mx-items tbody tr:hover", "background:var(--new-bg)"),
  matrixRule(".mx-items tr.mx-sel", "background:var(--new-bg);box-shadow:inset 3px 0 0 var(--new)"),
  matrixRule(".mx-row", "border:0;background:transparent;color:var(--new);font:600 13px var(--mono);text-align:left;padding:2px 4px;margin:-2px -4px;border-radius:2px;cursor:pointer;text-decoration:underline;text-underline-offset:3px;white-space:nowrap"),
  matrixRule(".mx-row::before", 'content:"";display:inline-block;width:0;height:0;margin-right:7px;border:4px solid transparent;border-left:6px solid currentColor;border-right-width:0'),
  matrixRule('.mx-row[aria-pressed="true"]', "color:var(--ink);text-decoration:none"),
  matrixRule(".mx-row-card", "border-color:var(--new);box-shadow:inset 3px 0 0 var(--new)"),
  matrixRule(".mx-row-card h3", "margin:0;font:700 14px var(--mono)"),
  matrixRule(".mx-open-row", "align-self:flex-start"),
  matrixRule(".mx-st-msg", "margin:0;font-weight:600"),
  matrixRule(".mx-st-err", "border-color:var(--miss)"),
  matrixRule(".mx-skel", "display:flex;flex-direction:column;gap:8px"),
  matrixRule(".mx-skel span", "height:12px;border-radius:1px;background:var(--code-bg);animation:mx-glint 1.6s ease-in-out infinite"),
  matrixRule(".mx-more", "margin:0"),
  // Hide what a level does not show: Classic's details off the numbers levels; the details as code at the Code.
  matrixRule(".viewpanel:has(.mx-l0) .details,.viewpanel:has(.mx-l1) .details,.viewpanel:has(.mx-l5) .details", "display:none"),
  matrixRule(".viewpanel .details:not([hidden])::before", 'content:"Code";display:block;margin:6px 0 14px;padding-top:16px;border-top:1px dashed var(--line);font:700 11.5px var(--mono);letter-spacing:.16em;text-transform:uppercase;color:var(--new)'),
  matrixRule(".viewpanel .details table", "font-family:var(--mono);font-size:13px"),
  matrixRule(".viewpanel .details .tbl,.viewpanel .details .ltbl", "background:var(--mx-card);border-left:3px solid var(--line)"),
  // Signals: the key numbers as numbered cards, the same numbers as the columns.
  matrixRule(".mx-pms", "list-style:none;margin:0;padding:12px 0 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:20px 12px"),
  matrixRule(".mx-pm", "position:relative;min-width:0;display:flex"),
  matrixRule(".mx-pm .num", "flex:1;border:1px solid var(--line);border-radius:4px;background:var(--surface);box-shadow:inset 0 1px 0 color-mix(in srgb,var(--new) 18%,transparent)"),
  matrixRule(".mx-pm .num.open", "border-color:var(--new);box-shadow:0 0 0 1px var(--new),0 0 22px var(--mx-glow)"),
  matrixRule(".mx-pm .num-main", "padding:22px 44px 14px 16px;border-radius:4px;height:100%"),
  matrixRule(".mx-pm .num-main:hover", "background:var(--new-bg)"),
  matrixRule(".mx-pm .num-label", "font:600 12px var(--mono);letter-spacing:.06em;text-transform:uppercase"),
  matrixRule(".mx-pm .num-val", "font:750 30px/1.1 var(--mono);letter-spacing:-.02em;color:var(--mx-hi);text-shadow:0 0 14px var(--mx-glow);position:relative"),
  matrixRule(".mx-pms-s .num-main", "padding:16px 40px 12px 14px"),
  matrixRule(".mx-pms-s .num-val", "font-size:21px"),
  matrixRule(".mx-decoding .num-val", "color:transparent;text-shadow:none"),
  matrixRule(".mx-dec", "position:absolute;left:0;top:0;white-space:nowrap;color:var(--new);text-shadow:0 0 14px var(--mx-glow)"),
  matrixRule(".mx-badge", "position:absolute;z-index:1;top:-11px;left:14px;display:grid;place-items:center;min-width:26px;height:22px;padding:0 4px;border-radius:2px;font:800 12px var(--mono);color:var(--mx-p-ink);box-shadow:0 0 0 2px var(--bg)"),
  matrixRule(".mx-b-good", "background:var(--mx-p-good)"),
  matrixRule(".mx-b-warn", "background:var(--mx-p-warn);color:var(--mx-p-ink-warn)"),
  matrixRule(".mx-b-bad", "background:var(--mx-p-bad)"),
  matrixRule(".mx-b-unknown", "background:var(--mx-p-unknown)"),
  // The Why? and the notes.
  matrixRule(".mx-why", "position:relative;min-width:0"),
  matrixRule(".mx-why .why", "border-radius:4px;padding:18px 20px;border-left:3px solid var(--new)"),
  matrixRule(".why-chart svg", "display:block;width:100%;max-width:620px;height:auto"),
  matrixRule(".why-chart svg text:not([fill]),.chart svg text:not([fill])", "fill:var(--muted);font-family:var(--mono)"),
  // The trace: terminal lines with dotted leaders.
  matrixRule(".mx-lines", "list-style:none;margin:0;padding:0;display:flex;flex-direction:column;font:13.5px/1.5 var(--mono)"),
  matrixRule(".mx-line", "display:grid;grid-template-columns:2.4em minmax(0,1fr) auto auto;gap:4px 14px;align-items:baseline;padding:5px 0;border-bottom:1px dashed color-mix(in srgb,var(--line) 70%,transparent)"),
  matrixRule(".mx-ln", "color:var(--muted)"),
  matrixRule(".mx-lk", "min-width:0;overflow-wrap:anywhere"),
  matrixRule(".mx-lv", "font-weight:700;color:var(--mx-hi);text-align:right"),
  matrixRule(".mx-lw", "font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;padding:1px 8px;border-radius:2px;background:var(--code-bg);color:var(--muted);white-space:nowrap"),
  matrixRule(".mx-p-good .mx-lw", "background:var(--ok-bg);color:var(--ok)"),
  matrixRule(".mx-p-warn .mx-lw", "background:var(--part-bg);color:var(--part)"),
  matrixRule(".mx-p-bad .mx-lw", "background:var(--miss-bg);color:var(--miss)"),
  matrixRule(".mx-next", "grid-template-columns:2.4em minmax(0,1fr);border-bottom:0;color:var(--new)"),
  matrixRule(".mx-next .mx-lk", "display:none"),
  matrixRule(".mx-next .mx-ln", "color:var(--new);font-weight:700"),
  matrixRule(".mx-next .mx-lv", "text-align:left;color:var(--ink);font-weight:600"),
  matrixRule(".mx-flags ul", "list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px"),
  matrixRule(".mx-flag", "display:flex;gap:12px;align-items:flex-start"),
  matrixRule(".mx-flag-g", "flex:none;display:grid;place-items:center;width:20px;height:20px;margin-top:1px;border-radius:2px;background:var(--code-bg);color:var(--muted);font-size:12px"),
  matrixRule(".mx-f-worked .mx-flag-g", "background:var(--ok-bg);color:var(--ok)"),
  matrixRule(".mx-f-applied .mx-flag-g,.mx-f-measuring .mx-flag-g", "background:var(--part-bg);color:var(--part)"),
  matrixRule(".mx-f-didnt .mx-flag-g", "background:var(--miss-bg);color:var(--miss)"),
  matrixRule(".mx-flag-b", "display:flex;flex-wrap:wrap;gap:2px 8px;align-items:baseline;min-width:0"),
  matrixRule(".mx-flag-b .meta", "flex-basis:100%"),
  matrixRule(".mx-flag-s", "font:600 11.5px var(--mono);letter-spacing:.06em;text-transform:uppercase;color:var(--muted)"),
  matrixRule(".mx-notes", "display:flex;flex-direction:column;gap:18px;min-width:0"),
  matrixRule(".mx-notes .dcard,.mx-notes .focus,.mx-notes .act,.mx-notes .budget", "border-radius:4px"),
  matrixRule(".mx-descend", "align-self:flex-start;display:inline-flex;align-items:center;gap:10px;padding:10px 18px 10px 14px;border-radius:3px;background:var(--new);border-color:var(--new);color:var(--bg);font:700 13.5px var(--mono);letter-spacing:.04em;box-shadow:0 0 18px var(--mx-glow)"),
  matrixRule(".mx-descend::before", 'content:"";width:7px;height:7px;border-right:2.5px solid currentColor;border-bottom:2.5px solid currentColor;transform:translateY(-2px) rotate(45deg)'),
  matrixRule('.mx-descend[aria-expanded="true"]', "background:var(--surface);color:var(--new);box-shadow:none"),
  matrixRule('.mx-descend[aria-expanded="true"]::before', "transform:translateY(2px) rotate(-135deg)"),
  matrixRule(".mx-descend:hover", "border-color:var(--mx-hi)"),
  matrixRule(".panel,.tbl,.ltbl,.why,.top-imps,.dcard,.focus", "border-radius:4px"),
  matrixRule(".btn", "border-radius:3px;font-family:var(--mono)"),
  matrixRule(".btn:focus-visible,.chip:focus-visible,.num-main:focus-visible,.info:focus-visible", "outline:2px solid var(--mx-hi);outline-offset:2px"),
  matrixRule(".pal", "border-radius:4px;overflow:hidden;font-family:var(--mono)"),
  // Loading: the signal is still decoding.
  matrixRule(".mx-acquire", "display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;min-height:200px;border-radius:6px;border:1px solid var(--line);color:var(--new);font:600 12px var(--mono);letter-spacing:.12em;text-transform:uppercase;background:var(--mx-screen)"),
  matrixRule(".mx-acq-g", "font:600 22px var(--mono);letter-spacing:6px;text-shadow:0 0 10px var(--mx-glow);animation:mx-glint 1.2s ease-in-out infinite"),
  "@keyframes mx-pulse{0%{transform:scale(.8);opacity:.9}100%{transform:scale(1.45);opacity:0}}",
  "@keyframes mx-blink{50%{opacity:0}}",
  "@keyframes mx-glint{0%,100%{opacity:.9}50%{opacity:.45}}",
  // Narrow screens: the picture is a band; the terminal card, the controls and the panels stack.
  matrixMedia("(max-width:900px)", [
    matrixRule(".mx-viewport", "min-height:0;flex-direction:column;align-items:stretch;padding:236px 12px 12px;gap:12px"),
    matrixRule(".mx-vp-wire", "padding-top:150px"),
    matrixRule(".mx-stage", "bottom:auto;height:224px"),
    matrixRule(".mx-vp-wire .mx-stage", "height:140px"),
    matrixRule(".mx-signal,.mx-construct,.mx-source-map,.mx-code-map", "margin:0;width:100%;height:210px"),
    matrixRule(".mx-mainframe", "margin:0;width:100%;height:210px"),
    matrixRule(".mx-loc", "max-width:none;width:100%;box-sizing:border-box"),
    matrixRule(".mx-ctl", "position:static;flex-direction:row;flex-wrap:wrap;align-items:center;justify-content:space-between"),
    matrixRule(".mx-pills", "flex-direction:row;flex:1 1 100%"),
    matrixRule(".mx-pill", "flex:1;min-width:0"),
    matrixRule(".mx-gauge", "margin:0;flex-basis:100%;padding:8px;box-sizing:border-box"),
    matrixRule(".mx-gauge-h,.mx-gauge-at,.mx-rung-e", "display:none"),
    matrixRule(".mx-gauge ol", "flex-direction:row;gap:2px"),
    matrixRule(".mx-gauge ol::before,.mx-rung-b::before", "display:none"),
    matrixRule(".mx-rung", "flex:1;min-width:0"),
    matrixRule(".mx-rung-b", "min-width:0;min-height:30px;padding:6px 2px;justify-content:center;text-align:center"),
    matrixRule(".mx-rung-l", "font-size:10.5px;overflow:hidden;text-overflow:ellipsis;display:block"),
    matrixRule(".mx-hint", "display:none"),
    matrixRule(".mx-source-grid", "grid-template-columns:1fr"),
  ]),
  matrixMedia("(max-width:640px)", [
    matrixRule(".top-in", "flex-wrap:wrap;min-height:0;padding-block:8px;row-gap:4px"),
    matrixRule(".top nav", "flex-basis:100%;order:3"),
    matrixRule(".mx-viewport", "border-radius:4px"),
    matrixRule(".mx-loc", "padding:12px 14px 14px"),
    matrixRule(".mx-panel,.mx-trace,.mx-flags", "padding:14px"),
    matrixRule(".mx-pill", "padding:7px 10px;column-gap:8px"),
    matrixRule(".mx-pill-s", "font-size:11px"),
    matrixRule(".mx-pms", "grid-template-columns:repeat(2,minmax(0,1fr));gap:18px 10px"),
    matrixRule(".mx-pm .num-main", "padding:20px 32px 12px 12px"),
    matrixRule(".mx-pm .num-val", "font-size:21px"),
    matrixRule(".mx-pm .info", "top:4px;right:4px"),
    matrixRule(".mx-badge", "left:10px"),
    matrixRule(".mx-line", "grid-template-columns:2em minmax(0,1fr) auto"),
    matrixRule(".mx-line .mx-lw", "grid-column:2/-1;justify-self:start"),
    matrixRule(".mx-dl > div", "grid-template-columns:1fr;gap:2px"),
    matrixRule(".scopebar", "padding:10px 12px"),
    matrixRule(".scopebar select", "max-width:100%;min-width:0"),
    matrixRule("#ranges button", "padding:5px 6px;font-size:12px"),
    matrixRule(".ltbl table,.tbl table", "min-width:0;table-layout:auto"),
    matrixRule(".ltbl th,.ltbl td,.tbl th,.tbl td", "padding:8px 6px;overflow-wrap:anywhere"),
    matrixRule(".mx-items", "font-size:12px"),
    matrixRule(".mx-items th,.mx-items td", "padding:6px"),
  ]),
  // Reduced motion: no dissolve, no pulse, no blink; every level change is a jump.
  `@media (prefers-reduced-motion:reduce){${matrixRule("*,*::before,*::after", "animation:none!important;transition:none!important")}}`,
].join("\n");

/** The briefing in Matrix's words: commands and levels. */
export const MATRIX_BRIEF = { words: { cards: "> wit_briefing --top 5", index: "L1 · each terminal, read from the briefing", flagged: "> also flagged, not priced", all: "> more: All of it" }, nextApart: false };

export const matrixParadigm = {
  id: "matrix",
  label: "Matrix",
  blurb: "Follow the code down: green on black, six levels from the Construct to the wire, real items at the bottom.",
  tokens: matrixTokens,
  // The Code view: the shared renderers as a terminal map, phosphor nodes and red cycles.
  css: `${matrixCss}\n${cvFrameCss("matrix", { node: "var(--mx-card)", nodeInk: "var(--mx-map-ink)", edge: "var(--mx-dim)", cycle: "var(--mx-red)", heat: ["var(--ok-bg)", "var(--new-bg)", "var(--part-bg)", "var(--mx-red-bg)", "var(--miss-bg)"], none: "var(--code-bg)" }, [["", "font-family:var(--mono)"], [".cv-node rect", "stroke:var(--new)"]])}`,
  frame: matrixFrame,
  nav: matrixNav,
  present: matrixPresent,
  mount: matrixMount,
  brief: MATRIX_BRIEF,
};
