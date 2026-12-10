// Google Earth: a semantic zoom from the whole planet down to the street. Six altitudes, each showing
// more as you go in and less (with more context) as you go out:
//   0 Planet     every project as a place on the globe, a health ring each
//   1 Continent  the project's ten views as regions of terrain, each with its headline and verdict
//   2 Region     the view's key numbers as pins and placemark cards (the default: what Classic shows)
//   3 City       one metric opened: its Why?, definition, bands and trend
//   4 District   its series and tables (Classic's details), as a district plan
//   5 Street     the real items behind it (ctx.items), a keyboard-navigable table, each row selectable
// Levels 2–4 are the shell's own disclosure state (metric, details); 0, 1 and 5 are Earth's own place
// in the URL (`alt`: "l0", "l1", "l5", "l5:r3" for a selected row), so a shared link reopens there.
// Within a level the map zooms and pans continuously (wheel, pinch, drag, + −, arrows); past a
// threshold it flies to the next level, anchored on the point under the pointer. The camera lives in
// module state keyed by view, level and focus, so the shell's live re-render never resets or replays it;
// the fly is a Web Animation run only when the level changes, and reduced motion jumps instead.
// Every picture is aria-hidden with a text equivalent beside it (cards, lists, the table).
// The page bundle shares one scope, and build/inline.ts lists one file per paradigm: everything is
// here and every top-level name starts with `earth` or `EARTH_`.
import { esc } from "../format.js";
import { byId, fmtMetric, numberTile, VIEWS } from "../nav.js";
import { clamp, orthographic, pathNum, polarToXY, TAU } from "./geometry.js";
import { BAND_WORD, pctText, SEVERITY, tallyOf } from "./shared.js";

// ---------- the six altitudes ----------
/** Each altitude: its name, Google Earth's eye altitude for it and what it shows. */
export const EARTH_LEVELS = [
  { key: "planet", label: "Planet", eye: "20,000 km", hint: "Every project" },
  { key: "continent", label: "Continent", eye: "2,500 km", hint: "The ten views" },
  { key: "region", label: "Region", eye: "300 km", hint: "Key numbers" },
  { key: "city", label: "City", eye: "20 km", hint: "One metric" },
  { key: "district", label: "District", eye: "2 km", hint: "Series and tables" },
  { key: "street", label: "Street", eye: "50 m", hint: "The items" },
];
/** The default altitude: where the parity gate holds. */
export const EARTH_DEFAULT = 2;

/** The levels a view can be at: the Glossary has no numbers, so it stops at its region. */
export const earthRange = (view) => ({ min: 0, max: view === "glossary" ? EARTH_DEFAULT : EARTH_LEVELS.length - 1 });

/**
 * An `alt` from the URL as { level, focus }, or null when it is not one of Earth's. Street's focus is
 * a selected row ("l5:r3" → 3); City's ("l3:cost.estimated") is kept as text; a bad focus is dropped.
 */
export function earthParseAlt(alt) {
  const m = /^l([0-5])(?::([a-z0-9][\w.-]{0,47}))?$/i.exec(alt ?? "");
  if (!m) return null;
  const level = Number(m[1]);
  const f = m[2] ?? null;
  const row = /^r(\d{1,3})$/.exec(f ?? "");
  const focus = level === 5 ? (row ? Number(row[1]) : null) : level === 3 ? f : null;
  return { level, focus };
}

/**
 * The `alt` for a level Earth keeps itself (0, 1, 5 and a selected row); null for 2–4, which the shell's state says.
 * @param {number} level
 * @param {number | string | null} [focus]
 */
export function earthAltFor(level, focus = null) {
  if (level === 0 || level === 1) return `l${level}`;
  if (level !== 5) return null;
  return Number.isInteger(focus) && focus >= 0 && focus < 1000 ? `l5:r${focus}` : "l5";
}

/** The altitude a page state is at: Earth's own alt (0, 1, 5), else details (4), an open Why? (3) or the region (2). */
export function earthLevelOf(view, ctx, m) {
  const a = earthParseAlt(ctx?.alt);
  const own = a && a.level !== 3 && a.level !== 4 && a.level !== 2 ? a.level : null;
  if (view === "glossary") return own != null && own < EARTH_DEFAULT ? own : EARTH_DEFAULT;
  if (own != null) return own;
  if (ctx?.details) return 4;
  return m?.why?.metric ? 3 : EARTH_DEFAULT;
}

/** The altitude at a continuous zoom z: its whole part, held to the six levels. */
export const earthLevelAt = (z) => clamp(Math.floor(z), 0, EARTH_LEVELS.length - 1);

/**
 * The URL change that flies to `target`: s = { view, metric, first, row } where `first` is the key
 * number City opens when none is (the one that most needs a look). Null when there is nowhere to go.
 */
export function earthPatchTo(target, s) {
  const r = earthRange(s.view);
  if (!(target >= r.min && target <= r.max)) return null;
  if (target < EARTH_DEFAULT) return { alt: earthAltFor(target), metric: null, details: false };
  if (target === EARTH_DEFAULT) return { view: s.view, alt: null, metric: null, details: false };
  if (target === 3) {
    const metric = s.metric ?? s.first ?? null;
    return metric ? { view: s.view, alt: null, metric, details: false } : null;
  }
  if (target === 4) return { view: s.view, alt: null, details: true };
  return { view: s.view, alt: earthAltFor(5, s.row ?? null), details: true };
}

/**
 * One level in (dir 1) or out (−1) from s.level, flying towards s.focus (a view from the continent,
 * a metric from the region). Out of a district with no Why? open lands back on the region.
 */
export function earthStepPatch(dir, s) {
  if (dir < 0 && s.level === 4) return { alt: null, details: false };
  if (dir > 0 && s.level === 1) return earthPatchTo(EARTH_DEFAULT, { ...s, view: s.focus ?? s.view });
  if (dir > 0 && s.level === EARTH_DEFAULT) return earthPatchTo(3, { ...s, metric: s.focus ?? s.metric });
  return earthPatchTo(s.level + dir, s);
}

// ---------- the camera: continuous zoom and pan within a level ----------
/** How much the map magnifies across one level, the pan slack at rest, and how long a fly locks the wheel. */
export const EARTH_K = 2.5;
export const EARTH_SLACK = 0.08;
export const EARTH_LOCK_MS = 450;
/** A camera at rest: no zoom into the level yet (f = 0), centred, unlocked. */
export const earthCamRest = () => ({ f: 0, x: 0, y: 0, lock: 0 });

/** The map's scale at f, the way through a level (0..1). */
export const earthScale = (f) => EARTH_K ** clamp(f, 0, 1);

/** The camera zoomed to f2 keeping the anchor (px from the stage's centre) still under the pointer. */
export function earthZoomAt(cam, f2, anchor) {
  const ratio = earthScale(f2) / earthScale(cam.f);
  return { ...cam, f: clamp(f2, 0, 1), x: anchor.x - (anchor.x - cam.x) * ratio, y: anchor.y - (anchor.y - cam.y) * ratio };
}

/** How far the map may pan from centre at scale k across `size` px: its overhang plus a little slack. */
export const earthPanLimit = (k, size) => Math.max(0, ((k - 1) * size) / 2) + size * EARTH_SLACK;

/** The camera with its pan held inside the limits for a w × h stage. */
export function earthClampCam(cam, w, h) {
  const k = earthScale(cam.f);
  const lx = earthPanLimit(k, w);
  const ly = earthPanLimit(k, h);
  return { ...cam, x: clamp(cam.x, -lx, lx), y: clamp(cam.y, -ly, ly) };
}

/** The camera panned by (dx, dy) px, held to its limits. */
export const earthPan = (cam, dx, dy, w, h) => earthClampCam({ ...cam, x: cam.x + dx, y: cam.y + dy }, w, h);

/**
 * A wheel or pinch step: { dy, pinch, lines } at time `now` on a stage { level, min, max, w, h, anchor }.
 * Zooms the camera about the anchor; crossing the level's end flies (fly ±1) and locks the wheel for a
 * moment so one flick never skips two levels. At the outermost or innermost level it holds.
 */
export function earthWheel(cam, input, now, st) {
  if (now < cam.lock) return { cam, fly: 0 };
  const d = -input.dy * (input.lines ? 16 : 1) * (input.pinch ? 0.012 : 0.0025);
  const f = cam.f + d;
  const rest = { ...earthCamRest(), lock: now + EARTH_LOCK_MS };
  if (f >= 1 && st.level < st.max) return { cam: rest, fly: 1 };
  if (f < 0 && cam.f <= 0 && st.level > st.min) return { cam: rest, fly: -1 };
  return { cam: earthClampCam(earthZoomAt(cam, clamp(f, 0, 1), st.anchor), st.w, st.h), fly: 0 };
}

/** The camera's CSS transform. */
export const earthTransform = (cam) => `translate(${pathNum(cam.x)}px,${pathNum(cam.y)}px) scale(${pathNum(earthScale(cam.f))})`;

// ---------- module state: what Earth remembers while the page is open ----------
/**
 * The page's hooks (set by mount), the projects the shell lists, each view's last answer (for the
 * continent and the planet's health), each place's camera and each street's items.
 */
/** @type {{ page: any, projects: { root: string, name: string | undefined, sessions: number | null, current: boolean }[], memo: Map<string, any>, cams: Map<string, any>, street: Map<string, any>, lastLevel: Map<string, number> }} */
export const earthWorld = { page: null, projects: [], memo: new Map(), cams: new Map(), street: new Map(), lastLevel: new Map() };
/** Forgets everything (a new page, or a test). */
export function earthReset() {
  earthWorld.page = null;
  earthWorld.projects = [];
  for (const k of ["memo", "cams", "street", "lastLevel"]) earthWorld[k].clear();
}
/** The page's current state from its hooks, or {} before mount. */
const earthState = () => earthWorld.page?.state() ?? {};
/** The scope a remembered answer or item list belongs to. */
const earthScopeKey = (s) => [s.project, s.range, s.product, s.branch, s.session].map((x) => x ?? "").join("|");
/** Where a camera is kept: one per view, level and focus. */
export const earthCamKey = (view, level, focus) => `${view}|${level}|${focus ?? ""}`;
export const earthCamOf = (key) => earthWorld.cams.get(key) ?? earthCamRest();

/** The worst verdict among key numbers (bad, warn, good, else unknown). */
export const earthWorst = (nums) => nums.reduce((w, k) => (SEVERITY[k.verdict] > SEVERITY[w] ? k.verdict : w), "unknown");

/** Remembers a view's answer for the continent and the planet: headline, verdicts, worst. */
export function earthRemember(view, m) {
  earthWorld.memo.set(`${earthState().project ?? ""}|${view}`, { headline: m.headline, verdicts: m.keyNumbers.map((k) => k.verdict), worst: earthWorst(m.keyNumbers) });
}
const earthMemoOf = (view) => earthWorld.memo.get(`${earthState().project ?? ""}|${view}`) ?? null;

/** The shell's project picker options as places: root, a short name, sessions and which one is open. */
export function earthProjectsFrom(options) {
  return [...(options ?? [])].filter((o) => o.value).map((o) => {
    const label = String(o.textContent ?? "");
    const n = /(\d[\d,]*) sessions?/.exec(label);
    return { root: o.value, name: label.split(" · ")[0], sessions: n ? Number(n[1].replace(/,/g, "")) : null, current: !!o.selected };
  });
}

/** The open project's health from the views read so far: judged key numbers that are good. */
export function earthHealth() {
  const p = `${earthState().project ?? ""}|`;
  const judged = [...earthWorld.memo].filter(([k]) => k.startsWith(p)).flatMap(([, v]) => v.verdicts).filter((v) => v !== "unknown");
  const regions = [...earthWorld.memo.keys()].filter((k) => k.startsWith(p)).length;
  return { good: judged.filter((v) => v === "good").length, judged: judged.length, regions };
}

// ---------- the globe (planet and region) ----------
/** Where each view sits on the globe (degrees). The region looks straight down on its view. */
export const EARTH_PLACES = {
  overview: { lon: 10, lat: 22 },
  flow: { lon: 48, lat: 8 },
  quality: { lon: 86, lat: 30 },
  cost: { lon: 122, lat: -6 },
  practices: { lon: 158, lat: 24 },
  setup: { lon: -150, lat: 38 },
  coach: { lon: -112, lat: 6 },
  discover: { lon: -74, lat: -22 },
  improvements: { lon: -38, lat: 12 },
  glossary: { lon: -8, lat: 46 },
};
const EARTH_C = 200;
const EARTH_R = 170;

/** (lon, lat) on the globe looking at `at`; a point on the far side is pinned to the rim, so shapes that cross it stay on the disc. */
function earthProject(lon, lat, at) {
  const p = orthographic(lon, lat, at.lon, at.lat, EARTH_R, EARTH_C, EARTH_C);
  if (p.visible) return p;
  const d = Math.max(Math.hypot(p.x - EARTH_C, p.y - EARTH_C), 1e-9);
  return { x: EARTH_C + ((p.x - EARTH_C) / d) * EARTH_R, y: EARTH_C + ((p.y - EARTH_C) / d) * EARTH_R, visible: false };
}
const earthPt = (p) => `${pathNum(p.x)} ${pathNum(p.y)}`;

/** The point `dist` degrees from (lon, lat) on bearing b (radians, 0 = north): good enough for small shapes. */
function earthOffset(lon, lat, dist, b) {
  return { lon: lon + (dist * Math.sin(b)) / Math.max(0.2, Math.cos((lat * Math.PI) / 180)), lat: lat + dist * Math.cos(b) };
}

/** Land: continents and islands as wobbly blobs around seeds [lon, lat, radius, seed, dry?]. One sits under each place. */
const earthLand = [
  ...Object.values(EARTH_PLACES).map((p, i) => [p.lon + 5, p.lat - 4, 15 + (i % 3) * 4, i + 1, i % 4 === 2]),
  [30, -30, 14, 11, true], [-20, 52, 9, 12, false], [70, -42, 8, 13, false], [100, 58, 16, 14, false],
  [-130, -20, 11, 15, true], [-60, 50, 12, 16, false], [175, -30, 9, 17, false], [-170, 0, 6, 18, false],
];

/** A blob's outline as a smooth closed path through the midpoints of its projected points, or "" when it is all on the far side. */
function earthBlob([lon, lat, r, seed], at) {
  const pts = Array.from({ length: 22 }, (_, k) => {
    const b = (k / 22) * TAU;
    const rr = r * (1 + 0.26 * Math.sin(3 * b + seed) + 0.13 * Math.sin(5 * b + 2 * seed) + 0.07 * Math.sin(9 * b + 3 * seed));
    const o = earthOffset(lon, lat, rr, b);
    return earthProject(o.lon, o.lat, at);
  });
  if (!pts.some((p) => p.visible)) return "";
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  let d = `M${earthPt(mid(pts.at(-1), pts[0]))}`;
  pts.forEach((p, i) => { d += ` Q${earthPt(p)} ${earthPt(mid(p, pts[(i + 1) % pts.length]))}`; });
  return `${d} Z`;
}

/** Lines of (lon, lat) points drawn only where they face us, each visible run its own subpath. */
function earthRuns(lines, at) {
  let d = "";
  for (const line of lines) {
    let run = [];
    for (const p of [...line.map(([lon, lat]) => earthProject(lon, lat, at)), { visible: false }]) {
      if (p.visible) { run.push(p); continue; }
      if (run.length > 1) d += `M${run.map(earthPt).join(" L")} `;
      run = [];
    }
  }
  return d.trim();
}
const earthSteps = (a, b, step) => Array.from({ length: Math.floor((b - a) / step) + 1 }, (_, i) => a + i * step);
const earthGraticule = [
  ...earthSteps(-180, 150, 30).map((lon) => earthSteps(-90, 90, 5).map((lat) => [lon, lat])),
  ...earthSteps(-60, 60, 30).map((lat) => earthSteps(-180, 180, 5).map((lon) => [lon, lat])),
];

/** Contour lines round a place: one more ring for each key number that needs a look. */
function earthContours(at, nums) {
  const n = 2 + nums.filter((k) => k.verdict === "warn" || k.verdict === "bad").length;
  return Array.from({ length: n }, (_, i) => {
    const pts = Array.from({ length: 36 }, (_, k) => {
      const b = (k / 36) * TAU;
      const o = earthOffset(at.lon, at.lat, (3.2 + 3.4 * i) * (1 + 0.14 * Math.sin(4 * b + i * 1.7)), b);
      return earthProject(o.lon, o.lat, at);
    });
    return `M${pts.map(earthPt).join(" L")} Z`;
  }).join(" ");
}

/** City lights for the night side: a few points inside each blob that faces us. */
function earthLights(at) {
  const out = [];
  for (const [lon, lat, r, seed] of earthLand) {
    for (let k = 0; k < 5; k++) {
      const o = earthOffset(lon, lat, r * (k === 0 ? 0 : 0.35 + 0.1 * k), seed + k * 1.9);
      const p = earthProject(o.lon, o.lat, at);
      if (p.visible) out.push(`<circle class="earth-light" cx="${pathNum(p.x)}" cy="${pathNum(p.y)}" r="${k === 0 ? 1.8 : 1.1}"/>`);
    }
  }
  return out.join("");
}

/** The globe's sea, land, graticule and lights looking at `at`, with `inner` drawn on the land and `over` above the shading. */
function earthSphere(id, at, inner, over = "") {
  const land = earthLand.map((b) => [b, earthBlob(b, at)]).filter(([, d]) => d);
  const u = (k) => `earth-${k}-${id}`;
  return `<defs><radialGradient id="${u("sea")}" cx="38%" cy="32%" r="75%"><stop offset="0" style="stop-color:var(--earth-sea)"/><stop offset="1" style="stop-color:var(--earth-sea2)"/></radialGradient><radialGradient id="${u("atmo")}" r="50%"><stop offset=".84" style="stop-color:var(--earth-atmo);stop-opacity:0"/><stop offset=".88" style="stop-color:var(--earth-atmo)"/><stop offset="1" style="stop-color:var(--earth-atmo);stop-opacity:0"/></radialGradient><radialGradient id="${u("shade")}" cx="30%" cy="26%" r="80%"><stop offset=".55" style="stop-color:var(--earth-shade);stop-opacity:0"/><stop offset="1" style="stop-color:var(--earth-shade)"/></radialGradient><clipPath id="${u("clip")}"><circle cx="200" cy="200" r="${EARTH_R}"/></clipPath></defs><circle class="earth-atmo" cx="200" cy="200" r="${EARTH_R + 26}" fill="url(#${u("atmo")})"/><circle class="earth-sea" cx="200" cy="200" r="${EARTH_R}" fill="url(#${u("sea")})"/><g clip-path="url(#${u("clip")})">${land.map(([b, d]) => `<path class="earth-land${b[4] ? " earth-dry" : ""}" d="${d}"/>`).join("")}<path class="earth-grid" d="${earthRuns(earthGraticule, at)}"/>${earthLights(at)}${inner}</g><circle class="earth-shading" cx="200" cy="200" r="${EARTH_R}" fill="url(#${u("shade")})"/>${over}`;
}

/** How high a placemark stands: the more it needs a look, the higher (elevation is attention). */
const earthHeight = (verdict) => [18, 24, 36, 48][SEVERITY[verdict]];

/**
 * The region's globe: close over the view's place with contour lines round it, the other places as
 * dots, and one numbered pin per key number standing as high as it needs a look. A picture only:
 * aria-hidden, nothing in it is a control (a pin names its metric for the pointer's fly-in).
 */
export function earthGlobe(view, m) {
  const at = EARTH_PLACES[view];
  const cities = Object.entries(EARTH_PLACES)
    .map(([k, p]) => [k, earthProject(p.lon, p.lat, at)])
    .filter(([, p]) => p.visible)
    .map(([k, p]) => `<circle class="earth-city${k === view ? " earth-here" : ""}" cx="${pathNum(p.x)}" cy="${pathNum(p.y)}" r="${k === view ? 5 : 3}"/>`)
    .join("");
  const nums = m.keyNumbers;
  const pins = nums
    .map((k, i) => {
      const a = (-0.62 + (1.24 * i) / Math.max(1, nums.length - 1)) * (TAU / 4);
      const g = polarToXY(EARTH_C, EARTH_C, i % 2 ? 108 : 82, a);
      const h = earthHeight(k.verdict);
      const open = k.open ? " earth-open" : "";
      return `<g class="earth-pin earth-p-${esc(k.verdict)}${open}" data-earth-focus="${esc(k.id)}"><ellipse class="earth-shadow" cx="${pathNum(g.x)}" cy="${pathNum(g.y)}" rx="7" ry="2.5"/><line class="earth-stem" x1="${pathNum(g.x)}" y1="${pathNum(g.y)}" x2="${pathNum(g.x)}" y2="${pathNum(g.y - h)}"/>${k.open ? `<circle class="earth-halo" cx="${pathNum(g.x)}" cy="${pathNum(g.y - h)}" r="20"/>` : ""}<circle class="earth-head" cx="${pathNum(g.x)}" cy="${pathNum(g.y - h)}" r="${k.open ? 15 : 12}"/><text x="${pathNum(g.x)}" y="${pathNum(g.y - h + 4.5)}">${i + 1}</text></g>`;
    })
    .join("");
  return `<svg class="earth-globe" viewBox="0 0 400 400" aria-hidden="true" focusable="false">${earthSphere(esc(view), at, `<path class="earth-contour" d="${earthContours(at, nums)}"/>${cities}`, `<g class="earth-pins">${pins}</g>`)}</svg>`;
}

// ---------- level 0: the planet ----------
const EARTH_PLANET_AT = { lon: 30, lat: 12 };
/** Where the i-th of n projects sits on the planet: spread along the facing side, alternately north and south. */
export function earthProjectPlace(i, n) {
  const step = Math.min(34, 130 / Math.max(1, n - 1));
  return { lon: EARTH_PLANET_AT.lon + (i - (n - 1) / 2) * step, lat: EARTH_PLANET_AT.lat + (i % 2 ? -16 : 14) };
}
/** A health ring: the share good as an arc round the place, dashed all round when it is not known. */
function earthRing(x, y, share) {
  const r = 15;
  const base = `<circle class="earth-ring-bg" cx="${pathNum(x)}" cy="${pathNum(y)}" r="${r}"/>`;
  if (share == null) return `${base}<circle class="earth-ring-none" cx="${pathNum(x)}" cy="${pathNum(y)}" r="${r}"/>`;
  const c = TAU * r;
  return `${base}<circle class="earth-ring" cx="${pathNum(x)}" cy="${pathNum(y)}" r="${r}" stroke-dasharray="${pathNum(c * share)} ${pathNum(c)}" transform="rotate(-90 ${pathNum(x)} ${pathNum(y)})"/>`;
}
/** What the planet knows of a project's health, in words and as a share (null when not known here). */
function earthPlaceHealth(p) {
  if (!p.current) return { share: null, text: "Health not read from here: fly in to read it" };
  const h = earthHealth();
  if (!h.judged) return { share: null, text: "Health not judged yet: visit its views" };
  return { share: h.good / h.judged, text: `${h.good} of ${h.judged} judged numbers good, across ${h.regions} ${h.regions === 1 ? "view" : "views"} read` };
}
/** The places on the planet: the shell's projects, or this one alone when it lists none. */
const earthPlaces = () => (earthWorld.projects.length ? earthWorld.projects : [{ root: "", name: "This project", sessions: null, current: true }]);

/** Level 0's picture: the whole globe, each project a place with its health ring. */
export function earthPlanetMap() {
  const ps = earthPlaces().slice(0, 12);
  const marks = ps.map((p, i) => {
    const at = earthProjectPlace(i, ps.length);
    const q = earthProject(at.lon, at.lat, EARTH_PLANET_AT);
    const h = earthPlaceHealth(p);
    return `<g class="earth-place${p.current ? " earth-here" : ""}" data-earth-project="${esc(p.root)}">${earthRing(q.x, q.y, h.share)}<circle class="earth-place-dot" cx="${pathNum(q.x)}" cy="${pathNum(q.y)}" r="${p.current ? 6 : 4.5}"/><text class="earth-place-l" x="${pathNum(q.x)}" y="${pathNum(q.y + 30)}">${esc(p.name)}</text></g>`;
  }).join("");
  return `<svg class="earth-planet" viewBox="0 0 400 400" aria-hidden="true" focusable="false">${earthSphere("planet", EARTH_PLANET_AT, "", marks)}</svg>`;
}

/** Level 0's text: every project as a place to fly into, the open one marked, and a note when only it is known. */
export function earthPlanetPanel() {
  const ps = earthPlaces();
  const items = ps.map((p) => {
    const h = earthPlaceHealth(p);
    return `<li class="earth-card earth-proj${p.current ? " earth-here" : ""}"><button type="button" class="earth-go" data-earth-to="1"${p.root ? ` data-earth-project="${esc(p.root)}"` : ""}${p.current ? ' aria-current="true"' : ""}><span class="earth-go-t">${esc(p.name)}</span><span class="earth-go-s">${p.current ? "You are here · " : ""}${p.sessions == null ? "" : `${p.sessions} ${p.sessions === 1 ? "session" : "sessions"} · `}${esc(h.text)}</span></button></li>`;
  }).join("");
  const note = earthWorld.projects.length > 1 ? "" : `<p class="meta earth-note">Only this project is listed here. Other projects appear as places once Wit has read their Claude Code sessions.</p>`;
  return `<section class="earth-panel" aria-labelledby="earth-ph"><h2 id="earth-ph">Projects on this machine</h2><ul class="earth-cards">${items}</ul>${note}</section>`;
}

// ---------- level 1: the continent ----------
const EARTH_COLS = 5;
const EARTH_MAP_W = 800;
const EARTH_MAP_H = 440;
/** The continent's lattice point (i, j): the map's corners and edges stay put, inner points wander a little. */
function earthLattice(i, j) {
  const x = 40 + (i * (EARTH_MAP_W - 80)) / EARTH_COLS;
  const y = 40 + (j * (EARTH_MAP_H - 80)) / 2;
  const inner = (i > 0 && i < EARTH_COLS ? 1 : 0) * (j > 0 && j < 2 ? 1 : 0);
  return { x: x + inner * 22 * Math.sin(i * 2.3 + j), y: y + (i > 0 && i < EARTH_COLS ? 18 : 0) * Math.sin(i * 1.7 + j * 2.1) };
}
/** A wobbly border from a to b, the same both ways round, so neighbouring regions share it exactly. */
function earthEdge(a, b, seed) {
  const pts = [];
  for (let t = 1; t < 5; t++) {
    const s = t / 5;
    const w = 9 * Math.sin(seed * 3.1 + t * 1.9);
    const nx = -(b.y - a.y);
    const ny = b.x - a.x;
    const len = Math.hypot(nx, ny);
    pts.push({ x: a.x + (b.x - a.x) * s + (nx / len) * w, y: a.y + (b.y - a.y) * s + (ny / len) * w });
  }
  return pts;
}
/** The border between two lattice points, walked from (i0, j0) to (i1, j1). */
function earthBorder(i0, j0, i1, j1) {
  const fwd = i0 < i1 || (i0 === i1 && j0 < j1);
  const [a, b] = fwd ? [[i0, j0], [i1, j1]] : [[i1, j1], [i0, j0]];
  const pts = earthEdge(earthLattice(...a), earthLattice(...b), a[0] * 7 + a[1] * 3 + b[0] * 5 + b[1] * 11);
  return fwd ? pts : pts.reverse();
}
/** Region n's outline (row-major, five a row) as points round it. */
export function earthRegionShape(n) {
  const c = n % EARTH_COLS;
  const r = Math.floor(n / EARTH_COLS);
  const corners = [[c, r], [c + 1, r], [c + 1, r + 1], [c, r + 1]];
  return corners.flatMap(([i, j], k) => {
    const [i1, j1] = corners[(k + 1) % 4];
    return [earthLattice(i, j), ...earthBorder(i, j, i1, j1)];
  });
}
const earthCentroid = (pts) => ({ x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length });
const earthPoly = (pts) => `M${pts.map(earthPt).join(" L")} Z`;
const earthShrink = (pts, c, t) => pts.map((p) => ({ x: c.x + (p.x - c.x) * t, y: c.y + (p.y - c.y) * t }));

/** A view's verdict on the continent: what was read for it (the open view live), else not read yet. */
function earthRegionOf(view, current, m) {
  if (view === current && m && !m.loading) return { headline: m.headline, worst: earthWorst(m.keyNumbers), read: true };
  const memo = earthMemoOf(view);
  return memo ? { headline: memo.headline, worst: memo.worst, read: true } : { headline: null, worst: "unknown", read: false };
}

/** Level 1's picture: the ten views as regions of terrain, tinted by verdict, contoured by how much they need a look. */
export function earthContinentMap(view, m) {
  const regions = VIEWS.map((v, n) => {
    const shape = earthRegionShape(n);
    const c = earthCentroid(shape);
    const r = earthRegionOf(v.key, view, m);
    const rings = Array.from({ length: 1 + SEVERITY[r.worst] }, (_, i) => `<path class="earth-iso" d="${earthPoly(earthShrink(shape, c, 0.78 - i * 0.18))}"/>`).join("");
    return `<g class="earth-region earth-t-${r.worst}${v.key === view ? " earth-here" : ""}${r.read ? "" : " earth-unread"}" data-earth-focus="${v.key}"><path class="earth-terrain" d="${earthPoly(shape)}"/>${rings}<text class="earth-region-l" x="${pathNum(c.x)}" y="${pathNum(c.y + 5)}">${esc(v.label)}</text></g>`;
  }).join("");
  const coast = earthPoly([0, 1, 2, 3, 4, 5].map((i) => earthLattice(i, 0)).concat([5, 4, 3, 2, 1, 0].map((i) => earthLattice(i, 2))));
  return `<svg class="earth-continent" viewBox="0 0 ${EARTH_MAP_W} ${EARTH_MAP_H}" aria-hidden="true" focusable="false"><path class="earth-coast" d="${coast}"/>${regions}</svg>`;
}

/** Level 1's text: each view as a region to fly into, with its verdict and headline (or its question, not read yet). */
export function earthContinentPanel(view, m) {
  const items = VIEWS.map((v) => {
    const r = earthRegionOf(v.key, view, m);
    const word = r.read ? BAND_WORD[r.worst] ?? "Read in context" : "Not read yet";
    return `<li class="earth-card earth-t-${r.worst}${v.key === view ? " earth-here" : ""}"><button type="button" class="earth-go" data-earth-to="2" data-earth-focus="${v.key}"${v.key === view ? ' aria-current="true"' : ""}><span class="earth-go-t"><span class="earth-swatch" aria-hidden="true"></span>${esc(v.label)} <span class="earth-go-v">${esc(word)}</span></span><span class="earth-go-s">${esc(r.headline ?? v.question)}</span></button></li>`;
  }).join("");
  return `<section class="earth-panel" aria-labelledby="earth-ch"><h2 id="earth-ch">The project's ten views</h2><ul class="earth-cards earth-regions">${items}</ul><p class="meta earth-note">Views you have not opened this visit show their question; fly in to read them.</p></section>`;
}

// ---------- level 2: the region (Classic's level, in placemarks) ----------
/** The elevation profile across the placemarks: a ridge whose height at each numbered waypoint is how much that number needs a look. */
export function earthProfile(view, m) {
  const nums = m.keyNumbers;
  if (nums.length < 2) return "";
  const W = 640;
  const base = 84;
  const pts = nums.map((k, i) => ({ x: 60 + (i * (W - 120)) / (nums.length - 1), y: base - [8, 18, 44, 66][SEVERITY[k.verdict]], k }));
  const all = [{ x: 0, y: base - 4 }, ...pts, { x: W, y: base - 4 }];
  let d = `M${earthPt(all[0])}`;
  for (let i = 1; i < all.length; i++) {
    const a = all[i - 1];
    const b = all[i];
    const mx = (a.x + b.x) / 2;
    d += ` C${pathNum(mx)} ${pathNum(a.y)} ${pathNum(mx)} ${pathNum(b.y)} ${earthPt(b)}`;
  }
  const id = `earth-prof-${esc(view)}`;
  const marks = pts.map((p, i) => `<span class="earth-wp earth-p-${esc(p.k.verdict)}" style="left:${pathNum((p.x / W) * 100)}%;top:${pathNum(p.y)}px">${i + 1}</span>`).join("");
  return `<figure class="earth-profile"><div class="earth-prof-plot" aria-hidden="true"><svg viewBox="0 0 ${W} 96" preserveAspectRatio="none" focusable="false"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--new);stop-opacity:.32"/><stop offset="1" style="stop-color:var(--new);stop-opacity:0"/></linearGradient></defs><path class="earth-prof-base" d="M0 ${base} L${W} ${base}"/><path class="earth-prof-area" d="${d} L${W} 96 L0 96 Z" fill="url(#${id})"/><path class="earth-prof-line" d="${d}"/>${pts.map((p) => `<path class="earth-prof-tick" d="M${earthPt(p)} L${pathNum(p.x)} ${base}"/>`).join("")}</svg>${marks}</div><figcaption class="meta">Elevation profile: the higher the ground, the more that placemark needs a look. Its numbers are the cards above.</figcaption></figure>`;
}

const earthTourTitle = { coach: "Coaching tour", discover: "Expedition", improvements: "The route ahead" };
/** A Voyager-style guided tour for Coach, Discover and Improvements: headline, each key number, then the next step. */
export function earthTour(view, m) {
  const title = earthTourTitle[view];
  if (!title) return "";
  const first = m.actions[0];
  const stops = [
    { k: "Start here", t: m.headline },
    ...m.keyNumbers.map((k) => ({ k: k.label, t: BAND_WORD[k.verdict] ? `${k.display} · ${BAND_WORD[k.verdict]}` : k.display })),
    { k: "Next", t: first ? `${first.what} (${first.impact})` : "Fly down to the district for the full detail." },
  ];
  return `<section class="earth-tour" aria-labelledby="earth-tour-${esc(view)}"><div class="earth-tour-h"><span class="earth-eyebrow">Voyager</span><h2 id="earth-tour-${esc(view)}">${title}</h2></div><ol class="earth-stops">${stops.map((s, i) => `<li class="earth-stop${i === 0 ? " earth-first" : ""}"><span class="earth-stop-n" aria-hidden="true">${i + 1}</span><span class="earth-stop-k">${esc(s.k)}</span><span class="earth-stop-t">${esc(s.t)}</span></li>`).join("")}</ol></section>`;
}

const earthStatusWord = { suggested: "Suggested", applied: "Applied", measuring: "Measuring", worked: "Worked", didnt: "Didn't help", dismissed: "Dismissed" };
/** Flagged placemarks: the view's actions (findings with a fix), where Classic's summary does not already list them. */
export function earthPlacemarks(view, m) {
  if (view === "overview" || view === "improvements" || !m.actions.length) return "";
  const name = (id) => m.keyNumbers.find((k) => k.id === id)?.label ?? id;
  const items = m.actions.map((a) => `<li class="earth-flag earth-f-${esc(a.status)}"><span class="earth-flag-pin" aria-hidden="true"></span><span class="earth-flag-b"><b>${esc(a.what)}</b> <span class="earth-flag-s">${esc(earthStatusWord[a.status] ?? a.status)}</span><span class="meta">${esc(a.impact)}${a.metric ? ` · on ${esc(name(a.metric))}` : ""}</span></span></li>`);
  return `<section class="earth-flags" aria-labelledby="earth-flags-${esc(view)}"><h2 id="earth-flags-${esc(view)}">Flagged placemarks</h2><ul>${items.join("")}</ul><p class="meta">Open a placemark above for its fix.</p></section>`;
}

/** The placemarks counted by band, in words: "4 placemarks · 1 bad · 2 need a look". */
const EARTH_TALLY = { bad: "bad", warn: (n) => (n === 1 ? "needs a look" : "need a look"), good: "good" };
export function earthTally(nums) {
  const parts = tallyOf(nums.map((k) => k.verdict), EARTH_TALLY).map(([, t]) => t);
  return `<p class="earth-tally">${nums.length} placemarks${parts.map((x) => ` · ${x}`).join("")}</p>`;
}

/** The key numbers as numbered placemark cards (the pins' text equivalent, and the Why? and ⓘ controls). */
export function earthCards(m, compact = false) {
  const cards = m.keyNumbers.map((k, i) => `<li class="earth-pm"><span class="earth-badge earth-b-${esc(k.verdict)}" aria-hidden="true">${i + 1}</span>${numberTile({ id: k.id, name: k.label, display: k.display, status: k.verdict, trend: k.trend, value: k.value }, k.open)}</li>`).join("");
  return `<ol class="earth-pms${compact ? " earth-pms-s" : ""}" aria-label="${compact ? "Nearby: the view's key numbers" : "Placemarks: the key numbers"}">${cards}</ol>`;
}

/** The details control as Earth words it: fly down to the district, or climb back from it (Classic's data-act). */
function earthDetailsBtn(view, m) {
  if (!m.details.toggle) return "";
  const open = m.details.open;
  return `<button type="button" class="btn earth-descend" data-act="details" aria-expanded="${open}" aria-controls="det-${esc(view)}">${open ? `Climb to ${m.why.metric ? "the city" : "the region"} · Hide details` : "Fly down to the district · Show details"}</button>`;
}
const earthNotes = (m) => (m.extraHtml ? `<div class="earth-notes">${m.extraHtml}</div>` : "");

/** The location card over the map: eyebrow, lens note, headline, a line of context and the coach line. */
function earthLoc(eyebrow, m, extra = "") {
  return `<div class="earth-loc"><p class="earth-eyebrow"><span class="earth-dot" aria-hidden="true"></span>${esc(eyebrow)}</p>${m.lens}<p class="headline">${esc(m.headline)}</p>${extra}${m.coachLine ? `<p class="coach-line"><a href="#coach">${esc(m.coachLine)}</a></p>` : ""}</div>`;
}

// ---------- level 3: the city ----------
/** City's picture: a street grid round a plaza (the metric), its neighbours as smaller squares. */
export function earthCityMap(m, id) {
  const blocks = [];
  for (let i = 0; i < 9; i++) for (let j = 0; j < 4; j++) {
    const x = 18 + i * 70 + (j % 2) * 12;
    const y = 18 + j * 70;
    if (Math.abs(x - 300) < 90 && Math.abs(y - 140) < 70) continue;
    blocks.push(`<rect class="earth-block" x="${x}" y="${y}" width="${48 + ((i * 7 + j * 3) % 3) * 6}" height="${44 + ((i + j) % 2) * 8}" rx="4"/>`);
  }
  const k = m.keyNumbers.find((n) => n.id === id);
  const verdict = k ? k.verdict : "unknown";
  const others = m.keyNumbers.filter((n) => n.id !== id).map((n, i) => {
    const p = polarToXY(320, 150, 120, -1.2 + i * 1.2);
    return `<g class="earth-square earth-p-${esc(n.verdict)}" data-earth-focus="${esc(n.id)}"><circle cx="${pathNum(p.x)}" cy="${pathNum(p.y)}" r="9"/></g>`;
  }).join("");
  return `<svg class="earth-city-map" viewBox="0 0 640 300" aria-hidden="true" focusable="false"><path class="earth-river" d="M-10 252 C120 220 220 290 360 258 S560 210 650 236"/>${blocks.join("")}<path class="earth-road earth-road-main" d="M0 150 H640 M320 0 V300"/><path class="earth-road" d="M0 60 L640 80 M0 236 L640 220 M150 0 L170 300 M480 0 L462 300"/>${others}<g class="earth-plaza earth-p-${esc(verdict)}"><circle class="earth-plaza-ring" cx="320" cy="150" r="46"/><circle class="earth-head" cx="320" cy="150" r="22"/></g></svg>`;
}

/** A metric's bands in words, from its definition: where good ends and where it turns bad. */
export function earthBands(def) {
  const b = def?.bands;
  if (!b) return "This number has no bands: read it against its trend and its neighbours.";
  const dir = def.direction === "lower" ? "at most" : "at least";
  const t = (v) => fmtMetric(def, v);
  if ("elite" in b) return `Elite ${dir} ${t(b.elite)}, high ${dir} ${t(b.high)}, medium ${dir} ${t(b.medium)}; anything else is low.`;
  return `Good ${dir} ${t(b.good)}, worth a look ${dir} ${t(b.ok)}; anything else needs attention.`;
}

/** City's facts: the value, its verdict and trend, the definition and how sure the reading is. */
export function earthCityFacts(m, def, id) {
  const k = m.keyNumbers.find((n) => n.id === id) ?? null;
  const verdict = k ? BAND_WORD[k.verdict] ?? "Read in context" : "Not a key number of this view";
  const trend = !k?.trend ? "No trend: too few points in this range" : k.trend.dir === "flat" ? "Flat over the range" : `${k.trend.dir === "up" ? "Rising" : "Falling"} ${pctText(k.trend.pct)} over the range`;
  const sure = k?.value == null ? "No data yet in this range, so there is nothing to be sure of." : "Measured from this range's data. No interval is computed for this number; read it against its bands.";
  const better = def ? (def.direction === "neutral" ? "read in context" : `${def.direction} is better`) : "–";
  return `<section class="earth-panel earth-facts" aria-labelledby="earth-fh"><h2 id="earth-fh">${esc(def?.name ?? id)}</h2><dl class="earth-dl"><div><dt>Now</dt><dd><b class="earth-big">${esc(k?.display ?? "–")}</b> <span class="earth-verdict earth-v-${esc(k?.verdict ?? "unknown")}">${esc(verdict)}</span></dd></div><div><dt>Trend</dt><dd>${esc(trend)}</dd></div><div><dt>What it is</dt><dd>${esc(def?.definition ?? "Its definition is still loading.")}</dd></div><div><dt>Formula</dt><dd><code>${esc(def?.formula ?? "–")}</code></dd></div><div><dt>Bands</dt><dd>${esc(earthBands(def))} <span class="meta">(${esc(better)})</span></dd></div><div><dt>How sure</dt><dd>${esc(sure)}</dd></div></dl></section>`;
}

// ---------- level 4: the district ----------
/** District's picture: one block of buildings per detail section, streets between. */
export function earthDistrictMap(m) {
  const secs = m.details.sections;
  const w = 600 / secs.length;
  const blocks = secs.map((s, i) => {
    const x = 20 + i * w;
    const houses = Array.from({ length: 8 }, (_, j) => `<rect class="earth-house" x="${pathNum(x + 14 + (j % 4) * ((w - 40) / 4))}" y="${pathNum(70 + Math.floor(j / 4) * 70 + ((i + j) % 3) * 6)}" width="${pathNum((w - 52) / 4)}" height="${30 + ((i * 3 + j) % 4) * 8}" rx="3"/>`).join("");
    return `<g class="earth-lot"><rect class="earth-block" x="${pathNum(x + 6)}" y="40" width="${pathNum(w - 12)}" height="220" rx="10"/>${houses}<text class="earth-lot-l" x="${pathNum(x + w / 2)}" y="30">${esc(s.label)}</text></g>`;
  }).join("");
  return `<svg class="earth-district-map" viewBox="0 0 640 280" aria-hidden="true" focusable="false"><path class="earth-road earth-road-main" d="M0 270 H640"/>${blocks}</svg>`;
}
/** District's text: each section of the details, a button that takes you to it. */
export function earthDistrictPanel(view, m) {
  const items = m.details.sections.map((s, i) => `<li><button type="button" class="earth-go earth-lot-b" data-earth-jump="v-${esc(s.key)}"><span class="earth-go-n" aria-hidden="true">${i + 1}</span><span class="earth-go-t">${esc(s.label)}</span><span class="earth-go-s">Its charts and tables, below</span></button></li>`).join("");
  return `<section class="earth-panel" aria-labelledby="earth-dh-${esc(view)}"><h2 id="earth-dh-${esc(view)}">The district: ${esc(m.label)}'s series and tables</h2><ul class="earth-lots">${items}</ul></section>`;
}

// ---------- level 5: the street ----------
/**
 * A street's items: the cached entry for this view, metric and scope, or a new one that starts loading
 * through `load` (ctx.items). When it settles the page is drawn again (earthWorld.page.rerender). No
 * loader (not connected) is an error at once.
 */
export function earthStreetEntry(view, metric, load) {
  const key = `${earthScopeKey(earthState())}|${view}|${metric ?? ""}`;
  const have = earthWorld.street.get(key);
  if (have) return have;
  if (typeof load !== "function") {
    const e = { status: "error", error: "Wit isn't connected." };
    earthWorld.street.set(key, e);
    return e;
  }
  const entry = { status: "loading" };
  earthWorld.street.set(key, entry);
  const done = (patch) => { Object.assign(entry, patch); earthWorld.page?.rerender(); };
  Promise.resolve().then(() => load(view, metric)).then((list) => done({ status: "ok", list }), (err) => done({ status: "error", error: String(err?.message ?? err) }));
  return entry;
}
/** Forgets every street's items, so the next visit reads them afresh. */
export const earthStreetForget = () => earthWorld.street.clear();

/** Street's picture: a road running away to the horizon, one house per item along it. */
export function earthStreetMap(n) {
  const houses = Array.from({ length: Math.min(12, n) }, (_, i) => {
    const t = (i + 1) / 13;
    const side = i % 2 ? 1 : -1;
    const x = 320 + side * (60 + 260 * (1 - t));
    const s = 1 - t * 0.8;
    return `<rect class="earth-house" x="${pathNum(x - 18 * s)}" y="${pathNum(120 - 60 * s - 70 * t)}" width="${pathNum(36 * s)}" height="${pathNum(60 * s)}" rx="2"/>`;
  }).join("");
  return `<svg class="earth-street-map" viewBox="0 0 640 160" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false"><rect class="earth-sky" x="0" y="0" width="640" height="52"/><path class="earth-ground" d="M0 52 H640 V160 H0 Z"/><path class="earth-asphalt" d="M300 52 L340 52 L560 160 L80 160 Z"/><path class="earth-lane" d="M320 56 L320 160"/>${houses}</svg>`;
}

/** The selected row's card (i is a row of the list): each column's value, its reason and a link to open it, when it has them. */
function earthRowCard(list, i) {
  const row = list.rows[i];
  const cells = list.columns.map((c, j) => `<div><dt>${esc(c)}</dt><dd>${esc(row.cells[j] ?? "")}</dd></div>`).join("");
  return `<section class="earth-panel earth-row-card" aria-labelledby="earth-rh"><h3 id="earth-rh">Row ${i + 1} of ${list.rows.length}</h3><dl class="earth-dl">${cells}${row.why ? `<div><dt>Why it is here</dt><dd>${esc(row.why)}</dd></div>` : ""}</dl>${row.href ? `<a class="btn earth-open-row" href="${esc(row.href)}">Open it in its view</a>` : ""}</section>`;
}

/**
 * Street's table: the items' title and count, columns and rows (plain text from Wit, escaped here),
 * each row's first cell a button (one tab stop; arrows walk the rows), the selected row's card and
 * "more" when the list was cut. Loading, error (not connected, or an exported snapshot) and empty say so.
 * @param {string} view
 * @param {any} entry
 * @param {number | null} [sel]
 */
export function earthStreetTable(view, entry, sel = null) {
  if (entry.status === "loading") return `<section class="earth-panel earth-street" aria-busy="true" aria-labelledby="earth-sh"><h2 id="earth-sh">The street</h2><p class="earth-st-msg" role="status">Reading the items behind these numbers…</p><div class="earth-skel" aria-hidden="true"><span></span><span></span><span></span></div></section>`;
  if (entry.status === "error") return `<section class="earth-panel earth-street earth-st-err" aria-labelledby="earth-sh"><h2 id="earth-sh">The street</h2><p class="earth-st-msg" role="status">The items are read live from Wit on your machine, and this page can't reach it (an exported snapshot, or Wit isn't running), so there are none to show here.</p><p class="meta">${esc(entry.error)}</p><button type="button" class="btn" id="earth-retry" data-earth-retry="${esc(view)}">Try again</button></section>`;
  const list = entry.list;
  if (!list.rows.length) return `<section class="earth-panel earth-street" aria-labelledby="earth-sh"><h2 id="earth-sh">${esc(list.title || "The street")}</h2><p class="earth-st-msg" role="status">Nothing here in this range: no ${esc((list.title || "items").toLowerCase())} to list.</p></section>`;
  const on = sel != null && sel < list.rows.length ? sel : null;
  const tab = on ?? 0;
  const head = list.columns.map((c) => `<th scope="col">${esc(c)}</th>`).join("");
  const rows = list.rows.map((r, i) => `<tr class="earth-tr${i === on ? " earth-sel" : ""}"${i === on ? ' aria-selected="true"' : ""}><td><button type="button" class="earth-row" id="earth-row-${i}" data-earth-row="${i}" aria-pressed="${i === on}" tabindex="${i === tab ? 0 : -1}">${esc(r.cells[0] ?? "")}</button></td>${r.cells.slice(1).map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("");
  const more = list.more ? `<p class="meta earth-more">and ${list.more} more not listed here: the full list is in the view's details (one level up).</p>` : "";
  return `<section class="earth-panel earth-street" aria-labelledby="earth-sh"><h2 id="earth-sh">${esc(list.title)}</h2><p class="meta">${list.rows.length} ${list.rows.length === 1 ? "item" : "items"}${list.more ? `, ${list.more} more` : ""}. Use the arrow keys to walk the rows; Enter selects one.</p><div class="earth-items-wrap"><table class="earth-items"><caption class="sr">${esc(list.title)}</caption><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>${more}${on == null ? "" : earthRowCard(list, on)}</section>`;
}

// ---------- the chrome every level shares ----------
/** The path from the planet to here: each level above a button that flies back to it, this one marked. */
export function earthBreadcrumb(view, level, m, ctx) {
  const viewLabel = VIEWS.find((v) => v.key === view)?.label ?? view;
  const metric = m?.why?.metric ? m.keyNumbers.find((k) => k.id === m.why.metric)?.label ?? byId(ctx?.defs, m.why.metric)?.name ?? m.why.metric : null;
  const proj = earthPlaces().find((p) => p.current)?.name ?? "This project";
  const parts = [["Planet", 0], [proj, 1], [viewLabel, 2], [metric ?? "City", 3], ["District", 4], ["Street", 5]].slice(0, level + 1);
  const li = parts.map(([t, n]) => (n === level ? `<li><span aria-current="location">${esc(t)}</span></li>` : `<li><button type="button" class="earth-crumb" data-earth-to="${n}">${esc(t)}</button></li>`)).join("");
  return `<nav class="earth-crumbs" aria-label="Altitude path"><ol>${li}</ol></nav>`;
}

/** Where the ruler's marker sits: the level and the zoom within it, top (planet) to bottom (street), as a percentage. */
export const earthRulerAt = (level, f) => `${pathNum(((level + clamp(f, 0, 1)) / EARTH_LEVELS.length) * 100)}%`;

/** The altitude ruler: the six levels top to bottom, each a button that flies there, this one marked; the marker shows the zoom within it. */
export function earthRuler(view, level, f) {
  const r = earthRange(view);
  const marks = EARTH_LEVELS.map((l, n) => {
    const here = n === level;
    const off = n > r.max;
    return `<li class="earth-rung${here ? " earth-on" : ""}"><button type="button" class="earth-rung-b" data-earth-to="${n}"${here ? ' aria-current="step"' : ""}${off ? " disabled" : ""}><span class="earth-rung-l">${l.label}</span><span class="sr">: ${l.hint}${off ? " (not here)" : ""}</span><span class="earth-rung-e" aria-hidden="true">${l.eye}</span></button></li>`;
  }).join("");
  return `<div class="earth-ruler"><p class="earth-ruler-h" id="earth-ruler-h-${esc(view)}">Altitude</p><ol aria-labelledby="earth-ruler-h-${esc(view)}">${marks}</ol><span class="earth-ruler-at" aria-hidden="true" style="--earth-at:${earthRulerAt(level, f)}"></span></div>`;
}

/** The zoom buttons (+ flies in, − out, each saying where to) and the pan pad. A disabled end says why. */
export function earthZoomCtl(view, level) {
  const r = earthRange(view);
  const next = EARTH_LEVELS[level + 1];
  const prev = EARTH_LEVELS[level - 1];
  const zin = level < r.max ? `aria-label="Zoom in to ${next.label}: ${next.hint}" data-earth-to="${level + 1}"` : `disabled aria-label="${level === EARTH_LEVELS.length - 1 ? "Already at street level" : "The Glossary has no deeper level"}"`;
  const zout = level > r.min ? `aria-label="Zoom out to ${prev.label}: ${prev.hint}" data-earth-to="${level - 1}"` : 'disabled aria-label="Already at the planet"';
  const pan = [["u", "↑", "Pan north"], ["l", "←", "Pan west"], ["r", "→", "Pan east"], ["d", "↓", "Pan south"]].map(([d, g, t]) => `<button type="button" class="earth-pan earth-pan-${d}" id="earth-pan-${d}" data-earth-pan="${d}" aria-label="${t}"><span aria-hidden="true">${g}</span></button>`).join("");
  return `<div class="earth-zooms" role="group" aria-label="Zoom"><button type="button" class="earth-zoom earth-in" id="earth-zin" data-earth-step="1" ${zin}><span aria-hidden="true">+</span></button><button type="button" class="earth-zoom earth-out" id="earth-zout" data-earth-step="-1" ${zout}><span aria-hidden="true">−</span></button></div><div class="earth-pad" role="group" aria-label="Pan">${pan}</div>`;
}

/** The status line: where you are, in words (the scene's label). */
export const earthStatusText = (view, level, m) => `Altitude: ${EARTH_LEVELS[level].label}, ${level === 0 ? "every project" : level === 1 ? "this project" : VIEWS.find((v) => v.key === view)?.label ?? view}${level === 3 && m?.why?.metric ? `, ${m.keyNumbers.find((k) => k.id === m.why.metric)?.label ?? m.why.metric}` : ""}`;

const EARTH_HINT = "Scroll or pinch to zoom · drag to pan · double-click to fly in · Esc to fly out";

/** The map: the focusable stage (picture, camera), the location card over it, and the controls. */
function earthViewport(view, level, picture, loc, cam) {
  return `<div class="earth-viewport earth-vp-${EARTH_LEVELS[level].key}"><div class="earth-stage" id="earth-stage" tabindex="0" role="group" aria-roledescription="map" aria-label="${esc(`${EARTH_LEVELS[level].label} map. + and − zoom, arrows pan, Enter flies in, Escape flies out.`)}"><div class="earth-layer" style="transform:${earthTransform(cam)}">${picture}</div></div>${loc}<div class="earth-ctl">${earthZoomCtl(view, level)}${earthRuler(view, level, cam.f)}</div><p class="earth-hint" aria-hidden="true">${EARTH_HINT}</p></div>`;
}

// ---------- the view at its altitude ----------
const earthFirstMetric = (m) => [...m.keyNumbers].sort((a, b) => SEVERITY[b.verdict] - SEVERITY[a.verdict])[0]?.id ?? null;

/** Each level's map, location card and panels. */
function earthLevelBody(view, level, m, ctx) {
  const L = EARTH_LEVELS[level].label;
  if (level === 0) {
    const n = earthPlaces().length;
    return { picture: earthPlanetMap(), loc: `<div class="earth-loc"><p class="earth-eyebrow"><span class="earth-dot" aria-hidden="true"></span>Planet · every project</p><p class="earth-loc-t">${n} ${n === 1 ? "project" : "projects"} on this machine</p><p class="meta">Choose one to fly in to its views.</p></div>`, panels: earthPlanetPanel() };
  }
  if (level === 1) {
    const proj = earthPlaces().find((p) => p.current)?.name ?? "This project";
    return { picture: earthContinentMap(view, m), loc: `<div class="earth-loc"><p class="earth-eyebrow"><span class="earth-dot" aria-hidden="true"></span>Continent · ${esc(proj)}</p><p class="earth-loc-t">Ten views, as regions</p><p class="meta">The higher the ground, the more a view needs a look.</p></div>`, panels: earthContinentPanel(view, m) };
  }
  const label = `${L} · ${m.label}`;
  if (level === EARTH_DEFAULT) {
    return {
      picture: earthGlobe(view, m),
      loc: earthLoc(label, m, earthTally(m.keyNumbers)),
      panels: `${earthCards(m)}${earthProfile(view, m)}${earthTour(view, m)}${earthPlacemarks(view, m)}${earthNotes(m)}${earthDetailsBtn(view, m)}`,
    };
  }
  if (level === 3) {
    // An open Why? always has its definition (nav.js whyPanel draws none without one).
    const def = byId(ctx.defs, m.why.metric);
    return {
      picture: earthCityMap(m, m.why.metric),
      loc: earthLoc(`${label} · ${def.name}`, m),
      panels: `<div class="earth-city-grid">${earthCityFacts(m, def, m.why.metric)}<div class="earth-balloon">${m.why.html}</div></div>${earthCards(m, true)}${earthNotes(m)}<div class="earth-acts">${earthDetailsBtn(view, m)}</div>`,
    };
  }
  if (level === 4) {
    return {
      picture: earthDistrictMap(m),
      loc: earthLoc(label, m, `<p class="meta">${m.details.sections.map((s) => esc(s.label)).join(" · ")}</p>`),
      panels: `${earthDistrictPanel(view, m)}${earthCards(m, true)}${m.why.html ? `<div class="earth-balloon">${m.why.html}</div>` : ""}${earthNotes(m)}<div class="earth-acts">${earthDetailsBtn(view, m)}<button type="button" class="btn earth-descend earth-to-street" data-earth-to="5">Fly down to the street · the items</button></div>`,
    };
  }
  const entry = earthStreetEntry(view, ctx.metric ?? null, ctx.items);
  const sel = earthParseAlt(ctx.alt)?.focus ?? null;
  const n = entry.status === "ok" ? entry.list.rows.length : 0;
  return { picture: earthStreetMap(n), loc: earthLoc(label, m, `<p class="meta">${entry.status === "ok" ? `${esc(entry.list.title)}: ${n} ${n === 1 ? "item" : "items"}` : "The items behind the numbers"}</p>`), panels: earthStreetTable(view, entry, sel) };
}

/** A view at its altitude, or null (Classic's skeleton) while a numbers level is still loading. */
function earthPresent(view, m, ctx) {
  if (view === "glossary") return null;
  const level = earthLevelOf(view, ctx, m);
  if (m.loading && level >= EARTH_DEFAULT) return null;
  if (!m.loading) earthRemember(view, m);
  const was = earthWorld.lastLevel.get(view);
  earthWorld.lastLevel.set(view, level);
  if (level === 5 && was !== 5) earthStreetForget();
  const focus = level === 3 ? m.why.metric : level === 5 ? earthParseAlt(ctx.alt)?.focus ?? null : null;
  const cam = earthCamOf(earthCamKey(view, level, focus));
  const b = earthLevelBody(view, level, m, ctx);
  return `${earthViewport(view, level, b.picture, b.loc, cam)}<div class="earth-panels">${b.panels}</div>`;
}

const earthAcquire = `<div class="earth-acquire" aria-hidden="true"><svg viewBox="0 0 48 48" focusable="false"><circle cx="24" cy="24" r="20"/><path d="M4 24h40M24 4c7 6 7 34 0 40M24 4c-7 6-7 34 0 40"/></svg><span>Acquiring imagery…</span></div>`;
/**
 * The scene: a labelled region at its altitude (the breadcrumb and the status line above the map),
 * marked with what the wiring needs (view, level, the camera's key, the key number City opens first).
 * While a numbers level loads, the "acquiring imagery" overlay over Classic's skeleton.
 */
function earthFrame(view, html, ctx, model) {
  const level = earthLevelOf(view, ctx, model);
  const body = model.loading && level >= EARTH_DEFAULT ? `${earthAcquire}${html}` : html;
  const focus = level === 3 ? model.why.metric : level === 5 ? earthParseAlt(ctx.alt)?.focus ?? null : null;
  const first = model.loading ? null : earthFirstMetric(model);
  const status = earthStatusText(view, level, model);
  return `<section class="earth-scene earth-l${level}" data-earth-view="${esc(view)}" data-earth-level="${level}" data-earth-cam="${esc(earthCamKey(view, level, focus))}"${first ? ` data-earth-first="${esc(first)}"` : ""} aria-labelledby="earth-status-${esc(view)}"><div class="earth-top">${earthBreadcrumb(view, level, model, ctx)}<p class="earth-status" id="earth-status-${esc(view)}">${esc(status)}<span class="earth-eye" aria-hidden="true"> · eye ${EARTH_LEVELS[level].eye}</span></p></div>${body}</section>`;
}

// ---------- the wiring (mount) ----------
const EARTH_PAN_STEP = 48;
const EARTH_PAN_DIR = { u: [0, 1], d: [0, -1], l: [1, 0], r: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [1, 0], ArrowRight: [-1, 0] };
const EARTH_FLY = { duration: 650, easing: "cubic-bezier(.45,.05,.15,1)" };

/**
 * The page's wiring while Earth is the design: wheel and pinch zoom the map (crossing a level flies),
 * dragging pans it, a double-click (or a click on a place) flies in there, + − and the arrows work on
 * the focused map, Esc and Backspace fly out a level, and the street's rows walk by arrow keys. After
 * each draw it compares the level with the last: a change flies (a Web Animation from the point you
 * chose; none under reduced motion) and is announced; a live re-render at the same level does nothing.
 * Returns the dispose that removes every listener, observer and the announcer.
 */
export function earthMount(doc, win, page) {
  earthWorld.page = page;
  const say = doc.createElement("p");
  say.id = "earth-announce";
  say.className = "sr";
  say.setAttribute("role", "status");
  doc.body.appendChild(say);
  let last = null;
  let pending = null;
  let drag = null;
  let swallow = false;
  const motion = () => !win.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const sceneOf = (el) => el?.closest?.(".earth-scene");
  const infoOf = (sc) => ({ sc, view: sc.dataset.earthView, level: Number(sc.dataset.earthLevel), first: sc.dataset.earthFirst ?? null, cam: sc.dataset.earthCam });
  const stageBox = (sc) => sc.querySelector(".earth-stage").getBoundingClientRect();
  const anchorOf = (sc, e) => {
    const r = stageBox(sc);
    return { x: e.clientX - (r.left + r.width / 2), y: e.clientY - (r.top + r.height / 2), w: r.width, h: r.height };
  };
  const apply = (i, cam) => {
    earthWorld.cams.set(i.cam, cam);
    const layer = i.sc.querySelector(".earth-layer");
    layer.style.transform = earthTransform(cam);
    i.sc.querySelector(".earth-ruler-at")?.style.setProperty("--earth-at", earthRulerAt(i.level, cam.f));
  };
  /** Flies to `to` (a level) or one step (dir) towards `focus`, from `anchor`; a project switches first. */
  const fly = (i, { to = null, dir = 0, focus = null, row = null, anchor = null, keyboard = false, project = null }) => {
    const s = { view: i.view, level: i.level, metric: page.state().metric ?? null, first: i.first, focus, row };
    const patch = to == null ? earthStepPatch(dir, s) : earthPatchTo(to, to === 2 && focus ? { ...s, view: focus } : to === 3 && focus ? { ...s, metric: focus } : s);
    if (!patch) return false;
    pending = { anchor, dir: to == null ? dir : Math.sign(to - i.level), keyboard };
    const sel = project ? doc.getElementById("project") : null;
    if (sel && sel.value !== project) {
      sel.value = project;
      sel.dispatchEvent(new win.Event("change", { bubbles: true }));
    }
    page.go(patch);
    return true;
  };
  const panBy = (i, dx, dy) => {
    const r = stageBox(i.sc);
    apply(i, earthPan(earthCamOf(i.cam), dx, dy, r.width, r.height));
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
    const t = e.target.closest("[data-earth-to],[data-earth-step],[data-earth-row],[data-earth-retry],[data-earth-jump],[data-earth-pan],[data-earth-focus],[data-earth-project]");
    if (!t) return;
    const d = t.dataset;
    if (d.earthPan) return panBy(i, ...EARTH_PAN_DIR[d.earthPan].map((v) => v * EARTH_PAN_STEP));
    if (d.earthJump) return doc.getElementById(d.earthJump)?.scrollIntoView({ block: "start", behavior: motion() ? "smooth" : "auto" });
    if (d.earthRetry) { earthStreetForget(); return page.rerender(); }
    if (d.earthRow) return page.go({ alt: earthAltFor(5, Number(d.earthRow) === earthParseAlt(page.state().alt)?.focus ? null : Number(d.earthRow)) });
    const anchor = t.closest(".earth-stage") ? anchorOf(sc, e) : null;
    if (d.earthStep) return fly(i, { dir: Number(d.earthStep), keyboard: e.detail === 0 });
    if (d.earthTo) return fly(i, { to: Number(d.earthTo), focus: d.earthFocus ?? null, project: d.earthProject ?? null, anchor, keyboard: e.detail === 0 });
    // A place on the picture (an SVG mark): fly in there; in the city, a neighbouring square opens that metric instead.
    const hot = { focus: d.earthFocus ?? null, project: d.earthProject ?? null, anchor };
    if (i.level === 3 && hot.focus) return fly(i, { to: 3, ...hot });
    fly(i, { dir: 1, ...hot });
  };
  const onDbl = (e) => {
    const sc = sceneOf(e.target);
    if (!sc || !e.target.closest(".earth-stage")) return;
    const i = infoOf(sc);
    if (Date.now() < earthCamOf(i.cam).lock) return;
    const hot = e.target.closest("[data-earth-focus],[data-earth-project]");
    fly(i, { dir: 1, focus: hot?.dataset.earthFocus ?? null, project: hot?.dataset.earthProject ?? null, anchor: anchorOf(sc, e) });
  };
  const onWheel = (e) => {
    const sc = sceneOf(e.target);
    if (!sc || !e.target.closest(".earth-viewport")) return;
    e.preventDefault();
    const i = infoOf(sc);
    const a = anchorOf(sc, e);
    const r = earthRange(i.view);
    const res = earthWheel(earthCamOf(i.cam), { dy: e.deltaY, pinch: e.ctrlKey, lines: e.deltaMode === 1 }, Date.now(), { level: i.level, min: r.min, max: r.max, w: a.w, h: a.h, anchor: a });
    if (!res.fly) return apply(i, res.cam);
    const hot = e.target.closest("[data-earth-focus],[data-earth-project]");
    if (fly(i, { dir: res.fly, focus: res.fly > 0 ? hot?.dataset.earthFocus ?? null : null, project: res.fly > 0 ? hot?.dataset.earthProject ?? null : null, anchor: a })) earthWorld.cams.set(i.cam, { ...earthCamRest(), lock: res.cam.lock });
  };
  const onDown = (e) => {
    const sc = sceneOf(e.target);
    if (!sc || e.button !== 0 || !e.target.closest(".earth-stage")) return;
    drag = { i: infoOf(sc), x: e.clientX, y: e.clientY, cam: earthCamOf(infoOf(sc).cam), moved: false };
  };
  const onMove = (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.moved ||= Math.hypot(dx, dy) >= 5;
    if (!drag.moved) return;
    const r = stageBox(drag.i.sc);
    apply(drag.i, earthPan(drag.cam, dx, dy, r.width, r.height));
    drag.i.sc.classList.add("earth-dragging");
  };
  const onUp = () => {
    if (!drag) return;
    const d = drag;
    drag = null;
    d.i.sc.classList.remove("earth-dragging");
    if (!d.moved) return;
    swallow = true;
    win.setTimeout(() => { swallow = false; }, 0);
  };
  const onKey = (e) => {
    const row = e.target.closest?.("[data-earth-row]");
    if (row && ["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) {
      const rows = [...doc.querySelectorAll("[data-earth-row]")];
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
    if (!e.target.closest(".earth-stage")) return;
    const pan = EARTH_PAN_DIR[e.key];
    if (pan) {
      e.preventDefault();
      return panBy(i, pan[0] * EARTH_PAN_STEP, pan[1] * EARTH_PAN_STEP);
    }
    const dir = e.key === "Enter" || e.key === "+" || e.key === "=" ? 1 : e.key === "-" || e.key === "_" ? -1 : 0;
    if (dir && fly(i, { dir, keyboard: true })) e.preventDefault();
  };

  /** After each draw: a new level flies in from the last (unless reduced motion) and is announced; the same level is left alone. */
  const sync = () => {
    const sc = doc.querySelector(".earth-scene[data-earth-level]");
    if (!sc) return;
    const i = infoOf(sc);
    const key = `${i.view}|${i.level}`;
    const layer = sc.querySelector(".earth-layer");
    const moved = last && last.key !== key;
    if (moved) {
      say.textContent = sc.querySelector(".earth-status").firstChild.textContent;
      const p = pending ?? { anchor: null, dir: i.level > last.level ? 1 : -1, keyboard: false };
      if (motion() && layer && last.layer) earthFlyAnim(sc, layer, last.layer, p);
      if (p.keyboard && (doc.activeElement === doc.body || !doc.activeElement)) sc.querySelector(".earth-stage").focus({ preventScroll: true });
    }
    pending = null;
    last = { key, level: i.level, layer };
  };
  const readProjects = () => {
    // The planet's places and every breadcrumb name the projects: draw again only when the list changed.
    const before = JSON.stringify(earthWorld.projects);
    earthWorld.projects = earthProjectsFrom(doc.getElementById("project")?.options);
    if (JSON.stringify(earthWorld.projects) !== before && doc.querySelector(".earth-scene")) page.rerender();
  };
  const main = doc.getElementById("main") ?? doc.body;
  const obs = new win.MutationObserver(sync);
  obs.observe(main, { childList: true, subtree: true });
  const projSel = doc.getElementById("project");
  const projObs = new win.MutationObserver(readProjects);
  if (projSel) projObs.observe(projSel, { childList: true, subtree: true, attributes: true });
  readProjects();
  sync();
  const listeners = [["click", onClick, true], ["dblclick", onDbl, false], ["wheel", onWheel, { passive: false }], ["pointerdown", onDown, false], ["pointermove", onMove, false], ["pointerup", onUp, false], ["pointercancel", onUp, false], ["keydown", onKey, false]];
  for (const [k, f, o] of listeners) doc.addEventListener(k, f, o);
  return () => {
    for (const [k, f, o] of listeners) doc.removeEventListener(k, f, o);
    obs.disconnect();
    projObs.disconnect();
    say.remove();
    earthWorld.page = null;
    drag = null;
  };
}

/**
 * The fly between levels: the old map grows and fades (going in) or shrinks away (going out) about
 * the point you chose, while the new one comes up from the other size, and the panels rise in.
 */
export function earthFlyAnim(sc, layer, old, p) {
  const stage = sc.querySelector(".earth-stage");
  const r = stage.getBoundingClientRect();
  const origin = p.anchor ? `${pathNum(50 + (p.anchor.x / Math.max(1, r.width)) * 100)}% ${pathNum(50 + (p.anchor.y / Math.max(1, r.height)) * 100)}%` : "50% 50%";
  const ghost = old;
  ghost.classList.add("earth-ghost");
  ghost.setAttribute("aria-hidden", "true");
  stage.appendChild(ghost);
  const base = ghost.style.transform || "none";
  ghost.style.transformOrigin = origin;
  layer.style.transformOrigin = origin;
  const out = p.dir > 0 ? 2.8 : 0.4;
  const inn = p.dir > 0 ? 0.42 : 2.4;
  ghost.animate([{ transform: base, opacity: 1 }, { transform: `${base} scale(${out})`, opacity: 0 }], { ...EARTH_FLY, fill: "forwards" }).onfinish = () => ghost.remove();
  layer.animate([{ transform: `${layer.style.transform} scale(${inn})`, opacity: 0 }, { transform: layer.style.transform, opacity: 1 }], EARTH_FLY);
  sc.querySelector(".earth-panels")?.animate([{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }], { ...EARTH_FLY, duration: 420, delay: 180, fill: "backwards" });
}

// ---------- the rail of places ----------
const earthIcons = {
  overview: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3.2 3.2 3.2 14.8 0 18M12 3c-3.2 3.2-3.2 14.8 0 18"/>',
  flow: '<path d="M3 7c3-2 5 2 8 0s5-2 8 0M3 12c3-2 5 2 8 0s5-2 8 0M3 17c3-2 5 2 8 0s5-2 8 0"/>',
  quality: '<path d="M2 19l7-11 4 6 3-4 6 9z"/>',
  cost: '<path d="M4 20v-7M9 20V7M14 20v-9M19 20V4"/>',
  practices: '<path d="M3 5h18v14H3zM3 12h18M10 5v14"/>',
  setup: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  coach: '<path d="M5 21V4h11l-2 4 2 4H5"/>',
  discover: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  improvements: '<path d="M6 19c0-4 12-3 12-8"/><circle cx="6" cy="19" r="2"/><path d="M18 3a3 3 0 0 0-3 3c0 2.2 3 5 3 5s3-2.8 3-5a3 3 0 0 0-3-3z"/>',
  glossary: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 5v16M8 7h7"/>',
};
/** A view's icon on the rail (an unknown view gets the globe). */
export const earthNavIcon = (key) => `<svg class="earth-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${earthIcons[key] ?? earthIcons.overview}</svg>`;
const earthNav = (views) => views.map((v) => `<a href="#${v.key}" role="tab" id="tab-${v.key}" data-view="${v.key}" aria-controls="panel-${v.key}" class="earth-tab"><span class="earth-tab-i">${earthNavIcon(v.key)}</span><span class="earth-tab-l">${esc(v.label)}</span></a>`).join("");

// ---------- tokens and CSS ----------
const earthTokens = {
  light: {
    "--bg": "#eef3f7", "--surface": "#ffffff", "--ink": "#0e1a27", "--ink-2": "#233548", "--muted": "#4b5c6e", "--line": "#cdd8e3",
    "--new": "#1558c0", "--new-bg": "#e3edfc", "--ok": "#1b6e35", "--ok-bg": "#e3f2e7", "--part": "#7f4d00", "--part-bg": "#fdf0d5",
    "--miss": "#b3261e", "--miss-bg": "#fce8e6", "--run": "#1558c0", "--run-bg": "#e3edfc", "--code-bg": "#e6edf4",
    "--shadow": "0 14px 34px rgba(14,26,39,.16)",
    "--earth-card": "#ffffff", "--earth-space": "#071425", "--earth-space2": "#17406b",
    "--earth-sea": "#5aa0dc", "--earth-sea2": "#1b4c88", "--earth-land": "#86b46e", "--earth-land2": "#d2bb86",
    "--earth-grid": "rgba(255,255,255,.3)", "--earth-contour": "rgba(255,255,255,.62)", "--earth-atmo": "#8cc4ff",
    "--earth-lights": "rgba(255,214,140,0)", "--earth-shade": "rgba(4,14,30,.42)", "--earth-star": "rgba(255,255,255,.75)",
    "--earth-hud": "#0b1726", "--earth-hud-ink": "#e6eef7",
    "--earth-rail": "#ffffff", "--earth-rail-ink": "#4b5c6e", "--earth-rail-on": "#0e1a27", "--earth-rail-on-bg": "#d6e4fb",
    "--earth-pin-good": "#188038", "--earth-pin-warn": "#f9ab00", "--earth-pin-bad": "#c5221f", "--earth-pin-unknown": "#5f6368",
    "--earth-pin-ink": "#ffffff", "--earth-pin-ink-warn": "#202124",
    "--earth-map": "#e8eee2", "--earth-map2": "#d9e3cf", "--earth-block": "#cbd7c0", "--earth-house": "#b8c7ab", "--earth-road": "#ffffff",
    "--earth-water": "#a7cbee", "--earth-sky": "#cfe3f7", "--earth-ground": "#8e9a86", "--earth-asphalt": "#4a525c", "--earth-lane": "#f4d35e",
    "--earth-map-ink": "#1f2d22",
  },
  dark: {
    "--bg": "#0d1620", "--surface": "#142130", "--ink": "#e8f0f8", "--ink-2": "#c5d4e3", "--muted": "#9db0c3", "--line": "#263a4f",
    "--new": "#8ab4f8", "--new-bg": "#1a2c47", "--ok": "#81c995", "--ok-bg": "#16301f", "--part": "#fdd663", "--part-bg": "#3a3012",
    "--miss": "#f6aea9", "--miss-bg": "#3e1d1b", "--run": "#8ab4f8", "--run-bg": "#1a2c47", "--code-bg": "#1b2b3c",
    "--shadow": "0 16px 40px rgba(0,0,0,.55)",
    "--earth-card": "#101c29", "--earth-space": "#010409", "--earth-space2": "#0a1a2e",
    "--earth-sea": "#123152", "--earth-sea2": "#040c18", "--earth-land": "#1c3149", "--earth-land2": "#263a50",
    "--earth-grid": "rgba(138,180,248,.16)", "--earth-contour": "rgba(253,214,99,.5)", "--earth-atmo": "#3f7fe0",
    "--earth-lights": "rgba(255,206,122,.95)", "--earth-shade": "rgba(0,0,0,.55)", "--earth-star": "rgba(255,255,255,.85)",
    "--earth-hud": "#050b13", "--earth-hud-ink": "#dce7f3",
    "--earth-rail": "#0a131d", "--earth-rail-ink": "#a9bbcd", "--earth-rail-on": "#e8f0f8", "--earth-rail-on-bg": "#1d3352",
    "--earth-pin-good": "#188038", "--earth-pin-warn": "#f9ab00", "--earth-pin-bad": "#c5221f", "--earth-pin-unknown": "#5f6368",
    "--earth-pin-ink": "#ffffff", "--earth-pin-ink-warn": "#202124",
    "--earth-map": "#131d28", "--earth-map2": "#182533", "--earth-block": "#1f2e3e", "--earth-house": "#2a3d52", "--earth-road": "#33475d",
    "--earth-water": "#0f2a45", "--earth-sky": "#0b1626", "--earth-ground": "#1a2430", "--earth-asphalt": "#0b1016", "--earth-lane": "#c9a227",
    "--earth-map-ink": "#dfe9f3",
  },
};

const EARTH_S = ':root[data-paradigm="earth"]';
/** One rule with every selector in the list scoped to the earth paradigm. */
const earthRule = (sels, body) => `${sels.split(",").map((s) => `${EARTH_S} ${s.trim()}`).join(",")}{${body}}`;
const earthMedia = (q, rules) => `@media ${q}{${rules.join("")}}`;
const earthStars = [[8, 18], [16, 72], [27, 34], [36, 88], [44, 12], [52, 60], [61, 26], [70, 82], [78, 44], [88, 14], [93, 66], [22, 52], [4, 90], [57, 92]]
  .map(([x, y], i) => `radial-gradient(${i % 3 ? 1 : 1.6}px ${i % 3 ? 1 : 1.6}px at ${x}% ${y}%,var(--earth-star),transparent)`)
  .join(",");
const EARTH_SPACE = `${earthStars},radial-gradient(ellipse 70% 90% at 72% 50%,var(--earth-space2),var(--earth-space) 72%)`;

const earthCss = [
  // Page and header.
  earthRule("body", `background:radial-gradient(900px 420px at 85% -120px,var(--new-bg),transparent 70%),var(--bg)`),
  earthRule(".top", "background:var(--earth-rail);border-bottom:1px solid var(--line)"),
  earthRule(".top-in", "max-width:none;min-height:60px;gap:14px"),
  earthRule(".brand", "order:0;font:700 18px var(--display);letter-spacing:-.01em"),
  earthRule(".cmdk", "order:1;position:relative;flex:0 1 420px;margin-right:auto;justify-content:space-between;border-radius:999px;padding:9px 14px 9px 40px;background:var(--bg);border-color:var(--line);color:var(--muted)"),
  earthRule(".cmdk::before", 'content:"";position:absolute;left:15px;top:50%;width:11px;height:11px;margin-top:-8px;border:2px solid currentColor;border-radius:50%'),
  earthRule(".cmdk::after", 'content:"";position:absolute;left:27px;top:50%;width:2px;height:7px;margin-top:2px;background:currentColor;border-radius:2px;transform:rotate(-45deg)'),
  earthRule(".cmdk kbd", "font:600 11px var(--mono);border:1px solid var(--line);border-radius:6px;padding:2px 6px;background:var(--surface)"),
  earthRule(".theme", "order:2;border-radius:999px"),
  earthRule(".top nav", "order:3"),
  // The rail of places (the view tabs).
  earthRule(".earth-tab", "display:flex;flex-direction:row;align-items:center;gap:8px;padding:8px 12px 8px 8px;border:0;border-radius:999px;color:var(--earth-rail-ink);font:600 13.5px var(--body);text-decoration:none;white-space:nowrap"),
  earthRule(".earth-tab-i", "display:grid;place-items:center;width:34px;height:26px;border-radius:999px;transition:background-color .2s"),
  earthRule(".earth-ico", "width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round"),
  earthRule(".earth-tab:hover", "color:var(--ink)"),
  earthRule('.earth-tab[aria-selected="true"]', "color:var(--earth-rail-on);font-weight:700;border-bottom-color:transparent"),
  earthRule('.earth-tab[aria-selected="true"] .earth-tab-i', "background:var(--earth-rail-on-bg)"),
  earthRule(".earth-tab:focus-visible", "outline:2px solid var(--new);outline-offset:1px"),
  earthMedia("(min-width:960px)", [
    earthRule("body", "padding-left:96px"),
    earthRule(".top nav", "position:fixed;left:0;top:0;bottom:0;width:96px;z-index:25;background:var(--earth-rail);border-right:1px solid var(--line);overflow-y:auto;padding:76px 0 16px;scrollbar-width:thin"),
    earthRule(".top nav::before", `content:"";position:absolute;left:30px;top:14px;width:36px;height:36px;border-radius:50%;background:radial-gradient(circle at 35% 30%,var(--earth-sea),var(--earth-sea2) 70%);box-shadow:0 0 0 3px var(--earth-rail),0 0 0 4px var(--line),0 0 14px var(--earth-atmo)`),
    earthRule("#tabbar", "flex-direction:column;align-items:stretch;gap:4px;overflow:visible;padding:0 6px"),
    earthRule(".earth-tab", "flex-direction:column;gap:4px;padding:6px 2px 8px;border-radius:14px;font-size:11.5px;white-space:normal;text-align:center;line-height:1.2"),
    earthRule(".earth-tab-i", "width:52px;height:30px"),
  ]),
  // The view heading and the scope bar ("layers and time").
  earthRule(".vhead", "gap:12px"),
  earthRule("#tab-title", "font:750 clamp(28px,3.6vw,40px)/1.1 var(--display);letter-spacing:-.025em"),
  earthRule(".crumbs", "display:none"),
  earthRule(".scopebar", "background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:12px 16px;box-shadow:0 1px 2px rgba(0,0,0,.04)"),
  earthRule(".scopebar select", "border-radius:999px;padding:6px 12px"),
  earthRule(".scopebar .btn,.scopebar .seg", "border-radius:999px"),
  earthRule("#lens .chip", "border-radius:8px;gap:8px;background:var(--surface)"),
  earthRule("#lens .chip::before", 'content:"";width:12px;height:12px;flex:none;border-radius:3px;border:2px solid currentColor;box-sizing:border-box'),
  earthRule('#lens .chip[aria-pressed="true"]', "background:var(--new-bg);color:var(--ink);border-color:var(--new)"),
  earthRule('#lens .chip[aria-pressed="true"]::before', "background:var(--new);border-color:var(--new);box-shadow:inset 0 0 0 2px var(--surface)"),
  // The range: a time slider with a stop per range; the chosen stop is the thumb.
  earthRule("#ranges", "position:relative;border:0;border-radius:0;background:transparent;overflow:visible;padding:16px 2px 0;gap:0"),
  earthRule("#ranges::before", 'content:"";position:absolute;left:22px;right:22px;top:9px;height:4px;border-radius:2px;background:linear-gradient(90deg,var(--line),var(--new))'),
  earthRule("#ranges button", "position:relative;background:transparent;color:var(--muted);padding:5px 9px;font:600 12.5px var(--body);border-radius:8px"),
  earthRule("#ranges button::before", 'content:"";position:absolute;left:50%;top:-11px;width:10px;height:10px;margin-left:-5px;border-radius:50%;background:var(--surface);border:2px solid var(--muted);box-sizing:border-box'),
  earthRule('#ranges button[aria-pressed="true"]', "background:transparent;color:var(--ink)"),
  earthRule('#ranges button[aria-pressed="true"]::before', "width:18px;height:18px;margin-left:-9px;top:-15px;background:var(--new);border:3px solid var(--surface);box-shadow:0 0 0 1px var(--new),0 2px 6px rgba(0,0,0,.25)"),
  earthRule("#ranges button:focus-visible", "outline:2px solid var(--new);outline-offset:1px"),
  // The scene: breadcrumb and status, the map (stage, location card, controls), then the level's panels.
  earthRule(".summary", "gap:22px"),
  earthRule(".earth-scene", "display:flex;flex-direction:column;gap:18px;min-width:0"),
  earthRule(".earth-top", "display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 18px"),
  earthRule(".earth-crumbs ol", "list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;align-items:center;gap:2px;font:600 12.5px var(--mono);letter-spacing:.04em;text-transform:uppercase"),
  earthRule(".earth-crumbs li", "display:flex;align-items:center"),
  earthRule(".earth-crumbs li + li::before", 'content:"›";margin:0 6px;color:var(--muted)'),
  earthRule(".earth-crumb", "border:0;background:transparent;color:var(--new);font:inherit;letter-spacing:inherit;text-transform:inherit;padding:4px 6px;border-radius:8px;cursor:pointer;text-decoration:underline;text-underline-offset:3px"),
  earthRule(".earth-crumb:hover", "background:var(--new-bg)"),
  earthRule('.earth-crumbs [aria-current="location"]', "padding:4px 10px;border-radius:999px;background:var(--earth-hud);color:var(--earth-hud-ink)"),
  earthRule(".earth-status", "margin:0;font:600 12px var(--mono);letter-spacing:.06em;text-transform:uppercase;color:var(--muted)"),
  earthRule(".earth-viewport", `position:relative;isolation:isolate;overflow:hidden;min-height:470px;border-radius:26px;display:flex;align-items:flex-start;padding:24px;background:${EARTH_SPACE};box-shadow:var(--shadow);touch-action:none`),
  earthRule(".earth-vp-city,.earth-vp-district", "background:linear-gradient(180deg,var(--earth-map),var(--earth-map2))"),
  earthRule(".earth-vp-street", "background:linear-gradient(180deg,var(--earth-sky),var(--earth-map2))"),
  earthRule(".earth-stage", "position:absolute;inset:0;z-index:0;cursor:grab;outline:none"),
  earthRule(".earth-dragging .earth-stage", "cursor:grabbing"),
  earthRule(".earth-stage:focus-visible", "box-shadow:inset 0 0 0 3px var(--new),inset 0 0 0 5px var(--earth-card);border-radius:26px"),
  earthRule(".earth-layer", "position:absolute;inset:0;display:grid;place-items:center;transform-origin:50% 50%;will-change:transform"),
  earthRule(".earth-ghost", "pointer-events:none;z-index:1"),
  earthRule(".earth-layer > svg", "display:block;max-width:100%;max-height:100%"),
  earthRule(".earth-globe,.earth-planet", "width:min(62%,470px);height:auto;aspect-ratio:1;overflow:visible;margin-left:34%"),
  earthRule(".earth-planet", "margin-left:30%;width:min(56%,430px)"),
  earthRule(".earth-vp-continent", "min-height:680px"),
  earthRule(".earth-continent", "width:min(calc(100% - 330px),820px);height:auto;margin:120px 200px 0 0"),
  earthRule(".earth-city-map,.earth-district-map", "width:100%;height:100%;object-fit:cover"),
  earthRule(".earth-street-map", "position:absolute;left:0;right:0;bottom:0;width:100%;height:62%"),
  // Globe paint (planet and region).
  earthRule(".earth-sea", "stroke:none"),
  earthRule(".earth-land", "fill:var(--earth-land);stroke:rgba(0,0,0,.12);stroke-width:.6;vector-effect:non-scaling-stroke"),
  earthRule(".earth-land.earth-dry", "fill:var(--earth-land2)"),
  earthRule(".earth-grid", "fill:none;stroke:var(--earth-grid);stroke-width:.7;vector-effect:non-scaling-stroke"),
  earthRule(".earth-contour", "fill:none;stroke:var(--earth-contour);stroke-width:1;stroke-dasharray:3 3;vector-effect:non-scaling-stroke"),
  earthRule(".earth-light", "fill:var(--earth-lights)"),
  earthRule(".earth-city", "fill:var(--earth-hud-ink);stroke:var(--earth-hud);stroke-width:1.2;vector-effect:non-scaling-stroke;opacity:.85"),
  earthRule(".earth-city.earth-here", "fill:var(--earth-pin-bad);stroke:#fff;stroke-width:2"),
  earthRule(".earth-shadow", "fill:rgba(0,0,0,.35)"),
  earthRule(".earth-stem", "stroke:#fff;stroke-width:2;stroke-linecap:round"),
  earthRule(".earth-head", "stroke:#fff;stroke-width:2.5"),
  earthRule(".earth-pin text", "font:700 13px var(--body);text-anchor:middle;fill:var(--earth-pin-ink)"),
  earthRule(".earth-p-good .earth-head,.earth-p-good circle", "fill:var(--earth-pin-good)"),
  earthRule(".earth-p-warn .earth-head,.earth-p-warn circle", "fill:var(--earth-pin-warn)"),
  earthRule(".earth-p-bad .earth-head,.earth-p-bad circle", "fill:var(--earth-pin-bad)"),
  earthRule(".earth-p-unknown .earth-head,.earth-p-unknown circle", "fill:var(--earth-pin-unknown)"),
  earthRule(".earth-pin .earth-shadow", "fill:rgba(0,0,0,.35)"),
  earthRule(".earth-p-warn text", "fill:var(--earth-pin-ink-warn)"),
  earthRule(".earth-halo", "fill:none!important;stroke:#fff;stroke-width:2;transform-box:fill-box;transform-origin:center;animation:earth-pulse 2.4s ease-out infinite"),
  earthRule(".earth-pin,.earth-place,.earth-region,.earth-square", "cursor:pointer"),
  // Planet: places and their health rings.
  earthRule(".earth-ring-bg", "fill:rgba(4,14,30,.55);stroke:rgba(255,255,255,.35);stroke-width:5"),
  earthRule(".earth-ring", "fill:none;stroke:var(--earth-pin-good);stroke-width:5;stroke-linecap:round"),
  earthRule(".earth-ring-none", "fill:none;stroke:rgba(255,255,255,.75);stroke-width:2;stroke-dasharray:3 4"),
  earthRule(".earth-place-dot", "fill:#fff;stroke:var(--earth-hud);stroke-width:2"),
  earthRule(".earth-place.earth-here .earth-place-dot", "fill:var(--earth-pin-bad);stroke:#fff"),
  earthRule(".earth-place-l", "font:700 12px var(--body);text-anchor:middle;fill:#fff;paint-order:stroke;stroke:rgba(4,14,30,.85);stroke-width:3.5px;stroke-linejoin:round"),
  // Continent: terrain regions tinted by verdict, contoured by how much they need a look.
  earthRule(".earth-coast", "fill:none;stroke:var(--earth-atmo);stroke-width:14;stroke-opacity:.25;stroke-linejoin:round"),
  earthRule(".earth-terrain", "fill:var(--earth-land);stroke:var(--earth-space);stroke-width:2.5;stroke-linejoin:round;transition:filter .2s"),
  earthRule(".earth-t-good .earth-terrain", "fill:color-mix(in srgb,var(--earth-pin-good) 50%,var(--earth-land))"),
  earthRule(".earth-t-warn .earth-terrain", "fill:color-mix(in srgb,var(--earth-pin-warn) 55%,var(--earth-land2))"),
  earthRule(".earth-t-bad .earth-terrain", "fill:color-mix(in srgb,var(--earth-pin-bad) 55%,var(--earth-land2))"),
  earthRule(".earth-unread .earth-terrain", "fill:color-mix(in srgb,var(--earth-land) 55%,var(--earth-sea2))"),
  earthRule(".earth-region.earth-here .earth-terrain", "stroke:#fff;stroke-width:4"),
  earthRule(".earth-region:hover .earth-terrain", "filter:brightness(1.12)"),
  earthRule(".earth-iso", "fill:none;stroke:rgba(255,255,255,.45);stroke-width:1.2;stroke-dasharray:4 3"),
  earthRule(".earth-region-l", "font:700 15px var(--body);text-anchor:middle;fill:#fff;paint-order:stroke;stroke:rgba(4,14,30,.8);stroke-width:4px;stroke-linejoin:round"),
  // City and district: a map.
  earthRule(".earth-block", "fill:var(--earth-block)"),
  earthRule(".earth-house", "fill:var(--earth-house)"),
  earthRule(".earth-road", "fill:none;stroke:var(--earth-road);stroke-width:9;stroke-linecap:round"),
  earthRule(".earth-road-main", "stroke-width:16"),
  earthRule(".earth-river", "fill:none;stroke:var(--earth-water);stroke-width:22;stroke-linecap:round"),
  earthRule(".earth-plaza-ring", "fill:var(--earth-map)!important;stroke:var(--earth-road);stroke-width:8"),
  earthRule(".earth-plaza .earth-head", "stroke-width:4"),
  earthRule(".earth-square circle", "stroke:#fff;stroke-width:2.5"),
  earthRule(".earth-lot-l", "font:700 13px var(--body);text-anchor:middle;fill:var(--earth-map-ink)"),
  // Street: the ground.
  earthRule(".earth-sky", "fill:transparent"),
  earthRule(".earth-ground", "fill:var(--earth-ground)"),
  earthRule(".earth-asphalt", "fill:var(--earth-asphalt)"),
  earthRule(".earth-lane", "stroke:var(--earth-lane);stroke-width:3;stroke-dasharray:10 10;fill:none"),
  // The location card over the map.
  earthRule(".earth-loc", "position:relative;z-index:2;display:flex;flex-direction:column;gap:9px;max-width:min(440px,46%);padding:18px 20px 20px;border-radius:18px;background:var(--earth-card);color:var(--ink);box-shadow:var(--shadow)"),
  earthRule(".earth-eyebrow", "display:flex;align-items:center;gap:8px;font:600 11.5px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--muted)"),
  earthRule(".earth-dot", "width:10px;height:10px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:var(--earth-pin-bad);flex:none"),
  earthRule(".earth-loc .headline,.earth-loc-t", "font:650 clamp(18px,2vw,22px)/1.36 var(--display);letter-spacing:-.012em;max-width:none;margin:0"),
  earthRule(".earth-tally", "font:600 12.5px var(--mono);color:var(--muted);letter-spacing:.02em;margin:0"),
  earthRule(".earth-loc .coach-line a", "color:var(--new);font-weight:600"),
  earthRule(".earth-l3 .earth-loc .headline,.earth-l4 .earth-loc .headline,.earth-l5 .earth-loc .headline", "font-size:16px;font-weight:600"),
  // Controls: zoom buttons, the pan pad and the altitude ruler.
  earthRule(".earth-ctl", "position:absolute;z-index:3;right:16px;top:16px;bottom:16px;display:flex;flex-direction:column;align-items:flex-end;gap:10px"),
  earthRule(".earth-zooms", "display:flex;flex-direction:column;border-radius:14px;overflow:hidden;background:var(--earth-card);box-shadow:var(--shadow)"),
  earthRule(".earth-zoom", "width:44px;height:44px;border:0;background:transparent;color:var(--ink);font:500 24px/1 var(--body);cursor:pointer"),
  earthRule(".earth-zoom + .earth-zoom", "border-top:1px solid var(--line)"),
  earthRule(".earth-zoom:hover:not(:disabled),.earth-pan:hover,.earth-rung-b:hover:not(:disabled)", "background:var(--new-bg)"),
  earthRule(".earth-zoom:disabled", "color:var(--muted);cursor:default;opacity:.55"),
  earthRule(".earth-pad", "display:grid;grid-template-columns:repeat(3,30px);grid-template-rows:repeat(3,30px);border-radius:50%;background:var(--earth-card);box-shadow:var(--shadow);padding:2px"),
  earthRule(".earth-pan", "border:0;border-radius:8px;background:transparent;color:var(--ink);font:600 15px/1 var(--body);cursor:pointer;padding:0"),
  earthRule(".earth-pan-u", "grid-area:1/2"),
  earthRule(".earth-pan-l", "grid-area:2/1"),
  earthRule(".earth-pan-r", "grid-area:2/3"),
  earthRule(".earth-pan-d", "grid-area:3/2"),
  earthRule(".earth-ruler", "position:relative;display:flex;flex-direction:column;gap:4px;padding:10px 10px 10px 22px;border-radius:14px;background:var(--earth-card);box-shadow:var(--shadow);margin-top:auto"),
  earthRule(".earth-ruler-h", "margin:0 0 2px;font:700 10.5px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--muted)"),
  earthRule(".earth-ruler ol", "list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px;position:relative"),
  earthRule(".earth-ruler ol::before", 'content:"";position:absolute;left:-12px;top:10px;bottom:10px;width:2px;border-radius:1px;background:var(--line)'),
  earthRule(".earth-rung-b", "display:grid;grid-template-columns:auto;width:100%;min-width:104px;text-align:left;border:0;background:transparent;border-radius:8px;padding:4px 8px;cursor:pointer;color:var(--muted);position:relative"),
  earthRule(".earth-rung-b::before", 'content:"";position:absolute;left:-16px;top:50%;width:10px;height:10px;margin-top:-5px;border-radius:50%;background:var(--earth-card);border:2px solid var(--muted);box-sizing:border-box'),
  earthRule(".earth-rung-l", "font:700 12.5px var(--body);color:var(--ink)"),
  earthRule(".earth-rung-e", "font:500 10.5px var(--mono);color:var(--muted)"),
  earthRule(".earth-on .earth-rung-b", "background:var(--new-bg)"),
  earthRule(".earth-on .earth-rung-b::before", "background:var(--new);border-color:var(--new);box-shadow:0 0 0 3px var(--new-bg)"),
  earthRule(".earth-rung-b:disabled", "cursor:default;opacity:.5"),
  earthRule(".earth-ruler-at", "position:absolute;left:8px;top:calc(36px + (100% - 50px) * var(--earth-at) / 100);width:8px;height:2px;background:var(--new);transition:top .2s"),
  earthRule(".earth-hint", "position:absolute;z-index:2;left:24px;bottom:14px;margin:0;max-width:none;padding:6px 12px;border-radius:999px;background:var(--earth-hud);color:var(--earth-hud-ink);font:500 11.5px var(--mono);letter-spacing:.03em"),
  earthRule(".earth-zoom:focus-visible,.earth-pan:focus-visible,.earth-rung-b:focus-visible,.earth-crumb:focus-visible,.earth-go:focus-visible,.earth-row:focus-visible", "outline:3px solid var(--new);outline-offset:-1px"),
  // Panels below the map.
  earthRule(".earth-panels", "display:flex;flex-direction:column;gap:22px;min-width:0"),
  earthRule(".earth-panel", "display:flex;flex-direction:column;gap:12px;padding:18px 22px 20px;border:1px solid var(--line);border-radius:20px;background:var(--surface);min-width:0"),
  earthRule(".earth-panel h2", "font-size:19px;margin:0"),
  earthRule(".earth-note", "margin:0"),
  earthRule(".earth-cards", "list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,250px),1fr));gap:12px"),
  earthRule(".earth-go", "display:flex;flex-direction:column;align-items:flex-start;gap:4px;width:100%;height:100%;text-align:left;padding:14px 16px;border:1px solid var(--line);border-radius:16px;background:var(--surface);color:var(--ink);font:inherit;cursor:pointer;box-sizing:border-box"),
  earthRule(".earth-go:hover", "border-color:var(--new);background:color-mix(in srgb,var(--new-bg) 50%,var(--surface))"),
  earthRule('.earth-go[aria-current="true"]', "border-color:var(--new);box-shadow:0 0 0 2px var(--new)"),
  earthRule(".earth-go-t", "display:flex;align-items:center;gap:8px;flex-wrap:wrap;font:700 15px var(--body)"),
  earthRule(".earth-go-v", "font:600 11px var(--mono);letter-spacing:.05em;text-transform:uppercase;color:var(--muted)"),
  earthRule(".earth-go-s", "font-size:13.5px;color:var(--muted);line-height:1.45"),
  earthRule(".earth-swatch", "width:12px;height:12px;border-radius:4px;background:var(--earth-pin-unknown)"),
  earthRule(".earth-t-good .earth-swatch", "background:var(--earth-pin-good)"),
  earthRule(".earth-t-warn .earth-swatch", "background:var(--earth-pin-warn)"),
  earthRule(".earth-t-bad .earth-swatch", "background:var(--earth-pin-bad)"),
  earthRule(".earth-lots", "list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:12px"),
  earthRule(".earth-lot-b", "flex-direction:row;align-items:center;gap:12px"),
  earthRule(".earth-lot-b .earth-go-s", "display:none"),
  earthRule(".earth-go-n", "display:grid;place-items:center;flex:none;width:28px;height:28px;border-radius:8px;background:var(--earth-hud);color:var(--earth-hud-ink);font:700 13px var(--mono)"),
  earthRule(".earth-city-grid", "display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:18px;align-items:start"),
  earthRule(".earth-dl", "margin:0;display:grid;gap:10px"),
  earthRule(".earth-dl > div", "display:grid;grid-template-columns:110px minmax(0,1fr);gap:12px;align-items:baseline"),
  earthRule(".earth-dl dt", "font:600 11.5px var(--mono);letter-spacing:.05em;text-transform:uppercase;color:var(--muted)"),
  earthRule(".earth-dl dd", "margin:0;overflow-wrap:anywhere"),
  earthRule(".earth-big", "font:750 30px/1.1 var(--display);letter-spacing:-.02em"),
  earthRule(".earth-verdict", "font:600 12px var(--mono);letter-spacing:.04em;text-transform:uppercase;padding:2px 8px;border-radius:999px;background:var(--code-bg);margin-left:6px;vertical-align:4px"),
  earthRule(".earth-v-good", "background:var(--ok-bg);color:var(--ok)"),
  earthRule(".earth-v-warn", "background:var(--part-bg);color:var(--part)"),
  earthRule(".earth-v-bad", "background:var(--miss-bg);color:var(--miss)"),
  earthRule(".earth-acts", "display:flex;flex-wrap:wrap;gap:10px"),
  // The street table.
  earthRule(".earth-items-wrap", "overflow:auto;max-height:560px;border:1px solid var(--line);border-radius:14px"),
  earthRule(".earth-items", "width:100%;border-collapse:collapse;font-size:13.5px"),
  earthRule(".earth-items th", "position:sticky;top:0;z-index:1;background:var(--surface);text-align:left;font:600 11.5px var(--mono);letter-spacing:.05em;text-transform:uppercase;color:var(--muted);padding:10px 12px;border-bottom:1px solid var(--line)"),
  earthRule(".earth-items td", "padding:8px 12px;border-bottom:1px solid var(--line);vertical-align:top;overflow-wrap:anywhere"),
  earthRule(".earth-items tbody tr:nth-child(even)", "background:color-mix(in srgb,var(--bg) 55%,var(--surface))"),
  earthRule(".earth-items tr.earth-sel", "background:var(--new-bg)"),
  earthRule(".earth-row", "border:0;background:transparent;color:var(--new);font:600 13.5px var(--body);text-align:left;padding:2px 4px;margin:-2px -4px;border-radius:6px;cursor:pointer;text-decoration:underline;text-underline-offset:3px"),
  earthRule('.earth-row[aria-pressed="true"]', "color:var(--ink);text-decoration:none"),
  earthRule(".earth-row-card", "border-color:var(--new);box-shadow:0 0 0 1px var(--new)"),
  earthRule(".earth-row-card h3", "margin:0;font-size:16px"),
  earthRule(".earth-open-row", "align-self:flex-start"),
  earthRule(".earth-st-msg", "margin:0;font-weight:600"),
  earthRule(".earth-st-err", "border-color:var(--miss)"),
  earthRule(".earth-skel", "display:flex;flex-direction:column;gap:8px"),
  earthRule(".earth-skel span", "height:14px;border-radius:7px;background:var(--code-bg);animation:earth-glint 1.6s ease-in-out infinite"),
  earthRule(".earth-more", "margin:0"),
  // Hide what a level does not show: Classic's details off the numbers levels.
  earthRule(".viewpanel:has(.earth-l0) .details,.viewpanel:has(.earth-l1) .details,.viewpanel:has(.earth-l5) .details", "display:none"),
  earthRule(".viewpanel .details:not([hidden])::before", 'content:"District";display:block;margin:6px 0 14px;padding-top:18px;border-top:2px dashed var(--line);font:600 11.5px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--muted)'),
  // Placemarks: the key numbers as numbered cards, the same numbers as the pins.
  earthRule(".earth-pms", "list-style:none;margin:0;padding:12px 0 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:20px 14px"),
  earthRule(".earth-pm", "position:relative;min-width:0;display:flex"),
  earthRule(".earth-pm .num", "flex:1;border:1px solid var(--line);border-left-width:1px;border-radius:18px;background:var(--surface);box-shadow:0 1px 2px rgba(0,0,0,.05),0 6px 18px rgba(14,26,39,.06)"),
  earthRule(".earth-pm .num.open", "border-color:var(--new);box-shadow:0 0 0 2px var(--new),var(--shadow)"),
  earthRule(".earth-pm .num-main", "padding:22px 44px 16px 18px;border-radius:18px;height:100%"),
  earthRule(".earth-pm .num-main:hover", "background:color-mix(in srgb,var(--new-bg) 55%,var(--surface))"),
  earthRule(".earth-pm .num-val", "font-size:30px;letter-spacing:-.02em"),
  earthRule(".earth-pms-s .num-main", "padding:16px 40px 12px 14px"),
  earthRule(".earth-pms-s .num-val", "font-size:21px"),
  earthRule(".earth-badge", "position:absolute;z-index:1;top:-12px;left:16px;display:grid;place-items:center;width:28px;height:28px;border-radius:50%;border:2.5px solid var(--surface);box-shadow:0 2px 6px rgba(0,0,0,.25);font:700 13px var(--body);color:var(--earth-pin-ink)"),
  earthRule(".earth-b-good", "background:var(--earth-pin-good)"),
  earthRule(".earth-b-warn", "background:var(--earth-pin-warn);color:var(--earth-pin-ink-warn)"),
  earthRule(".earth-b-bad", "background:var(--earth-pin-bad)"),
  earthRule(".earth-b-unknown", "background:var(--earth-pin-unknown)"),
  // The Why? balloon, with its tail on its placemark.
  earthRule(".earth-balloon", "position:relative;min-width:0"),
  earthRule(".earth-balloon .why", "border-radius:20px;box-shadow:var(--shadow);padding:20px 22px"),
  // The elevation profile, the tour, the flagged placemarks, the field notes and the descend button.
  earthRule(".earth-profile", "margin:0;display:flex;flex-direction:column;gap:4px;padding:12px 16px 10px;border:1px solid var(--line);border-radius:18px;background:var(--surface)"),
  earthRule(".earth-prof-plot", "position:relative;height:96px;margin:0 8px"),
  earthRule(".earth-prof-plot svg", "display:block;width:100%;height:96px;overflow:visible"),
  earthRule(".earth-prof-base", "stroke:var(--line);stroke-width:1;vector-effect:non-scaling-stroke"),
  earthRule(".earth-prof-line", "fill:none;stroke:var(--new);stroke-width:2.5;vector-effect:non-scaling-stroke"),
  earthRule(".earth-prof-tick", "stroke:var(--muted);stroke-width:1;stroke-dasharray:2 3;vector-effect:non-scaling-stroke"),
  earthRule(".earth-wp", "position:absolute;display:grid;place-items:center;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;border:2px solid var(--surface);font:700 11px var(--body);color:var(--earth-pin-ink);box-shadow:0 1px 4px rgba(0,0,0,.25)"),
  earthRule(".earth-wp.earth-p-good", "background:var(--earth-pin-good)"),
  earthRule(".earth-wp.earth-p-warn", "background:var(--earth-pin-warn);color:var(--earth-pin-ink-warn)"),
  earthRule(".earth-wp.earth-p-bad", "background:var(--earth-pin-bad)"),
  earthRule(".earth-wp.earth-p-unknown", "background:var(--earth-pin-unknown)"),
  earthRule(".why-chart svg", "display:block;width:100%;max-width:620px;height:auto"),
  earthRule(".why-chart svg text:not([fill]),.chart svg text:not([fill])", "fill:var(--muted);font-family:var(--mono)"),
  earthRule(".earth-tour,.earth-flags", "display:flex;flex-direction:column;gap:14px;padding:18px 22px 20px;border:1px solid var(--line);border-radius:20px;background:var(--surface)"),
  earthRule(".earth-tour", "background:linear-gradient(135deg,var(--new-bg),var(--surface) 55%)"),
  earthRule(".earth-tour h2,.earth-flags h2", "font-size:19px"),
  earthRule(".earth-tour-h", "display:flex;flex-direction:column;gap:4px"),
  earthRule(".earth-stops", "list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:16px 0"),
  earthRule(".earth-stop", "position:relative;display:flex;flex-direction:column;gap:3px;padding:40px 16px 0 0;min-width:0"),
  earthRule(".earth-stop::before", 'content:"";position:absolute;left:30px;right:0;top:15px;border-top:2px dashed var(--muted);opacity:.6'),
  earthRule(".earth-stop:last-child::before", "border-top-style:solid;border-top-color:transparent"),
  earthRule(".earth-stop-n", "position:absolute;left:0;top:0;display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:var(--new);color:var(--surface);font:700 13px var(--body);box-shadow:0 0 0 4px var(--surface)"),
  earthRule(".earth-first .earth-stop-n", "background:var(--earth-pin-bad);color:var(--earth-pin-ink)"),
  earthRule(".earth-stop-k", "font:600 11.5px var(--mono);letter-spacing:.05em;text-transform:uppercase;color:var(--muted)"),
  earthRule(".earth-stop-t", "font-weight:600;overflow-wrap:anywhere"),
  earthRule(".earth-flags ul", "list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px"),
  earthRule(".earth-flag", "display:flex;gap:12px;align-items:flex-start"),
  earthRule(".earth-flag-b", "display:flex;flex-wrap:wrap;gap:2px 8px;align-items:baseline;min-width:0"),
  earthRule(".earth-flag-b .meta", "flex-basis:100%"),
  earthRule(".earth-flag-pin", "flex:none;width:14px;height:14px;margin-top:5px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:var(--earth-pin-unknown)"),
  earthRule(".earth-f-worked .earth-flag-pin", "background:var(--earth-pin-good)"),
  earthRule(".earth-f-applied .earth-flag-pin,.earth-f-measuring .earth-flag-pin", "background:var(--earth-pin-warn)"),
  earthRule(".earth-f-didnt .earth-flag-pin", "background:var(--earth-pin-bad)"),
  earthRule(".earth-flag-s", "font:600 11.5px var(--mono);letter-spacing:.04em;text-transform:uppercase;color:var(--muted)"),
  earthRule(".earth-notes", "display:flex;flex-direction:column;gap:18px;min-width:0"),
  earthRule(".earth-notes .dcard,.earth-notes .focus,.earth-notes .act,.earth-notes .budget", "border-radius:18px"),
  earthRule(".earth-descend", "align-self:flex-start;display:inline-flex;align-items:center;gap:10px;padding:11px 20px 11px 16px;border-radius:999px;background:var(--new);border-color:var(--new);color:var(--surface);font-size:14px;box-shadow:0 4px 14px color-mix(in srgb,var(--new) 35%,transparent)"),
  earthRule(".earth-descend::before", 'content:"";width:8px;height:8px;border-right:2.5px solid currentColor;border-bottom:2.5px solid currentColor;transform:translateY(-2px) rotate(45deg)'),
  earthRule('.earth-descend[aria-expanded="true"]', "background:var(--surface);color:var(--new);box-shadow:none"),
  earthRule('.earth-descend[aria-expanded="true"]::before', "transform:translateY(2px) rotate(-135deg)"),
  earthRule(".earth-descend:hover", "border-color:var(--ink)"),
  earthRule(".panel,.tbl,.ltbl,.why,.top-imps,.dcard,.focus", "border-radius:18px"),
  earthRule(".btn", "border-radius:999px"),
  earthRule(".btn:focus-visible,.chip:focus-visible,.num-main:focus-visible,.info:focus-visible", "outline:2px solid var(--new);outline-offset:2px"),
  // Search (⌘K): Earth's search box.
  earthRule(".pal", "border-radius:24px;overflow:hidden"),
  earthRule(".pal input", "padding-left:22px"),
  // Loading: the imagery is still coming in.
  earthRule(".earth-acquire", "display:flex;align-items:center;justify-content:center;gap:14px;min-height:200px;border-radius:26px;color:var(--earth-hud-ink);font:600 12px var(--mono);letter-spacing:.08em;text-transform:uppercase;background:radial-gradient(ellipse at 50% 50%,var(--earth-space2),var(--earth-space) 75%)"),
  earthRule(".earth-acquire svg", "width:44px;height:44px;fill:none;stroke:currentColor;stroke-width:1.6;animation:earth-spin 6s linear infinite"),
  `@keyframes earth-pulse{0%{transform:scale(.7);opacity:.9}100%{transform:scale(1.5);opacity:0}}`,
  `@keyframes earth-spin{to{transform:rotate(360deg)}}`,
  `@keyframes earth-glint{0%,100%{opacity:.85}50%{opacity:.5}}`,
  earthRule(".earth-city.earth-here", "animation:earth-glint 3s ease-in-out infinite"),
  // Narrow screens: the map is a band; the location card, the controls and the panels stack.
  earthMedia("(max-width:900px)", [
    earthRule(".earth-viewport", "min-height:0;flex-direction:column;align-items:stretch;padding:236px 12px 12px;gap:12px"),
    earthRule(".earth-vp-street", "padding-top:150px"),
    earthRule(".earth-stage", "bottom:auto;height:224px"),
    earthRule(".earth-vp-street .earth-stage", "height:140px"),
    earthRule(".earth-globe,.earth-planet", "margin:0;width:auto;height:210px"),
    earthRule(".earth-continent", "margin:0;width:100%"),
    earthRule(".earth-loc", "max-width:none;width:100%;box-sizing:border-box"),
    earthRule(".earth-ctl", "position:static;flex-direction:row;flex-wrap:wrap;align-items:center;justify-content:space-between"),
    earthRule(".earth-zooms", "flex-direction:row"),
    earthRule(".earth-zoom + .earth-zoom", "border-top:0;border-left:1px solid var(--line)"),
    earthRule(".earth-ruler", "margin:0;flex-basis:100%;padding:8px"),
    earthRule(".earth-ruler-h,.earth-ruler-at,.earth-rung-e", "display:none"),
    earthRule(".earth-ruler ol", "flex-direction:row;gap:2px"),
    earthRule(".earth-ruler ol::before,.earth-rung-b::before", "display:none"),
    earthRule(".earth-rung", "flex:1;min-width:0"),
    earthRule(".earth-rung-b", "min-width:0;padding:6px 2px;text-align:center"),
    earthRule(".earth-rung-l", "font-size:10.5px;overflow:hidden;text-overflow:ellipsis;display:block"),
    earthRule(".earth-hint", "display:none"),
    earthRule(".earth-city-grid", "grid-template-columns:1fr"),
  ]),
  earthMedia("(max-width:640px)", [
    earthRule(".top-in", "flex-wrap:wrap;min-height:0;padding-block:8px;row-gap:4px"),
    earthRule(".top nav", "flex-basis:100%;order:3"),
    earthRule(".cmdk", "flex:0 0 auto;padding:9px 12px 9px 36px"),
    earthRule(".earth-viewport", "border-radius:20px"),
    earthRule(".earth-loc", "padding:14px 16px 16px"),
    earthRule(".earth-panel", "padding:16px"),
    earthRule(".earth-pms", "grid-template-columns:repeat(2,minmax(0,1fr));gap:18px 10px"),
    earthRule(".earth-pm .num-main", "padding:20px 34px 12px 12px"),
    earthRule(".earth-pm .num-val", "font-size:22px"),
    earthRule(".earth-pm .info", "top:4px;right:4px"),
    earthRule(".earth-badge", "left:10px"),
    earthRule(".earth-tour,.earth-flags", "padding:16px"),
    earthRule(".earth-stops", "grid-template-columns:1fr"),
    earthRule(".earth-dl > div", "grid-template-columns:1fr;gap:2px"),
    earthRule(".scopebar", "padding:10px 12px"),
    earthRule("#ranges button", "padding:5px 6px;font-size:12px"),
    earthRule(".ltbl table,.tbl table", "min-width:0;table-layout:auto"),
    earthRule(".ltbl th,.ltbl td,.tbl th,.tbl td", "padding:8px 6px;overflow-wrap:anywhere"),
    earthRule(".chart svg", "min-width:0"),
    earthRule(".earth-items", "font-size:12.5px"),
    earthRule(".earth-items th,.earth-items td", "padding:7px 6px"),
  ]),
  // Reduced motion: no fly, no pulse, no spin; every level change is a jump.
  `@media (prefers-reduced-motion:reduce){${earthRule("*,*::before,*::after", "animation:none!important;transition:none!important")}}`,
].join("\n");

export const earthParadigm = {
  id: "earth",
  label: "Google Earth",
  blurb: "A globe: fly from orbit (the answer) down to street level (the details).",
  tokens: earthTokens,
  css: earthCss,
  frame: earthFrame,
  nav: earthNav,
  present: earthPresent,
  mount: earthMount,
};
