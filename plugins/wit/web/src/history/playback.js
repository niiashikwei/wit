// History's transport (ARCH-28, UX-26, UX-27): step back and forward, play either way, the speed, the step unit
// (auto, a commit, a release), chapters with auto-pause, buffering and the motion table, as one pure tick over the
// strip's columns in (A, B]. The playhead moves at most once a step (500 ms at 1×; 2× and 4× move two or four units a
// step rather than step faster, and 0.5× steps every second), so nothing pulses more than twice a second (WCAG
// 2.3.1). A tick never moves onto a column whose frame (the Map at that commit) isn't loaded: it holds there and
// says it is buffering. Also the transport's markup (its buttons and ⋯ menu), the chapter notice, the keys table
// with what each key does, and which files a step touched. The shell owns the clock, the link and the reads; this
// module only says what happens. Names carry a pb prefix: the page bundle shares one scope.
import { esc } from "../format.js";
import { hsMark, hsShowOf } from "./summary.js";

/** One step at 1×: two steps a second. */
export const PB_STEP_MS = 500;
/** The speeds the menu offers; J and L double up to the last. */
export const PB_SPEEDS = [0.5, 1, 2, 4];
/** What one step moves: auto (sized so the range plays in about 40 s at 1×), one commit, or to the next release. */
export const PB_UNITS = ["auto", "commit", "release"];
/** Auto's steps over a range: 80 steps at 1× is 40 s. */
export const PB_AUTO_STEPS = 80;
/** Chapters stay at least this many seconds of play apart (a quarter of the play time in a range that plays in less than four times it). */
export const PB_GAP_S = 8;
/** The most chapters a range keeps. */
export const PB_CHAPTERS = 8;
/** A chapter's rank: a release tag, then a new cycle or layer break, then (2.14) a new endpoint or table (2.15: or Infra entity), then any other flag. */
export const PB_RANK = { release: 1, structure: 2, surface: 3, flag: 4 };

/** Not playing, nothing local: the link's playhead is the one shown. */
export const PB_IDLE = Object.freeze({ playing: false, dir: 1, speed: 1, unit: "auto", chapters: true, col: null, acc: 0, buffering: false, notice: null });

/** The wait between steps at a speed: 500 ms, or 1 s at 0.5×. */
export const pbInterval = (speed) => (speed < 1 ? PB_STEP_MS / speed : PB_STEP_MS);
/** How many units one step moves at a speed: 2× and 4× coarsen the step instead of raising the rate. */
export const pbMult = (speed) => (speed < 1 ? 1 : speed);
/** Auto's columns a step over (A, B]: the range in about PB_AUTO_STEPS steps, at least one. */
export const pbAuto = (a, b) => Math.max(1, Math.ceil((b - a) / PB_AUTO_STEPS));

/**
 * The column a step of `unit` from `col` lands on, `mult` units in `dir`, kept within (A, B]. The steps are on a grid
 * anchored at A + 1 (every u columns, or every mult-th tag), with B, so playing backwards visits exactly the columns
 * playing forwards does. pc { a, b, tags (columns, ascending) }.
 */
export function pbTarget(col, dir, unit, mult, pc) {
  const base = pc.a + 1;
  let to;
  if (unit === "release") {
    const grid = [base, ...pc.tags.filter((t) => t > base && t < pc.b).filter((_, i) => i % mult === mult - 1), pc.b];
    to = dir > 0 ? grid.find((g) => g > col) : grid.findLast((g) => g < col);
  } else {
    const u = mult * (unit === "auto" ? pbAuto(pc.a, pc.b) : 1);
    to = base + (dir > 0 ? Math.floor((col - base) / u) + 1 : Math.ceil((col - base) / u) - 1) * u;
  }
  return Math.min(pc.b, Math.max(base, to ?? (dir > 0 ? pc.b : base)));
}

/** The columns a play from A + 1 visits in order, the start included. */
function pbPath(st, pc) {
  const out = [pc.a + 1];
  for (;;) {
    const to = pbTarget(out.at(-1), 1, st.unit, pbMult(st.speed), pc);
    if (to === out.at(-1)) return out;
    out.push(to);
  }
}

/** How long the whole range plays at a state's speed and unit, in seconds. */
export const pbSeconds = (st, pc) => ((pbPath(st, pc).length - 1) * pbInterval(st.speed)) / 1000;
/** The menu's words for it: "Plays in ~40 s". */
export const pbWords = (st, pc) => `Plays in ~${Math.max(1, Math.round(pbSeconds(st, pc)))} s`;

/** Play in `dir` from the playhead (pc.at), from the other end when it is already at this one; playing that way already doubles the speed (to 4×). */
export function pbPlay(st, dir, pc) {
  if (st.playing && st.dir === dir) return { ...st, speed: PB_SPEEDS[Math.min(PB_SPEEDS.length - 1, PB_SPEEDS.indexOf(st.speed) + 1)] };
  const from = st.col ?? pc.at;
  const end = dir > 0 ? from >= pc.b : from <= pc.a + 1;
  return { ...st, playing: true, dir, col: end ? (dir > 0 ? pc.a + 1 : pc.b) : from, acc: 0, buffering: false, notice: null };
}

/** A ⋯ menu choice (a button's dataset): its Speed or Step by set in the state; null for any other button (an act). */
export function pbChoose(st, data) {
  if (data.pbSpeed) return { ...st, speed: Number(data.pbSpeed) };
  if (data.pbUnit) return { ...st, unit: data.pbUnit };
  return null;
}

/** Paused where it is (the shell writes the playhead into the link). */
export const pbPause = (st) => ({ ...st, playing: false, acc: 0, buffering: false });

/** A step by hand (step back or forward, or to the previous or next tag or chapter with `unit` "mark"): paused, one unit from the playhead. */
export function pbStep(st, dir, pc, unit = "commit") {
  const from = st.col ?? pc.at;
  const marks = { ...pc, tags: [...new Set([...pc.tags, ...pc.chapters.map((c) => c.col)])].sort((x, y) => x - y) };
  const col = unit === "mark" ? pbTarget(from, dir, "release", 1, marks) : pbTarget(from, dir, "commit", 1, pc);
  return { ...pbPause(st), col, notice: null };
}

/**
 * One tick of `dt` ms: elapsed time is clamped to one step (a hidden page, a slow frame), and at most one step is taken.
 * A step stops on a chapter it would pass (when chapters are on), holds on a column whose frame isn't loaded
 * (pc.loaded(col) false: buffering, the time kept so the step is taken once it is), and ends play at either end.
 * pc { a, b, tags, chapters: [{ col, … }], loaded(col) }.
 */
export function pbTick(st, dt, pc) {
  if (!st.playing) return st;
  const iv = pbInterval(st.speed);
  const acc = Math.min(iv, st.acc + Math.max(0, dt));
  if (acc < iv) return { ...st, acc };
  let to = pbTarget(st.col, st.dir, st.unit, pbMult(st.speed), pc);
  const passed = st.chapters ? pc.chapters.filter((c) => (st.dir > 0 ? c.col > st.col && c.col <= to : c.col < st.col && c.col >= to)) : [];
  const chapter = passed.length ? passed[st.dir > 0 ? 0 : passed.length - 1] : null;
  if (chapter) to = chapter.col;
  if (!pc.loaded(to)) return { ...st, acc, buffering: true };
  const end = st.dir > 0 ? to >= pc.b : to <= pc.a + 1;
  if (chapter) return { ...pbPause(st), col: to, notice: chapter };
  return { ...st, col: to, acc: 0, buffering: false, playing: !end };
}

/**
 * The chapters kept from candidates [{ col, rank, … }] in (A, B): by rank, then position; each at least PB_GAP_S
 * seconds of play from those kept (a quarter of the play time when that is shorter), at most PB_CHAPTERS, in column
 * order. B itself is the end, never a chapter. o { a, b, secs (how long the range plays, pbSeconds) }.
 */
export function pbChapters(cands, o) {
  const perCol = o.secs / Math.max(1, o.b - o.a);
  const gap = Math.min(PB_GAP_S, o.secs / 4);
  const kept = [];
  const order = cands.filter((c) => c.col > o.a && c.col < o.b).sort((x, y) => x.rank - y.rank || x.col - y.col);
  for (const c of order) {
    if (kept.length >= PB_CHAPTERS) break;
    if (kept.every((k) => Math.abs(k.col - c.col) * perCol >= gap)) kept.push(c);
  }
  return kept.sort((x, y) => x.col - y.col);
}

/** A rank for a summary item, as a chapter: a new cycle or layer break, else any other new, worse or reintroduced flag; null for one that isn't new. */
export function pbRankOf(f) {
  if (!["introduced", "reintroduced", "worse"].includes(f.class) || f.blame === "pending" || !f.commit) return null;
  return f.family === "cycles" || f.family === "coupling" ? PB_RANK.structure : PB_RANK.flag;
}

/** The entity kinds a new one of is a chapter: an endpoint or table (2.14), and Infra's (2.15, ARCH-41). */
const PB_SURFACES = new Set(["endpoint", "table", "job", "stage", "service", "resource"]);
/** A rank for an entity the summary lists, as a chapter: a new endpoint, table or Infra entity; null for anything else. */
export const pbEntityRank = (e) => (e.class === "added" && PB_SURFACES.has(e.kind) ? PB_RANK.surface : null);

/** Each path's state in a Map at the playhead: its change, the flags held on it and those fixed there. */
function pbSigs(m) {
  const sig = new Map();
  const add = (p, s) => sig.set(p, `${sig.get(p) ?? ""}|${s}`);
  for (const c of m?.changes ?? []) add(c.path, `c:${c.change}`);
  for (const f of m?.flags ?? []) for (const p of f.subjects) add(p, `f:${f.fid}:${f.class}`);
  for (const f of m?.fixed ?? []) for (const p of f.subjects) add(p, `x:${f.fid}`);
  return sig;
}
/** The files a step touched: those whose change, flags or fixes differ between two consecutive frames (none without a frame before). */
export function pbTouched(prev, next) {
  if (!prev || !next) return [];
  const a = pbSigs(prev);
  const b = pbSigs(next);
  return [...new Set([...a.keys(), ...b.keys()])].filter((p) => a.get(p) !== b.get(p)).sort();
}

/**
 * Every transition on the stage with its duration in ms (the CSS reads each as --m-<name>); under reduced motion each
 * is a 0 ms cut, and a step-touched file gets a static corner tick instead of the pulse.
 */
export const PB_MOTION = { pulse: 600, playhead: 150 };
export const motionOf = (reduced) => Object.fromEntries(Object.entries(PB_MOTION).map(([k, ms]) => [k, reduced ? 0 : ms]));
/** The motion table as the stage's style: "--m-pulse:600ms;--m-playhead:150ms". */
export const pbMotionStyle = (reduced) => Object.entries(motionOf(reduced)).map(([k, ms]) => `--m-${k}:${ms}ms`).join(";");

/**
 * The transport's keys (UX-26), one table with the tree's (gestures.js HX_KEY_TABLE): each row's keys (e.key, letters in
 * either case), what it does and the button that does the same (`control`: the name of that button in the transport's
 * row or menu, where it is one). ? Help and the collision test read it.
 */
export const PB_KEYS = [
  { keys: ["j"], act: "rev", words: "J plays backwards, again faster", button: "⋯, Play backwards", control: "Play backwards" },
  { keys: ["k"], act: "pause", words: "K pauses", button: "Pause", control: "Pause" },
  { keys: ["l"], act: "play", words: "L plays, again faster", button: "Play", control: "Play" },
  { keys: [" "], act: "toggle", words: "Space plays or pauses", button: "Play or Pause", control: "Play" },
  { keys: [","], act: "back", words: ", steps back a commit", button: "Step back", control: "Step back" },
  { keys: ["."], act: "fwd", words: ". steps forward a commit", button: "Step forward", control: "Step forward" },
  { keys: ["["], act: "prev", words: "[ goes to the previous tag or chapter", button: "⋯, Step by release, then Step back", control: "Release" },
  { keys: ["]"], act: "next", words: "] goes to the next tag or chapter", button: "⋯, Step by release, then Step forward", control: "Release" },
  { keys: ["a"], act: "setA", words: "A sets the range's start at the playhead", button: "the From handle and picker" },
  { keys: ["b"], act: "setB", words: "B sets the range's end at the playhead", button: "the To handle and picker" },
  { keys: ["i"], act: "inspect", words: "I goes to the chapter notice", button: "the notice itself" },
  { keys: ["t"], act: "table", words: "T shows the map as a table", button: "As table" },
  { keys: ["?"], act: "help", words: "? lists these keys", button: "Keys", control: "Keys" },
];
const PB_ACTS = new Map(PB_KEYS.flatMap((r) => r.keys.map((k) => [k, r.act])));

/**
 * The transport's action for a key event, or null: only on the map container (role=tree) or the stage's canvas, never
 * with ⌘, Ctrl or Alt, never while an IME composes.
 */
export function pbKeyOf(e) {
  if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return null;
  const t = e.target;
  if (!(t?.getAttribute?.("role") === "tree" || t?.tagName === "CANVAS")) return null;
  return PB_ACTS.get(e.key.length === 1 ? e.key.toLowerCase() : e.key) ?? null;
}

/** A button of the transport. */
const pbBtn = (act, label, text, more = "") => `<button type="button" class="pb-b" data-pb="${act}" aria-label="${esc(label)}"${more}>${text}</button>`;
/** A group of pressed buttons (one choice): its name, and each value with its words. */
function pbChoice(name, key, values, now, words) {
  const bs = values.map((v) => `<button type="button" class="pb-b" data-pb-${key}="${v}" aria-pressed="${v === now}">${esc(words(v))}</button>`).join("");
  return `<div class="pb-g" role="group" aria-label="${esc(name)}"><span class="pb-gl" aria-hidden="true">${esc(name)}</span>${bs}</div>`;
}
const PB_UNIT_WORDS = { auto: "Auto", commit: "Commit", release: "Release" };

/**
 * The transport row: step back, ▶ or ❚❚, step forward and ⋯ (its menu open when o.menu: play backwards, speed, step by,
 * pause at chapters, and how long the range plays), Keys (the keys' list, open when o.help), then a chip for the
 * chapter notice (shown under 720 px). pc as pbTick's.
 */
export function pbBar(st, pc, o = {}) {
  const play = st.playing ? pbBtn("pause", "Pause", "❚❚") : pbBtn("play", "Play", "▶");
  const menu = o.menu
    ? `<div id="pb-menu" class="pb-menu">${pbBtn("rev", "Play backwards", "◀ Play backwards")}${pbChoice("Speed", "speed", PB_SPEEDS, st.speed, (v) => `${v}×`)}${pbChoice("Step by", "unit", PB_UNITS, st.unit, (v) => PB_UNIT_WORDS[v])}<button type="button" class="pb-b" data-pb="chapters" aria-pressed="${st.chapters}">Pause at chapters</button><p class="meta pb-len">${esc(pbWords(st, pc))}</p></div>`
    : `<div id="pb-menu" class="pb-menu" hidden></div>`;
  const chip = st.notice ? `<button type="button" class="pb-b pb-chip" data-pb="inspect">Chapter: ${esc(st.notice.title)}</button>` : "";
  return `<div class="pb" role="group" aria-label="Transport">${pbBtn("back", "Step back", "⏮")}${play}${pbBtn("fwd", "Step forward", "⏭")}${pbBtn("menu", "More playback options", "⋯", ` aria-expanded="${!!o.menu}" aria-controls="pb-menu"`)}${pbBtn("help", "Keys", "Keys", ` aria-expanded="${!!o.help}"`)}${chip}${menu}</div>`;
}

/**
 * The chapter notice in the panel: persistent and focusable (never a toast), the chapter's card (a release's tag, or the
 * summary's item, a flag or an entity, with its commit and Show me), ▶ Continue and Explore here. o { href(focus, { only, sel }) }.
 */
export function pbNotice(ch, o) {
  let card;
  if (ch.kind === "release") card = `<p class="pb-card">Release <strong>${esc(ch.name)}</strong>: ${esc(ch.words)}</p>`;
  else if (ch.kind === "entity") {
    const e = ch.item;
    card = `<p class="pb-card"><span class="hs-cls">${esc(e.class)}</span> <span class="hs-story">${esc(e.story)}</span></p><p class="meta">${esc(ch.words)} · ${esc(hsMark(e.commit.attribution))}</p><a class="hs-show" href="${esc(o.href(e.key, { only: null, sel: e.key }))}">Show me</a>`;
  } else {
    const f = ch.item;
    const s = hsShowOf(f.subjects, f.family);
    card = `<p class="pb-card"><span class="hs-rank">#${f.rank}</span> <span class="hs-cls">${esc(f.class)}</span> <span class="hs-story">${esc(f.story)}</span></p><p class="meta">${esc(ch.words)} · ${esc(hsMark(f.commit.attribution))}</p><a class="hs-show" href="${esc(o.href(s.focus, { only: s.only, sel: s.sel }))}">Show me</a>`;
  }
  return `<section id="pb-notice" class="pb-notice" tabindex="-1" aria-labelledby="pb-notice-h"><h4 id="pb-notice-h">Paused at a chapter</h4>${card}<p class="pb-acts"><button type="button" class="btn" data-pb="continue">▶ Continue</button> <button type="button" class="btn" data-pb="explore">Explore here</button></p></section>`;
}

/** The keys as a list (? Help): the transport's table and the tree's words. */
export const pbHelp = (tree) => `<section id="pb-help" class="pb-help" aria-label="Keys"><ul class="plain">${[...PB_KEYS.map((r) => r.words), ...tree].map((w) => `<li>${esc(w)}</li>`).join("")}</ul></section>`;
