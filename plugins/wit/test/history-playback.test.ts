// History's transport (ARCH-28, UX-26, UX-27; web/src/history/playback.js): the step unit and speed, play either way
// (the same frames, reversed), a tick that takes at most one step a step and never more than 3 pulses a second (a
// seeded property test), buffering on a frame not loaded, chapters (ranked, kept apart) and the pause on one, steps by
// hand, the files a step touched, the motion table, the keys table (its targets and its collisions on US, UK and DE
// layouts), and the transport's and the notice's markup.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  motionOf, pbAuto, pbBar, pbChapters, pbChoose, pbHelp, pbInterval, pbKeyOf, pbMotionStyle, pbMult, pbNotice, pbPause, pbPlay, pbRankOf, pbSeconds, pbStep, pbTarget, pbTick, pbTouched, pbWords,
  PB_CHAPTERS, PB_GAP_S, PB_IDLE, PB_KEYS, PB_MOTION, PB_RANK, PB_SPEEDS, PB_STEP_MS, PB_UNITS,
} from "../web/src/history/playback.js";
import { HX_KEY_TABLE } from "../web/src/history/gestures.js";

type St = { playing: boolean; dir: number; speed: number; unit: string; chapters: boolean; col: number | null; acc: number; buffering: boolean; notice: any };
/** A range (A, B] over columns: A = 2, B = 12, tags at 5 and 9. */
const pc = (more: Record<string, unknown> = {}) => ({ a: 2, b: 12, at: 12, tags: [5, 9], chapters: [] as { col: number }[], loaded: (_: number) => true, ...more });
const playing = (more: Partial<St> = {}): St => ({ ...(PB_IDLE as St), playing: true, col: 3, ...more });

// @req ARCH-28
test("speed and unit: 1× steps every 500 ms; 2× and 4× move two or four units a step, never faster; 0.5× steps every second; auto sizes the range to about 80 steps", () => {
  assert.equal(PB_STEP_MS, 500);
  assert.deepEqual(PB_SPEEDS, [0.5, 1, 2, 4]);
  assert.deepEqual(PB_UNITS, ["auto", "commit", "release"]);
  assert.deepEqual(PB_SPEEDS.map(pbInterval), [1000, 500, 500, 500]);
  assert.deepEqual(PB_SPEEDS.map(pbMult), [1, 1, 2, 4]);
  assert.deepEqual([pbAuto(0, 10), pbAuto(0, 80), pbAuto(0, 81), pbAuto(0, 800)], [1, 1, 2, 10]);
});

// @req ARCH-28
test("a step's target: a commit, auto's columns or the next release, times the speed's units, kept within (A, B]", () => {
  const c = pc();
  assert.deepEqual([pbTarget(3, 1, "commit", 1, c), pbTarget(3, -1, "commit", 1, c), pbTarget(3, -1, "commit", 4, c), pbTarget(11, 1, "commit", 2, c)], [4, 3, 3, 12]);
  assert.deepEqual([pbTarget(3, 1, "release", 1, c), pbTarget(3, 1, "release", 2, c), pbTarget(9, 1, "release", 1, c), pbTarget(9, -1, "release", 1, c), pbTarget(5, -1, "release", 1, c)], [5, 9, 12, 5, 3]);
  assert.deepEqual([pbTarget(3, -1, "release", 1, c), pbTarget(12, 1, "release", 1, c)], [3, 12], "no tag beyond an end: the end");
  const long = pc({ a: 0, b: 400 });
  assert.equal(pbTarget(1, 1, "auto", 1, long), 6, "auto: 400 commits in 80 steps of 5");
  assert.equal(pbTarget(1, 1, "auto", 2, long), 11);
});

// @req ARCH-28
test("how long the range plays, and the menu's words: auto at 1× is about 40 s on a long range; 2× halves it; 0.5× doubles it", () => {
  const long = pc({ a: 0, b: 800 });
  assert.equal(pbSeconds(PB_IDLE, long), 40);
  assert.equal(pbWords(PB_IDLE, long), "Plays in ~40 s");
  assert.equal(pbSeconds({ ...PB_IDLE, speed: 2 }, long), 20);
  assert.equal(pbSeconds({ ...PB_IDLE, speed: 0.5 }, long), 80);
  assert.equal(pbSeconds({ ...PB_IDLE, unit: "release" }, pc()), 1.5, "release: to 5, to 9, to B");
  assert.equal(pbWords({ ...PB_IDLE, unit: "release" }, pc({ tags: [] })), "Plays in ~1 s", "never ~0 s");
});

// @req ARCH-28
test("play: from the playhead, from the start when it is at the end; the same way again doubles the speed up to 4×; the other way keeps it; pause stops", () => {
  const c = pc({ at: 6 });
  const p = pbPlay(PB_IDLE, 1, c);
  assert.deepEqual([p.playing, p.dir, p.col, p.speed], [true, 1, 6, 1]);
  assert.equal(pbPlay(PB_IDLE, 1, pc({ at: 12 })).col, 3, "at B, forward starts again at A + 1");
  assert.equal(pbPlay(PB_IDLE, -1, pc({ at: 3 })).col, 12, "at A + 1, backwards starts again at B");
  assert.equal(pbPlay(PB_IDLE, -1, c).col, 6);
  assert.deepEqual([2, 3, 4].map((n) => Array.from({ length: n }).reduce<St>((s) => pbPlay(s, 1, c) as St, PB_IDLE as St).speed), [2, 4, 4]);
  const back = pbPlay(pbPlay(p, 1, c), -1, c);
  assert.deepEqual([back.dir, back.speed, back.col], [-1, 2, 6], "the other way: the speed kept, from where it is");
  assert.deepEqual(pbPause(back), { ...back, playing: false, acc: 0, buffering: false });
  assert.equal(pbPlay({ ...PB_IDLE, notice: { col: 4 } } as St, 1, c).notice, null, "playing on clears the chapter notice");
});

// @req ARCH-28
test("a tick: time builds to one step; a long one (a hidden page) still takes one step; play ends at either end; nothing happens paused", () => {
  const c = pc();
  assert.equal(pbTick(PB_IDLE, 10_000, c), PB_IDLE);
  const half = pbTick(playing(), 200, c);
  assert.deepEqual([half.col, half.acc], [3, 200]);
  const one = pbTick(half, 300, c);
  assert.deepEqual([one.col, one.acc, one.playing], [4, 0, true]);
  assert.deepEqual([pbTick(playing(), 10_000, c).col, pbTick(playing(), -5, c).acc], [4, 0], "clamped to one step; never back in time");
  const end = pbTick(playing({ col: 11 }), 500, c);
  assert.deepEqual([end.col, end.playing], [12, false]);
  const start = pbTick(playing({ col: 4, dir: -1 }), 500, c);
  assert.deepEqual([start.col, start.playing], [3, false]);
  assert.equal(pbTick(playing({ speed: 2 }), 500, c).col, 5, "2×: two commits a step");
  assert.equal(pbTick(playing({ speed: 0.5 }), 500, c).col, 3, "0.5×: a step a second");
  assert.equal(pbTick(playing({ speed: 0.5, acc: 500 }), 500, c).col, 4);
});

// @req ARCH-28
test("buffering: a tick never moves onto a frame not loaded; it holds, says buffering, and takes the step on the next tick once the frame is there (no more time needed)", () => {
  const loaded = new Set([3]);
  const c = pc({ loaded: (col: number) => loaded.has(col) });
  const held = pbTick(playing(), 500, c);
  assert.deepEqual([held.col, held.buffering, held.acc], [3, true, 500]);
  assert.deepEqual([pbTick(held, 500, c).col, pbTick(held, 500, c).buffering], [3, true], "still not loaded");
  loaded.add(4);
  const on = pbTick(held, 0, c);
  assert.deepEqual([on.col, on.buffering, on.acc], [4, false, 0]);
});

// @req ARCH-28 UX-27
test("playing backwards shows exactly the frames of playing forwards, reversed, at every unit and speed (the steps are on a grid from A)", () => {
  const c = pc({ a: 0, b: 170, tags: [17, 40, 41, 99, 150] });
  const run = (st: St) => {
    const seen = [st.col];
    for (let s = st; s.playing; ) {
      s = pbTick(s, 1000, c) as St;
      seen.push(s.col);
    }
    return seen;
  };
  for (const unit of PB_UNITS) {
    for (const speed of PB_SPEEDS) {
      const fwd = run(playing({ unit, speed, col: 1 }));
      const back = run(playing({ unit, speed, col: 170, dir: -1 }));
      assert.deepEqual([fwd[0], fwd.at(-1)], [1, 170], `${unit} ${speed}×: A + 1 to B`);
      assert.deepEqual(back, [...fwd].reverse(), `${unit} ${speed}×`);
    }
  }
  assert.equal(run(playing({ unit: "commit", col: 1 })).length, 170, "commit by commit: every commit in (A, B]");
  assert.deepEqual(run(playing({ unit: "release", speed: 2, col: 1 })), [1, 40, 99, 170], "release at 2×: every second tag");
});

/** A seeded generator (mulberry32): the same runs each time. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// @req ARCH-28 UX-27
test("never more than 3 pulses in any 1 s window: for any element, speed and step unit, J and L doubling included, over seeded runs of uneven ticks", () => {
  const c = pc({ a: 0, b: 5000, tags: Array.from({ length: 60 }, (_, i) => 40 + i * 80) });
  for (let seed = 1; seed <= 200; seed++) {
    const r = rng(seed);
    let st = playing({ col: 1, unit: PB_UNITS[Math.floor(r() * 3)]!, speed: PB_SPEEDS[Math.floor(r() * 4)]! }) as St;
    let now = 0;
    const steps: number[] = [];
    for (let i = 0; i < 400 && st.playing; i++) {
      const dt = Math.floor(r() * 900);
      now += dt;
      // Now and then a J or L press (doubling, or turning), which never restarts the step's clock early.
      if (r() < 0.05) st = pbPlay(st, r() < 0.5 ? 1 : -1, c) as St;
      const next = pbTick(st, dt, c) as St;
      if (next.col !== st.col) steps.push(now);
      st = next.playing ? next : (pbPlay(next, -next.dir, c) as St);
    }
    // Every element a step touches pulses once: the worst element is touched on every step.
    for (const t of steps) assert.ok(steps.filter((u) => u >= t && u < t + 1000).length <= 3, `seed ${seed}: more than 3 pulses in the second from ${t} ms`);
  }
});

const ch = (col: number, rank: number, title = `c${col}`) => ({ col, rank, title });

// @req ARCH-28
test("chapters: ranked (a release, a new cycle or layer break, a new endpoint or table, any other flag), kept at least 8 s of play apart (a quarter of the play time in a short range), at most 8, in column order, B never one", () => {
  assert.deepEqual(PB_RANK, { release: 1, structure: 2, surface: 3, flag: 4 });
  assert.deepEqual([PB_GAP_S, PB_CHAPTERS], [8, 8]);
  // The releases seed's v2.11 (c11 → c21) as columns 0..10: the cycle at c13, events at c14, c15, c18 and c19, tags at c17 and c21 (B).
  const v211 = [ch(2, 2), ch(3, 4), ch(4, 4), ch(6, 1), ch(7, 4), ch(8, 4), ch(10, 1)];
  assert.deepEqual(pbChapters(v211, { a: 0, b: 10, secs: 5 }).map((c) => c.col), [2, 6], "the cycle at c13 first, then the v2.11.0 tag; B is the end");
  // A long range that plays in 40 s: 8 s is 160 commits.
  const long = [ch(100, 4), ch(150, 1), ch(200, 2), ch(330, 4), ch(400, 1), ch(799, 4), ch(800, 1)];
  assert.deepEqual(pbChapters(long, { a: 0, b: 800, secs: 40 }).map((c) => c.col), [150, 400, 799]);
  const many = Array.from({ length: 40 }, (_, i) => ch(1 + i * 200, 1));
  assert.equal(pbChapters(many, { a: 0, b: 8000, secs: 4000 }).length, 8, "commit by commit it plays long enough for more: the top 8");
  assert.deepEqual(pbChapters([ch(0, 1), ch(5, 1)], { a: 0, b: 10, secs: 5 }).map((c) => c.col), [5], "A itself is outside (A, B)");
});

// @req ARCH-28
test("a summary item as a chapter: a new cycle or coupling (layer break) ranks 2, any other new, worse or reintroduced flag 4; a carried or fixed one, or one whose blame is pending, is none", () => {
  const f = (more: Record<string, unknown>) => ({ class: "introduced", family: "tdd", blame: "exact", commit: { sha: "a" }, ...more });
  assert.deepEqual(
    [f({ family: "cycles" }), f({ family: "coupling", class: "reintroduced" }), f({}), f({ class: "worse", family: "complexity" }), f({ class: "carried" }), f({ class: "fixed" }), f({ blame: "pending" }), f({ commit: null })].map(pbRankOf),
    [2, 2, 4, 4, null, null, null, null],
  );
});

// @req ARCH-28 UX-24
test("a chapter on the way pauses play there with its notice (chapters on), forwards or backwards, even when the step would pass it; with chapters off it is passed; continuing doesn't stop on it again", () => {
  const c = pc({ chapters: [{ col: 6, title: "x" }, { col: 8, title: "y" }] });
  const stop = pbTick(playing({ col: 5, speed: 4 }), 500, c);
  assert.deepEqual([stop.col, stop.playing, stop.notice?.title], [6, false, "x"]);
  const again = pbTick(pbPlay(stop, 1, c), 500, c);
  assert.deepEqual([again.col, again.playing, again.notice], [7, true, null]);
  const back = pbTick(playing({ col: 10, dir: -1, speed: 4 }), 500, c);
  assert.deepEqual([back.col, back.notice?.title], [8, "y"], "backwards: the nearest one first");
  assert.equal(pbTick(playing({ col: 5, chapters: false }), 500, c).notice, null);
  const unloaded = pbTick(playing({ col: 5 }), 500, { ...c, loaded: (x: number) => x !== 6 });
  assert.deepEqual([unloaded.col, unloaded.buffering, unloaded.notice], [5, true, null], "a chapter not loaded yet: buffering first");
});

// @req ARCH-28
test("steps by hand: paused, a commit back or forward, or to the previous or next tag or chapter, within (A, B]", () => {
  const c = pc({ at: 6, chapters: [{ col: 7 }] });
  const s = pbStep(playing({ col: 6, notice: { col: 6 } }), 1, c);
  assert.deepEqual([s.col, s.playing, s.notice], [7, false, null]);
  assert.deepEqual([pbStep(PB_IDLE, -1, c).col, pbStep(PB_IDLE, 1, pc({ at: 12 })).col, pbStep(PB_IDLE, -1, pc({ at: 3 })).col], [5, 12, 3]);
  assert.deepEqual([pbStep(PB_IDLE, 1, c, "mark").col, pbStep(PB_IDLE, -1, c, "mark").col, pbStep({ ...PB_IDLE, col: 7 } as St, 1, c, "mark").col, pbStep({ ...PB_IDLE, col: 9 } as St, 1, c, "mark").col], [7, 5, 9, 12]);
});

// @req ARCH-28
test("the files a step touched: those whose change, flags or fixes differ between two consecutive frames; none without a frame before", () => {
  const before = { changes: [{ path: "a.ts", change: "modified" }], flags: [{ fid: "f1", class: "introduced", subjects: ["a.ts", "b.ts"] }], fixed: [] };
  const after = { changes: [{ path: "a.ts", change: "modified" }, { path: "c.ts", change: "added" }], flags: [{ fid: "f1", class: "worse", subjects: ["a.ts", "b.ts"] }], fixed: [{ fid: "f2", subjects: ["d.ts"] }] };
  assert.deepEqual(pbTouched(before, after), ["a.ts", "b.ts", "c.ts", "d.ts"]);
  assert.deepEqual(pbTouched(after, after), []);
  assert.deepEqual([pbTouched(null, after), pbTouched(before, undefined)], [[], []]);
  assert.deepEqual(pbTouched({}, { changes: [{ path: "z.ts", change: "later" }] }), ["z.ts"]);
});

// @req UX-27
test("motion: one table of the stage's transitions with their durations, each a 0 ms cut under reduced motion; every transition or animation the stage's CSS has reads its duration from the table", () => {
  assert.deepEqual(motionOf(false), PB_MOTION);
  assert.ok(Object.values(PB_MOTION).every((ms) => ms > 0));
  assert.deepEqual(Object.values(motionOf(true)), Object.keys(PB_MOTION).map(() => 0));
  assert.equal(pbMotionStyle(false), "--m-pulse:600ms;--m-playhead:150ms");
  assert.equal(pbMotionStyle(true), "--m-pulse:0ms;--m-playhead:0ms");
  // The stage's rules (the Map, the strip, the transport): each transition or animation names one of the table's durations, and each of the table's is used.
  const css = [...readFileSync(join(import.meta.dirname, "../web/src/shell.html"), "utf8").matchAll(/<style[^>]*>([^]*?)<\/style>/g)].map((m) => m[1]).join("\n");
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, sel]) => /(^|[\s,>.#])(hx-|tl-|pb-|code-stage)/.test(sel!.trim()) || /#code-stage|\.hx-|\.tl-|\.pb/.test(sel!));
  const moving = rules.filter(([, , body]) => /(^|;)\s*(transition|animation)\s*:/.test(body!));
  assert.ok(moving.length >= Object.keys(PB_MOTION).length, "the stage has its transitions");
  const used = new Set<string>();
  for (const [, sel, body] of moving) {
    const m = [...body!.matchAll(/var\(--m-(\w+)\)/g)].map((x) => x[1]!);
    assert.ok(m.length && m.every((k) => k in PB_MOTION), `${sel!.trim()} reads its duration from the motion table`);
    m.forEach((k) => used.add(k));
  }
  assert.deepEqual([...used].sort(), Object.keys(PB_MOTION).sort(), "every entry is a transition the stage has");
});

/** A key event on a target. */
const key = (k: string, target: Record<string, unknown> = { getAttribute: (a: string) => (a === "role" ? "tree" : null) }, more: Record<string, unknown> = {}) => ({ key: k, target, metaKey: false, ctrlKey: false, altKey: false, isComposing: false, ...more });

// @req UX-26
test("the transport's keys: only on the map container (role=tree) or the stage's canvas, never with ⌘, Ctrl or Alt or while composing; letters either case; the table names a button for each", () => {
  assert.deepEqual(["j", "J", "k", "L", " ", ",", ".", "[", "]", "a", "B", "i", "t", "?"].map((k) => pbKeyOf(key(k))), ["rev", "rev", "pause", "play", "toggle", "back", "fwd", "prev", "next", "setA", "setB", "inspect", "table", "help"]);
  assert.equal(pbKeyOf(key("x")), null);
  assert.equal(pbKeyOf(key("Enter")), null, "the tree's own keys are the tree's");
  assert.equal(pbKeyOf(key("l", { tagName: "CANVAS", getAttribute: () => null })), "play");
  for (const target of [{ tagName: "INPUT", getAttribute: () => null }, { tagName: "BUTTON", getAttribute: () => null }, { getAttribute: (a: string) => (a === "role" ? "slider" : null) }, null]) assert.equal(pbKeyOf(key("l", target as any)), null);
  for (const m of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }, { isComposing: true }]) assert.equal(pbKeyOf(key("l", undefined, m)), null);
  assert.ok(PB_KEYS.every((r) => r.button && r.words && r.keys.length));
});

/** Each layout's physical keys that bindings use: what e.key each gives plain, with Shift and (DE) with AltGr. */
const LAYOUTS: Record<string, Record<string, string[]>> = (() => {
  const letters = Object.fromEntries([..."abeijklqt"].map((c) => [`Key${c.toUpperCase()}`, [c, c.toUpperCase()]]));
  const arrows = Object.fromEntries(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "Enter", "Backspace"].map((k) => [k, [k, k]]));
  const us = { ...letters, ...arrows, Space: [" ", " "], Comma: [",", "<"], Period: [".", ">"], BracketLeft: ["[", "{"], BracketRight: ["]", "}"], Equal: ["=", "+"], Minus: ["-", "_"], Slash: ["/", "?"], Digit3: ["3", "#"] };
  return {
    US: us,
    UK: { ...us, Digit3: ["3", "£"] },
    DE: { ...letters, ...arrows, Space: [" ", " "], Comma: [",", ";"], Period: [".", ":"], Digit8: ["8", "(", "["], Digit9: ["9", ")", "]"], BracketRight: ["+", "*", "~"], Slash: ["-", "_"], Minus: ["ß", "?", "\\"], Digit0: ["0", "=", "}"], Digit3: ["3", "§"] },
  };
})();

// @req UX-26
test("the keys table's collision test: the transport's and the tree's bindings never claim one e.key twice, and on US, UK and DE layouts no physical key gives two different actions with or without Shift; every binding can be typed on each", () => {
  const acts = new Map<string, string>();
  const claim = (k: string, act: string) => {
    for (const v of k.length === 1 ? new Set([k.toLowerCase(), k.toUpperCase()]) : [k]) {
      assert.ok(!acts.has(v) || acts.get(v) === act, `${JSON.stringify(v)} is both ${acts.get(v)} and ${act}`);
      acts.set(v, act);
    }
  };
  for (const r of PB_KEYS) for (const k of r.keys) claim(k, `pb:${r.act}`);
  for (const r of HX_KEY_TABLE) for (const [k, a] of Object.entries(r.keys)) claim(k, `tree:${a}`);
  // + and = both zoom in: one action, so their shared US key is no collision.
  assert.equal(acts.get("+"), acts.get("="));
  for (const [name, layout] of Object.entries(LAYOUTS)) {
    const typed = new Set(Object.values(layout).flat());
    for (const k of acts.keys()) if (!(k.length === 1 && k !== k.toLowerCase())) assert.ok(typed.has(k), `${name}: ${JSON.stringify(k)} can be typed`);
    for (const [code, levels] of Object.entries(layout)) {
      const on = new Set(levels.map((v) => acts.get(v)).filter(Boolean));
      assert.ok(on.size <= 1, `${name} ${code}: ${[...on].join(" and ")}`);
    }
  }
});

const PC = pc({ a: 0, b: 800 });

// @req ARCH-28
test("the transport row: real buttons (step back, Play or Pause, step forward, ⋯), its menu (play backwards, speed, step by, pause at chapters, how long it plays) open only when asked, a chip for a chapter notice", () => {
  const shut = pbBar(PB_IDLE, PC);
  assert.match(shut, /^<div class="pb" role="group" aria-label="Transport">/);
  assert.deepEqual([...shut.matchAll(/data-pb="(\w+)" aria-label="([^"]+)"/g)].map((m) => [m[1], m[2]]), [["back", "Step back"], ["play", "Play"], ["fwd", "Step forward"], ["menu", "More playback options"], ["help", "Keys"]]);
  assert.match(shut, /aria-expanded="false" aria-controls="pb-menu"/);
  assert.match(shut, /<div id="pb-menu" class="pb-menu" hidden><\/div>/);
  assert.ok(!shut.includes("pb-chip"));
  const open = pbBar({ ...PB_IDLE, playing: true, speed: 2, unit: "release", chapters: false, notice: { title: "v2.11.0" } }, PC, { menu: true });
  assert.match(open, /data-pb="pause" aria-label="Pause">❚❚/);
  assert.match(open, /aria-expanded="true"/);
  assert.match(open, /data-pb="rev" aria-label="Play backwards">◀ Play backwards/);
  assert.deepEqual([...open.matchAll(/data-pb-speed="([\d.]+)" aria-pressed="(\w+)">([^<]+)/g)].map((m) => [m[1], m[2], m[3]]), [["0.5", "false", "0.5×"], ["1", "false", "1×"], ["2", "true", "2×"], ["4", "false", "4×"]]);
  assert.deepEqual([...open.matchAll(/data-pb-unit="(\w+)" aria-pressed="(\w+)">(\w+)/g)].map((m) => [m[1], m[2], m[3]]), [["auto", "false", "Auto"], ["commit", "false", "Commit"], ["release", "true", "Release"]]);
  assert.match(open, /data-pb="chapters" aria-pressed="false">Pause at chapters/);
  assert.match(open, /<p class="meta pb-len">Plays in ~1 s<\/p>/, "two steps of release at 2×");
  assert.match(open, /<button type="button" class="pb-b pb-chip" data-pb="inspect">Chapter: v2\.11\.0<\/button>/);
});

// @req UX-26
test("each key's visible button is there: every keys-table row that names a transport control (control) has a button by that name in the row or its menu, and ? has Keys, which says whether the list is open", () => {
  const idle = pbBar(PB_IDLE, PC, { menu: true });
  const playing = pbBar({ ...PB_IDLE, playing: true, col: 5 }, PC, { menu: true });
  const named = PB_KEYS.filter((r) => r.control);
  assert.deepEqual(named.map((r) => r.act), ["rev", "pause", "play", "toggle", "back", "fwd", "prev", "next", "help"]);
  for (const r of named) assert.ok([idle, playing].some((h) => h.includes(`aria-label="${r.control}"`) || h.includes(`>${r.control}</button>`)), `${r.act}: ${r.control}`);
  assert.match(idle, /<button type="button" class="pb-b" data-pb="help" aria-label="Keys" aria-expanded="false">Keys<\/button>/);
  assert.match(pbBar(PB_IDLE, PC, { help: true }), /data-pb="help" aria-label="Keys" aria-expanded="true">Keys/);
});

// @req ARCH-28 UX-24 ARCH-38
test("the chapter notice: persistent and focusable, the release's tag or the summary item's (a flag's or, 2.14, an entity's) card with its commit, AI mark and Show me, then ▶ Continue and Explore here; text escaped", () => {
  const href = (focus: string | null, to: { only?: string | null; sel?: string | null }) => `#code?focus=${focus}&only=${to.only}&sel=${to.sel}`;
  const rel = pbNotice({ kind: "release", name: "v2.11.0", words: "abc1234 'feat: <b>' 3 Mar 2026" }, { href });
  assert.match(rel, /^<section id="pb-notice" class="pb-notice" tabindex="-1" aria-labelledby="pb-notice-h"><h4 id="pb-notice-h">Paused at a chapter<\/h4>/);
  assert.match(rel, /Release <strong>v2\.11\.0<\/strong>: abc1234 'feat: &lt;b&gt;' 3 Mar 2026/);
  assert.match(rel, /data-pb="continue">▶ Continue<\/button> <button type="button" class="btn" data-pb="explore">Explore here<\/button>/);
  const item = { rank: 1, class: "introduced", story: "a cycle between src/b/i.ts and src/b/t.ts", family: "cycles", subjects: ["src/b/i.ts", "src/b/t.ts"], commit: { sha: "c13", attribution: { label: "no AI mark", basis: null } } };
  const flag = pbNotice({ kind: "flag", item, words: "c13abcd 'feat: tax' 1 Mar 2026" }, { href });
  assert.match(flag, /<span class="hs-rank">#1<\/span> <span class="hs-cls">introduced<\/span> <span class="hs-story">a cycle between src\/b\/i\.ts and src\/b\/t\.ts<\/span>/);
  assert.match(flag, /c13abcd 'feat: tax' 1 Mar 2026 · no AI mark/);
  assert.match(flag, /<a class="hs-show" href="#code\?focus=src\/b&amp;only=cycles&amp;sel=src\/b\/i\.ts">Show me<\/a>/);
  // A new endpoint or table (2.14): its class and story, its commit and mark, and Show me on its key.
  const e = { key: "api:POST /invoices", class: "added", story: "endpoint POST /invoices added in c13abcd (code and <OpenAPI>)", commit: { sha: "c13", attribution: { label: "AI (Claude Code)", basis: "trailer" } } };
  const entity = pbNotice({ kind: "entity", item: e, words: "c13abcd 'feat: create' 1 Mar 2026" }, { href });
  assert.match(entity, /<p class="pb-card"><span class="hs-cls">added<\/span> <span class="hs-story">endpoint POST \/invoices added in c13abcd \(code and &lt;OpenAPI&gt;\)<\/span><\/p>/);
  assert.match(entity, /c13abcd 'feat: create' 1 Mar 2026 · AI \(Claude Code\) \(trailer\)/);
  assert.match(entity, /<a class="hs-show" href="#code\?focus=api:POST \/invoices&amp;only=null&amp;sel=api:POST \/invoices">Show me<\/a>/);
});

// @req UX-26
test("? lists the keys: the transport's table, then the tree's words", () => {
  const html = pbHelp(["Up and Down move"]);
  assert.match(html, /^<section id="pb-help" class="pb-help" aria-label="Keys"><ul class="plain"><li>J plays backwards, again faster<\/li>/);
  assert.match(html, /<li>\? lists these keys<\/li><li>Up and Down move<\/li><\/ul><\/section>$/);
});

// @req ARCH-28
test("the ⋯ menu's choices: a Speed or Step by button sets that in the transport's state, and play then steps by it (Release: tag to tag, then B); any other button is an act, not a choice", () => {
  const st = pbChoose(PB_IDLE, { pbUnit: "release" }) as St;
  assert.equal(st.unit, "release");
  const c = pc();
  let t = pbPlay({ ...st, col: 3 }, 1, c) as St;
  const seen: number[] = [];
  for (let i = 0; i < 4 && t.playing; i++) { t = pbTick(t, PB_STEP_MS, c) as St; seen.push(t.col!); }
  assert.deepEqual(seen, [5, 9, 12], "tag to tag, then B");
  assert.equal((pbChoose(PB_IDLE, { pbSpeed: "2" }) as St).speed, 2);
  assert.equal(pbChoose(PB_IDLE, { pb: "play" }), null, "an act");
  // The menu's own buttons carry what pbChoose reads.
  const menu = pbBar(st, c, { menu: true });
  assert.match(menu, /data-pb-unit="release" aria-pressed="true"/);
});
