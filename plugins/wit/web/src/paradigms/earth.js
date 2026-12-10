// Google Earth: every view is a place on a stylised globe, and the altitude is the level of detail.
// Orbit (the default) shows the place's headline and its key numbers as numbered placemarks; opening
// a placemark ("Why?") descends to Region, where its balloon opens; "Show details" descends to Street
// level. The globe, its pins and the elevation profile are pictures (aria-hidden): the placemark cards
// beside them carry the same numbers as text and are the controls. Coach, Discover and Improvements
// are Voyager-style guided tours. The rail of places is the view tabs; the scope bar's range is
// restyled as a time slider and its product lens as layer toggles; ⌘K is the search box.
// The fly-to between altitudes is a CSS transition on the view's (persistent) panel, so a live
// re-render never replays it, and prefers-reduced-motion makes it instant.
// Every top-level name starts with `earth`: the page bundle shares one scope across the paradigms.
import { esc } from "../format.js";
import { numberTile } from "../nav.js";
import { orthographic, pathNum, polarToXY, TAU } from "./geometry.js";

/** Where each view sits on the globe (degrees). The globe always looks straight down on the current one. */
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

/** The three altitudes, their eye altitude and what each shows. */
const earthLevels = [
  { key: "orbit", label: "Orbit", eye: "12,742 km", hint: "The answer" },
  { key: "region", label: "Region", eye: "640 km", hint: "Open a placemark" },
  { key: "street", label: "Street", eye: "0.3 km", hint: "The details" },
];

/** The altitude a page state is at: street with details shown (Practices and the Glossary always are), region with a Why? open, else orbit. */
export function earthAltitude(view, ctx) {
  const s = ctx ?? {};
  if (s.details || view === "practices" || view === "glossary") return "street";
  return s.metric ? "region" : "orbit";
}

const earthBandText = { good: "Good", warn: "Needs a look", bad: "Bad" };
const earthCoord = (p) => `${Math.abs(p.lat)}°${p.lat >= 0 ? "N" : "S"} ${Math.abs(p.lon)}°${p.lon >= 0 ? "E" : "W"}`;
const earthPlaceOf = (view) => EARTH_PLACES[view];

// ---------- the globe ----------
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
  const la = lat + dist * Math.cos(b);
  return { lon: lon + (dist * Math.sin(b)) / Math.max(0.2, Math.cos((lat * Math.PI) / 180)), lat: la };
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
const earthRange = (a, b, step) => Array.from({ length: Math.floor((b - a) / step) + 1 }, (_, i) => a + i * step);
const earthGraticule = [
  ...earthRange(-180, 150, 30).map((lon) => earthRange(-90, 90, 5).map((lat) => [lon, lat])),
  ...earthRange(-60, 60, 30).map((lat) => earthRange(-180, 180, 5).map((lon) => [lon, lat])),
];

const earthSeverity = { bad: 3, warn: 2, good: 1, unknown: 0 };
/** How high a placemark stands: the more it needs a look, the higher (elevation is attention). */
const earthHeight = (verdict) => [18, 24, 36, 48][earthSeverity[verdict]];

/** Contour lines round the place: one more ring for each key number that needs a look. */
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

/**
 * The globe for a view: sea, land, graticule and contour lines round the view's place (all inside a
 * group the altitude scales), the other places as dots, and one numbered pin per key number standing
 * as high as it needs a look. A picture only: aria-hidden, nothing in it is a control.
 */
export function earthGlobe(view, m, alt) {
  const at = earthPlaceOf(view);
  const id = (k) => `earth-${k}-${esc(view)}`;
  const land = earthLand.map((b) => [b, earthBlob(b, at)]).filter(([, d]) => d);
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
      return `<g class="earth-pin earth-p-${esc(k.verdict)}${open}"><ellipse class="earth-shadow" cx="${pathNum(g.x)}" cy="${pathNum(g.y)}" rx="7" ry="2.5"/><line class="earth-stem" x1="${pathNum(g.x)}" y1="${pathNum(g.y)}" x2="${pathNum(g.x)}" y2="${pathNum(g.y - h)}"/>${k.open ? `<circle class="earth-halo" cx="${pathNum(g.x)}" cy="${pathNum(g.y - h)}" r="20"/>` : ""}<circle class="earth-head" cx="${pathNum(g.x)}" cy="${pathNum(g.y - h)}" r="${k.open ? 15 : 12}"/><text x="${pathNum(g.x)}" y="${pathNum(g.y - h + 4.5)}">${i + 1}</text></g>`;
    })
    .join("");
  return `<svg class="earth-globe" viewBox="0 0 400 400" aria-hidden="true" focusable="false"><defs><radialGradient id="${id("sea")}" cx="38%" cy="32%" r="75%"><stop offset="0" style="stop-color:var(--earth-sea)"/><stop offset="1" style="stop-color:var(--earth-sea2)"/></radialGradient><radialGradient id="${id("atmo")}" r="50%"><stop offset=".84" style="stop-color:var(--earth-atmo);stop-opacity:0"/><stop offset=".88" style="stop-color:var(--earth-atmo)"/><stop offset="1" style="stop-color:var(--earth-atmo);stop-opacity:0"/></radialGradient><radialGradient id="${id("shade")}" cx="30%" cy="26%" r="80%"><stop offset=".55" style="stop-color:var(--earth-shade);stop-opacity:0"/><stop offset="1" style="stop-color:var(--earth-shade)"/></radialGradient><clipPath id="${id("clip")}"><circle cx="200" cy="200" r="${EARTH_R}"/></clipPath></defs><g class="earth-body"><circle class="earth-atmo" cx="200" cy="200" r="${EARTH_R + 26}" fill="url(#${id("atmo")})"/><circle class="earth-sea" cx="200" cy="200" r="${EARTH_R}" fill="url(#${id("sea")})"/><g clip-path="url(#${id("clip")})">${land.map(([b, d]) => `<path class="earth-land${b[4] ? " earth-dry" : ""}" d="${d}"/>`).join("")}<path class="earth-grid" d="${earthRuns(earthGraticule, at)}"/><path class="earth-contour" d="${earthContours(at, nums)}"/>${earthLights(at)}${cities}</g><circle class="earth-shading" cx="200" cy="200" r="${EARTH_R}" fill="url(#${id("shade")})"/></g><g class="earth-pins earth-at-${alt}">${pins}</g></svg>`;
}

/**
 * The elevation profile across the placemarks: a ridge whose height at each numbered waypoint is how
 * much that number needs a look. A picture: its caption says what it shows and where the numbers are.
 */
export function earthProfile(view, m) {
  const nums = m.keyNumbers;
  if (nums.length < 2) return "";
  const W = 640;
  const base = 84;
  const pts = nums.map((k, i) => ({ x: 60 + (i * (W - 120)) / (nums.length - 1), y: base - [8, 18, 44, 66][earthSeverity[k.verdict]], k }));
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

// ---------- controls ----------
const earthCompass = `<svg class="earth-compass" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><circle cx="24" cy="24" r="22"/><path class="earth-needle-n" d="M24 7 L29 24 L19 24 Z"/><path class="earth-needle-s" d="M24 41 L29 24 L19 24 Z"/><text x="24" y="6.5">N</text></svg>`;

function earthZoomBtn(cls, glyph, o) {
  const act = o.act ? ` data-act="${o.act}"` : "";
  const exp = o.act === "details" ? ` aria-expanded="${o.expanded}" aria-controls="det-${esc(o.view)}"` : "";
  return `<button type="button" class="earth-zoom ${cls}"${o.act ? "" : " disabled"}${act}${exp} aria-label="${esc(o.label)}" title="${esc(o.label)}"><span aria-hidden="true">${glyph}</span></button>`;
}

/**
 * The navigation cluster, as in Earth: a compass, + and − and the altitude gauge. + descends to street
 * level (details); − climbs one level (details off, else the open Why? closed). A disabled end says why.
 */
export function earthZoom(view, m, alt) {
  const open = m.details.open;
  const named = m.keyNumbers.find((k) => k.id === m.why.metric)?.label ?? "the open Why?";
  const zin = !m.details.toggle
    ? { label: "Practices stay at street level" }
    : open
      ? { label: "Already at street level" }
      : { act: "details", expanded: false, view, label: "Descend to street level: show details" };
  const zout = open && m.details.toggle
    ? { act: "details", expanded: true, view, label: "Climb from street level: hide details" }
    : m.why.metric
      ? { act: "close-why", label: `Climb to orbit: close ${named}` }
      : { label: alt === "street" ? "Practices stay at street level" : "Already in orbit" };
  const gauge = earthLevels.map((l) => `<li class="earth-lv${l.key === alt ? " earth-on" : ""}"${l.key === alt ? ' aria-current="step"' : ""}><span class="earth-lv-l">${l.label}</span><span class="earth-lv-h">${l.hint}</span></li>`).join("");
  return `<div class="earth-ctl" role="group" aria-label="Altitude">${earthCompass}<div class="earth-zooms">${earthZoomBtn("earth-in", "+", zin)}${earthZoomBtn("earth-out", "−", zout)}</div><ol class="earth-gauge" aria-label="Altitude levels">${gauge}</ol></div>`;
}

// ---------- tours and placemarks ----------
const earthTourTitle = { coach: "Coaching tour", discover: "Expedition", improvements: "The route ahead" };

/** A Voyager-style guided tour for Coach, Discover and Improvements: headline, each key number, then the next step. */
export function earthTour(view, m) {
  const title = earthTourTitle[view];
  if (!title) return "";
  const first = m.actions[0];
  const stops = [
    { k: "Start here", t: m.headline },
    ...m.keyNumbers.map((k) => ({ k: k.label, t: earthBandText[k.verdict] ? `${k.display} · ${earthBandText[k.verdict]}` : k.display })),
    { k: "Next", t: first ? `${first.what} (${first.impact})` : "Descend to street level for the full detail." },
  ];
  return `<section class="earth-tour" aria-labelledby="earth-tour-${esc(view)}"><div class="earth-tour-h"><span class="earth-eyebrow">Voyager</span><h2 id="earth-tour-${esc(view)}">${title}</h2></div><ol class="earth-stops">${stops.map((s, i) => `<li class="earth-stop${i === 0 ? " earth-first" : ""}"><span class="earth-stop-n" aria-hidden="true">${i + 1}</span><span class="earth-stop-k">${esc(s.k)}</span><span class="earth-stop-t">${esc(s.t)}</span></li>`).join("")}</ol></section>`;
}

const earthStatus = { suggested: "Suggested", applied: "Applied", measuring: "Measuring", worked: "Worked", didnt: "Didn't help", dismissed: "Dismissed" };

/** Flagged placemarks: the view's actions (findings with a fix), where Classic's summary does not already list them. */
export function earthPlacemarks(view, m) {
  if (view === "overview" || view === "improvements" || !m.actions.length) return "";
  const name = (id) => m.keyNumbers.find((k) => k.id === id)?.label ?? id;
  const items = m.actions.map((a) => `<li class="earth-flag earth-f-${esc(a.status)}"><span class="earth-flag-pin" aria-hidden="true"></span><span class="earth-flag-b"><b>${esc(a.what)}</b> <span class="earth-flag-s">${esc(earthStatus[a.status] ?? a.status)}</span><span class="meta">${esc(a.impact)}${a.metric ? ` · on ${esc(name(a.metric))}` : ""}</span></span></li>`);
  return `<section class="earth-flags" aria-labelledby="earth-flags-${esc(view)}"><h2 id="earth-flags-${esc(view)}">Flagged placemarks</h2><ul>${items.join("")}</ul><p class="meta">Open a placemark above for its fix.</p></section>`;
}

// ---------- the view ----------
/** The placemarks counted by band, in words: "4 placemarks · 1 bad · 2 need a look". */
function earthTally(nums) {
  const n = (v) => nums.filter((k) => k.verdict === v).length;
  const [bad, warn, good] = [n("bad"), n("warn"), n("good")];
  const parts = [bad && `${bad} bad`, warn && `${warn} need${warn === 1 ? "s" : ""} a look`, good && `${good} good`].filter(Boolean);
  return `<p class="earth-tally">${nums.length} placemarks${parts.map((x) => ` · ${x}`).join("")}</p>`;
}

function earthPresent(view, m, ctx) {
  if (m.loading || view === "glossary") return null;
  const alt = earthAltitude(view, ctx);
  const at = earthPlaceOf(view);
  const level = earthLevels.find((l) => l.key === alt);
  const pin = m.keyNumbers.findIndex((k) => k.id === m.why.metric) + 1;
  const cards = m.keyNumbers.map((k, i) => `<li class="earth-pm"><span class="earth-badge earth-b-${esc(k.verdict)}" aria-hidden="true">${i + 1}</span>${numberTile({ id: k.id, name: k.label, display: k.display, status: k.verdict, trend: k.trend, value: k.value }, k.open)}</li>`).join("");
  const open = m.details.open;
  const cta = m.details.toggle
    ? `<button type="button" class="btn earth-descend" data-act="details" aria-expanded="${open}" aria-controls="det-${esc(view)}">${open ? `Climb to ${m.why.metric ? "region" : "orbit"} · Hide details` : "Descend to street level · Show details"}</button>`
    : "";
  return `<div class="earth-view">
<div class="earth-viewport">${earthGlobe(view, m, alt)}<div class="earth-loc"><p class="earth-eyebrow"><span class="earth-dot" aria-hidden="true"></span>${esc(m.label)} · ${earthCoord(at)}</p>${m.lens}<p class="headline" aria-live="polite">${esc(m.headline)}</p>${earthTally(m.keyNumbers)}${m.coachLine ? `<p class="coach-line"><a href="#coach">${esc(m.coachLine)}</a></p>` : ""}</div>${earthZoom(view, m, alt)}<p class="earth-status"><span>Eye alt ${level.eye}</span><span>${earthCoord(at)}</span><span>${level.label}</span></p></div>
<ol class="earth-pms" aria-label="Placemarks: the key numbers">${cards}</ol>
${m.why.html ? `<div class="earth-balloon"${pin ? ` data-earth-pin="${pin}"` : ""}>${m.why.html}</div>` : ""}
${earthProfile(view, m)}${earthTour(view, m)}${earthPlacemarks(view, m)}${m.extraHtml ? `<div class="earth-notes">${m.extraHtml}</div>` : ""}${cta}</div>`;
}

const earthAcquire = `<div class="earth-acquire" aria-hidden="true"><svg viewBox="0 0 48 48" focusable="false"><circle cx="24" cy="24" r="20"/><path d="M4 24h40M24 4c7 6 7 34 0 40M24 4c-7 6-7 34 0 40"/></svg><span>Acquiring imagery…</span></div>`;
/** The scene at its altitude; while the view's numbers load (Classic's skeleton inside), the "acquiring imagery" overlay. */
function earthFrame(view, html, ctx, model) {
  const body = model.loading ? `${earthAcquire}${html}` : html;
  return `<div class="earth-scene earth-alt-${earthAltitude(view, ctx)}" data-earth-view="${esc(view)}">${body}</div>`;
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
  },
};

const EARTH_S = ':root[data-paradigm="earth"]';
/** One rule with every selector in the list scoped to the earth paradigm. */
const earthRule = (sels, body) => `${sels.split(",").map((s) => `${EARTH_S} ${s.trim()}`).join(",")}{${body}}`;
const earthMedia = (q, rules) => `@media ${q}{${rules.join("")}}`;
const earthStars = [[8, 18], [16, 72], [27, 34], [36, 88], [44, 12], [52, 60], [61, 26], [70, 82], [78, 44], [88, 14], [93, 66], [22, 52], [4, 90], [57, 92]]
  .map(([x, y], i) => `radial-gradient(${i % 3 ? 1 : 1.6}px ${i % 3 ? 1 : 1.6}px at ${x}% ${y}%,var(--earth-star),transparent)`)
  .join(",");

const earthCss = [
  // The altitude lives on the view's panel, which the shell keeps across re-renders: a change of level
  // transitions it (the fly-to), a live refresh at the same level changes nothing.
  `@property --earth-zz{syntax:"<number>";inherits:true;initial-value:1}`,
  `@property --earth-tilt{syntax:"<angle>";inherits:true;initial-value:0deg}`,
  earthRule(".viewpanel", "--earth-zz:1;--earth-tilt:0deg;transition:--earth-zz 1.2s cubic-bezier(.45,.05,.15,1),--earth-tilt 1.2s cubic-bezier(.45,.05,.15,1)"),
  earthRule(".viewpanel:has(.earth-alt-region)", "--earth-zz:1.8;--earth-tilt:-6deg"),
  earthRule(".viewpanel:has(.earth-alt-street)", "--earth-zz:3.2;--earth-tilt:-10deg"),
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
  earthRule(".crumbs ol", "font:600 12px var(--mono);letter-spacing:.04em;text-transform:uppercase"),
  earthRule(".crumbs li:first-child::before", 'content:"";display:inline-block;width:9px;height:9px;margin-right:7px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:var(--earth-pin-bad);vertical-align:1px'),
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
  // The scene: viewport (space, the globe, the location card, the controls, the status bar).
  earthRule(".summary", "gap:22px"),
  earthRule(".earth-scene,.earth-view", "display:flex;flex-direction:column;gap:22px;min-width:0"),
  earthRule(".earth-viewport", `position:relative;isolation:isolate;overflow:hidden;min-height:440px;border-radius:26px;display:flex;align-items:flex-start;padding:28px 28px 64px;background:${earthStars},radial-gradient(ellipse 70% 90% at 72% 50%,var(--earth-space2),var(--earth-space) 72%);box-shadow:var(--shadow)`),
  earthRule(".earth-globe", "position:absolute;z-index:-1;right:max(2%,calc(50% - 470px));top:50%;width:min(58%,460px);height:auto;aspect-ratio:1;overflow:visible;transform:translateY(-52%)"),
  earthRule(".earth-body", "transform-box:view-box;transform-origin:200px 200px;transform:scale(var(--earth-zz)) rotate(var(--earth-tilt))"),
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
  earthRule(".earth-p-good .earth-head", "fill:var(--earth-pin-good)"),
  earthRule(".earth-p-warn .earth-head", "fill:var(--earth-pin-warn)"),
  earthRule(".earth-p-bad .earth-head", "fill:var(--earth-pin-bad)"),
  earthRule(".earth-p-unknown .earth-head", "fill:var(--earth-pin-unknown)"),
  earthRule(".earth-p-warn text", "fill:var(--earth-pin-ink-warn)"),
  earthRule(".earth-halo", "fill:none;stroke:#fff;stroke-width:2;transform-box:fill-box;transform-origin:center;animation:earth-pulse 2.4s ease-out infinite"),
  earthRule(".earth-open .earth-stem", "stroke-width:3"),
  earthRule(".earth-loc", "position:relative;z-index:1;display:flex;flex-direction:column;gap:10px;max-width:min(460px,52%);padding:18px 20px 20px;border-radius:18px;background:var(--earth-card);color:var(--ink);box-shadow:var(--shadow)"),
  earthRule(".earth-eyebrow", "display:flex;align-items:center;gap:8px;font:600 11.5px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--muted)"),
  earthRule(".earth-dot", "width:10px;height:10px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:var(--earth-pin-bad);flex:none"),
  earthRule(".earth-loc .headline", "font:650 clamp(18px,2vw,23px)/1.38 var(--display);letter-spacing:-.012em;max-width:none"),
  earthRule(".earth-tally", "font:600 12.5px var(--mono);color:var(--muted);letter-spacing:.02em"),
  earthRule(".earth-loc .coach-line a", "color:var(--new);font-weight:600"),
  earthRule(".earth-ctl", "position:absolute;z-index:2;right:18px;bottom:52px;display:flex;align-items:flex-end;gap:10px"),
  earthRule(".earth-compass", "width:48px;height:48px;align-self:flex-start;filter:drop-shadow(0 2px 6px rgba(0,0,0,.35))"),
  earthRule(".earth-compass circle", "fill:var(--earth-card);stroke:var(--line)"),
  earthRule(".earth-needle-n", "fill:var(--earth-pin-bad)"),
  earthRule(".earth-needle-s", "fill:var(--muted)"),
  earthRule(".earth-compass text", "font:700 6px var(--body);text-anchor:middle;fill:var(--ink)"),
  earthRule(".earth-zooms", "display:flex;flex-direction:column;border-radius:14px;overflow:hidden;background:var(--earth-card);box-shadow:var(--shadow)"),
  earthRule(".earth-zoom", "width:42px;height:42px;border:0;background:transparent;color:var(--ink);font:500 22px/1 var(--body);cursor:pointer"),
  earthRule(".earth-zoom + .earth-zoom", "border-top:1px solid var(--line)"),
  earthRule(".earth-zoom:hover:not(:disabled)", "background:var(--new-bg)"),
  earthRule(".earth-zoom:disabled", "color:var(--muted);cursor:default;opacity:.55"),
  earthRule(".earth-zoom:focus-visible", "outline:3px solid var(--new);outline-offset:-3px"),
  earthRule(".earth-gauge", "list-style:none;margin:0;padding:8px 12px 8px 10px;display:flex;flex-direction:column;gap:4px;border-radius:14px;background:var(--earth-card);box-shadow:var(--shadow);font-size:12px;min-width:132px"),
  earthRule(".earth-lv", "display:grid;grid-template-columns:12px auto;column-gap:8px;align-items:center;color:var(--muted)"),
  earthRule(".earth-lv::before", 'content:"";grid-row:span 2;width:8px;height:8px;border-radius:50%;border:2px solid var(--muted);box-sizing:border-box'),
  earthRule(".earth-lv-l", "font-weight:700;line-height:1.2"),
  earthRule(".earth-lv-h", "grid-column:2;font-size:11px;line-height:1.2"),
  earthRule(".earth-lv.earth-on", "color:var(--ink)"),
  earthRule(".earth-lv.earth-on::before", "width:12px;height:12px;background:var(--new);border-color:var(--new);box-shadow:0 0 0 3px var(--new-bg)"),
  earthRule(".earth-status", "position:absolute;left:0;right:0;bottom:0;z-index:1;margin:0;max-width:none;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:4px 18px;padding:8px 18px;background:var(--earth-hud);color:var(--earth-hud-ink);font:500 11.5px var(--mono);letter-spacing:.05em;text-transform:uppercase"),
  // Placemarks: the key numbers as numbered cards, the same numbers as the pins.
  earthRule(".earth-pms", "list-style:none;margin:0;padding:12px 0 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:20px 14px"),
  earthRule(".earth-pm", "position:relative;min-width:0;display:flex"),
  earthRule(".earth-pm .num", "flex:1;border:1px solid var(--line);border-left-width:1px;border-radius:18px;background:var(--surface);box-shadow:0 1px 2px rgba(0,0,0,.05),0 6px 18px rgba(14,26,39,.06)"),
  earthRule(".earth-pm .num.open", "border-color:var(--new);box-shadow:0 0 0 2px var(--new),var(--shadow)"),
  earthRule(".earth-pm .num-main", "padding:22px 44px 16px 18px;border-radius:18px;height:100%"),
  earthRule(".earth-pm .num-main:hover", "background:color-mix(in srgb,var(--new-bg) 55%,var(--surface))"),
  earthRule(".earth-pm .num-val", "font-size:30px;letter-spacing:-.02em"),
  earthRule(".earth-badge", "position:absolute;z-index:1;top:-12px;left:16px;display:grid;place-items:center;width:28px;height:28px;border-radius:50%;border:2.5px solid var(--surface);box-shadow:0 2px 6px rgba(0,0,0,.25);font:700 13px var(--body);color:var(--earth-pin-ink)"),
  earthRule(".earth-b-good", "background:var(--earth-pin-good)"),
  earthRule(".earth-b-warn", "background:var(--earth-pin-warn);color:var(--earth-pin-ink-warn)"),
  earthRule(".earth-b-bad", "background:var(--earth-pin-bad)"),
  earthRule(".earth-b-unknown", "background:var(--earth-pin-unknown)"),
  // The Why? balloon, with its tail on its placemark.
  earthRule(".earth-balloon", "position:relative;--earth-tail:32px"),
  earthRule(".earth-balloon::before", 'content:"";position:absolute;z-index:1;top:-9px;left:var(--earth-tail);width:18px;height:18px;transform:rotate(45deg);background:var(--surface);border-left:1px solid var(--line);border-top:1px solid var(--line)'),
  earthRule(".earth-balloon .why", "border-radius:20px;box-shadow:var(--shadow);padding:20px 22px"),
  earthMedia("(min-width:1100px)", [2, 3, 4].map((n) => earthRule(`.earth-balloon[data-earth-pin="${n}"]`, `--earth-tail:calc(${(n - 1) * 25}% + 32px)`))),
  // The elevation profile, the tour, the flagged placemarks, the field notes and the descend button.
  earthRule(".earth-profile", "margin:0;display:flex;flex-direction:column;gap:4px;padding:12px 16px 10px;border:1px solid var(--line);border-radius:18px;background:var(--surface)"),
  earthRule(".earth-prof-plot", "position:relative;height:96px;margin:0 8px"),
  earthRule(".earth-prof-plot svg", "display:block;width:100%;height:96px;overflow:visible"),
  earthRule(".earth-prof-base", "stroke:var(--line);stroke-width:1;vector-effect:non-scaling-stroke"),
  earthRule(".earth-prof-line", "fill:none;stroke:var(--new);stroke-width:2.5;vector-effect:non-scaling-stroke"),
  earthRule(".earth-prof-tick", "stroke:var(--muted);stroke-width:1;stroke-dasharray:2 3;vector-effect:non-scaling-stroke"),
  earthRule(".earth-wp", "position:absolute;display:grid;place-items:center;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;border:2px solid var(--surface);font:700 11px var(--body);color:var(--earth-pin-ink);box-shadow:0 1px 4px rgba(0,0,0,.25)"),
  earthRule(".earth-wp.earth-p-warn", "color:var(--earth-pin-ink-warn)"),
  earthRule(".earth-wp.earth-p-good", "background:var(--earth-pin-good)"),
  earthRule(".earth-wp.earth-p-warn", "background:var(--earth-pin-warn)"),
  earthRule(".earth-wp.earth-p-bad", "background:var(--earth-pin-bad)"),
  earthRule(".earth-wp.earth-p-unknown", "background:var(--earth-pin-unknown)"),
  // Charts in a balloon: sized to read, their labels in the page's ink.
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
  // Street level: the details, labelled as such; cards and tables in the same rounded language.
  earthRule(".viewpanel .details:not([hidden])::before", 'content:"Street level";display:block;margin:6px 0 14px;padding-top:18px;border-top:2px dashed var(--line);font:600 11.5px var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--muted)'),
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
  // Narrow screens: the globe becomes a compact header band; the location card, controls and cards stack.
  earthMedia("(max-width:900px)", [
    earthRule(".earth-viewport", "min-height:0;flex-direction:column;padding:200px 14px 52px"),
    earthRule(".earth-globe", "width:260px;right:50%;top:0;transform:translateX(50%)"),
    earthRule(".earth-loc", "max-width:none;width:100%"),
    earthRule(".earth-ctl", "position:static;margin-top:12px;align-self:stretch;justify-content:space-between;align-items:center"),
    earthRule(".earth-compass", "display:none"),
    earthRule(".earth-zooms", "flex-direction:row"),
    earthRule(".earth-zoom + .earth-zoom", "border-top:0;border-left:1px solid var(--line)"),
    earthRule(".earth-gauge", "flex-direction:row;gap:12px;flex:1;justify-content:space-around"),
    earthRule(".earth-lv-h", "display:none"),
  ]),
  earthMedia("(max-width:640px)", [
    earthRule(".top-in", "flex-wrap:wrap;min-height:0;padding-block:8px;row-gap:4px"),
    earthRule(".top nav", "flex-basis:100%;order:3"),
    earthRule(".cmdk", "flex:0 0 auto;padding:9px 12px 9px 36px"),
    earthRule(".earth-viewport", "border-radius:20px;padding:190px 10px 48px"),
    earthRule(".earth-globe", "width:240px"),
    earthRule(".earth-loc", "padding:14px 16px 16px"),
    earthRule(".earth-gauge", "min-width:0;padding:8px 8px;gap:6px"),
    earthRule(".earth-lv", "grid-template-columns:10px auto;column-gap:5px;font-size:11.5px"),
    earthRule(".earth-status", "justify-content:center;gap:2px 12px;padding:7px 10px;font-size:10.5px"),
    earthRule(".earth-pms", "grid-template-columns:repeat(2,minmax(0,1fr));gap:18px 10px"),
    earthRule(".earth-pm .num-main", "padding:20px 34px 12px 12px"),
    earthRule(".earth-pm .num-val", "font-size:22px"),
    earthRule(".earth-pm .info", "top:4px;right:4px"),
    earthRule(".earth-badge", "left:10px"),
    earthRule(".earth-tour,.earth-flags", "padding:16px"),
    earthRule(".earth-stops", "grid-template-columns:1fr"),
    earthRule(".scopebar", "padding:10px 12px"),
    earthRule("#ranges button", "padding:5px 6px;font-size:12px"),
    earthRule(".ltbl table,.tbl table", "min-width:0;table-layout:auto"),
    earthRule(".ltbl th,.ltbl td,.tbl th,.tbl td", "padding:8px 6px;overflow-wrap:anywhere"),
    earthRule(".chart svg", "min-width:0"),
  ]),
  // Reduced motion: no fly-to, no pulse, no spin; every level change is instant.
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
};
