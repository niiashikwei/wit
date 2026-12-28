// Samsara's wheel turn as samsara.spec records it, frame by frame, and what is wrong with one (UX-6): checked in
// Node by test/e2e-tooling.test.ts.
//
// Its tolerance. turnProblems cannot tell these from a smooth turn, by design:
// - a start within 12° of where the wheel stood;
// - a step between two frames on a running clock of up to 15°, or, if more, what the ease at its steepest covers with
//   half again (a frame read against when it was drawn, the angle's rounding) in the time the turn had: the time
//   between the frames, or its clock's advance between them if longer, its clock on the second frame taken as at most
//   what it may read there, and as SAM_TURN_MS where the turn has ended (elapsed);
// - any step of 0.5° or less (STILL_DEG), at any point, back or with no turn playing too: the angle's rounding;
// - a clock first read up to CLOCK_SLACK_MS (100 ms) past the time since the frame before it, and on the recording's
//   first frame whatever it reads (there is no frame before to judge it by);
// - a clock up to RUN_SLACK_MS (50 ms) ahead of its pace on the document timeline once read playing on its node, or up
//   to CLOCK_SLACK_MS behind it;
// - any clock, and so a re-render's (each new node starts its pace again: after a late start the page rightly sets it
//   ahead of the old clock), up to CLOCK_SLACK_MS past the longer of the time since the frame before the turn was first
//   seen and its first read clock plus the time since that read: up to twice CLOCK_SLACK_MS past the time since that
//   frame, as the first read may itself be CLOCK_SLACK_MS past it, and with no frame before (first seen on the
//   recording's first frame) only CLOCK_SLACK_MS past its first read clock plus the time since;
// - a ring's centre drawn up to 1 px (CENTRE_PX) from the wheel's;
// - whatever the browser does on its own: a clock it holds pending for as long as it likes, stale reads of the clock
//   and the timeline together, frames it skips.
// It judges the ring it is given, and the other ring only as at rest with no turn on it.
// A product change within these bounds may pass the smooth-turn specs, and is caught, if at all, by the rest of the
// suite (the re-render clocks within them fail paradigm-samsara.test.ts, which pins a new node's clock to the time
// since the turn began). That is accepted because no change to the turn code tried gets through the whole suite: the
// turn code (samMount, the constants it plays with, SAM_TURN_MS and SAM_EASE, and the rings' CSS, SAM_CSS, in
// samsara.js) was mutated 51 ways, 48 in samMount (no animation, its duration, ease, delay, fill and rate, finish,
// cancel and commitStyles, the re-render clock restarted, ahead or behind, the wrong start, part or direction, reduced
// motion, the drag's release) and 3 to the constants (SAM_TURN_MS 450 and 1,800 ms, SAM_EASE linear), and 3 more
// after slice 5's sixth review (the clock set 250 ms ahead and both rings turned, in samMount; the pivot lost, the
// rings' transform-origin in SAM_CSS), and every mutant fails samsara.spec's smooth-turn tests or a unit test
// (docs/releases/2.15.md, after slice 5's fifth and sixth reviews).
import { SAM_EASE, SAM_TURN_MS } from "../../web/src/paradigms/samsara.js";

/** A turn's timing: its animation's duration, easing and delay as getTiming() gives them, and its playbackRate. */
export type Timing = { duration: number; easing: string; playbackRate: number; delay: number };

/**
 * A recorded frame: when (ms from the recording's start), on the page's clock and on the document timeline (`tl`, the
 * base of a turn's clock: a main thread that reads the clock stale reads it stale too; `t` when not recorded), the shown wheel's view, the angle of the whole wheel and of
 * its rim, whether its node is new (a re-render), and for the turn playing on the wheel and on its rim: its clock
 * (currentTime, ms), its timing and whether the browser has yet to start it (pending, its clock held), null and false
 * when none plays or is paused (a paused turn's clock is read too), and once it plays no more on that node, whether it finished (not cancelled);
 * and how far (px) each ring draws the wheel's centre from where the wheel itself draws it (`rotOff`, `rimOff`: 0 for
 * a ring turned about that centre, as its CSS transform-origin says).
 */
export type Frame = {
  t: number; tl?: number; v: string | null; rot: number; rim: number; swap: boolean;
  rotAt?: number | null; rimAt?: number | null; rotTiming?: Timing | null; rimTiming?: Timing | null; rotDone?: boolean; rimDone?: boolean;
  rotPending?: boolean; rimPending?: boolean; rotOff?: number | null; rimOff?: number | null;
};
type Part = "rot" | "rim";

/**
 * The steepest a CSS cubic-bezier(x1, y1, x2, y2) eases, as a multiple of a linear ease's slope (dy/dx at its
 * steepest, sampled along the curve).
 */
export function easeMaxSlope(css: string): number {
  const [x1, y1, x2, y2] = css.match(/-?[\d.]+/g)!.map(Number) as [number, number, number, number];
  const d = (t: number, a: number, b: number) => 3 * ((1 - t) ** 2 * a + 2 * (1 - t) * t * (b - a) + t ** 2 * (1 - b));
  let most = 0;
  for (let i = 0; i <= 1000; i++) {
    const t = i / 1000;
    const dx = d(t, x1, x2);
    if (dx > 1e-9) most = Math.max(most, d(t, y1, y2) / dx);
  }
  return most;
}

/** The most a turn of `from`° can move in `dt` ms: never less than 15° (a frame's step), else its ease at its steepest, with half again for when a frame is read against when it was drawn. */
const turnReach = (from: number, dt: number) => Math.max(15, (1.5 * easeMaxSlope(SAM_EASE) * Math.abs(from) * dt) / SAM_TURN_MS);

/** How far a turn's clock may read ahead of the time since the turn can have started (a frame is read a little after its clock was set), and how far it may fall behind its pace once read playing. */
const CLOCK_SLACK_MS = 100;

/** How far a turn's clock may read ahead of its pace once read playing on its node, on the timeline (Chrome's reads keep to it within a millisecond). */
const RUN_SLACK_MS = 50;

/** A step of the angle this small is its rounding, not a move. */
const STILL_DEG = 0.5;

/** A ring's centre drawn this close to the wheel's (px) is its rounding: the ring turns about the wheel's centre. */
const CENTRE_PX = 1;

/** A CSS easing written one way: each number as a number, no spaces (Chrome reads `.65` back as `0.65`). */
const easing = (css: string) => css.replace(/-?[\d.]+/g, (n) => String(Number(n))).replace(/\s/g, "");

/** What is wrong with a turn's timing: anything but SAM_TURN_MS on SAM_EASE at its own speed from the start, which its steps are judged by. */
function timingProblems(tm: Timing | null | undefined) {
  const out: string[] = [];
  if (!tm || tm.duration !== SAM_TURN_MS || easing(tm.easing) !== easing(SAM_EASE)) out.push(`plays ${tm ? `${tm.duration} ms ${tm.easing}` : "with no timing read"}, not ${SAM_TURN_MS} ms ${SAM_EASE}`);
  if (tm && tm.playbackRate !== 1) out.push(`plays at rate ${tm.playbackRate}, not 1`);
  if (tm && tm.delay !== 0) out.push(`plays after a delay of ${tm.delay} ms, not at once`);
  return out;
}

/**
 * The time a turn had to move between two frames, never less than the frames' own time: on its own clock when the
 * first has it, from its clock `x` there to `y` on the second (the main thread may learn late that the compositor
 * started it, holding the start angle and then catching up; a clock gone back adds nothing), `y` never let read more
 * than `most`, the time the turn can have played by then, so a clock that skips ahead adds nothing.
 */
function elapsed(a: Frame, b: Frame, x: number | null | undefined, y: number, most: number) {
  const own = b.t - a.t;
  return x == null ? own : Math.max(own, Math.min(y, most) - x);
}

/** A turn's clock on a frame (`key` the wheel or its rim), and the document timeline's time the frame was read at. */
const clockAt = (f: Frame, key: Part) => f[`${key}At`];
const timelineAt = (f: Frame) => f.tl ?? f.t;

/**
 * A turn's clock on `on`, a view's frames out of the whole recording `fs`: whether a turn was seen playing, what is
 * wrong with its clock, the most it may read at each frame, and whether its whole time can have passed by a frame.
 *
 * Its clock may read at most the time since the turn can have started, with CLOCK_SLACK_MS: since the last frame
 * before it was first read, or its clock when first read plus the time since (a main thread blocked after the turn
 * started reads its clock held at the start); that first read itself, at most the time since the frame before it (a
 * turn that skips its start runs ahead), unless it is on the recording's first frame, where it is taken as given. Once read playing on a node (not pending: the browser has started it),
 * it runs at its playbackRate with the document timeline, from that first read and from the frame before: no more
 * than RUN_SLACK_MS ahead of that pace, nor CLOCK_SLACK_MS behind it (a clock frozen or paused mid-turn). A new node's
 * turn is set from the time since the turn began, so a re-render starts that pace again. The first frame that reads
 * ahead, and the first that reads behind, are reported.
 */
function clockOf(fs: Frame[], on: Frame[], key: Part) {
  const at = (f: Frame) => clockAt(f, key);
  const first = on.find((f) => at(f) != null);
  const before = first && fs[fs.indexOf(first) - 1];
  const most = (f: Frame) => (first ? CLOCK_SLACK_MS + Math.max(at(first)! + f.t - first.t, before ? f.t - before.t : -Infinity) : Infinity);
  // The most the clock of a turn read playing on this node can stand at, at each frame, at its pace on the timeline
  // from the first frame read playing and from the frame before (Infinity until it is read playing), and the most it
  // may read.
  const ran: number[] = [];
  const lim: number[] = [];
  let run: Frame | undefined;
  let [ahead, behind] = ["", ""];
  on.forEach((f, n) => {
    const x = at(f);
    if (f.swap && x != null) run = undefined;
    const rate = run?.[`${key}Timing`]?.playbackRate ?? 1;
    const pace = run ? at(run)! + (timelineAt(f) - timelineAt(run)) * rate : Infinity;
    ran.push(run ? Math.min(pace, at(on[n - 1]!)! + (timelineAt(f) - timelineAt(on[n - 1]!)) * rate) : Infinity);
    lim.push(Math.min(most(f), ran[n]! + RUN_SLACK_MS, f === first && before ? CLOCK_SLACK_MS + f.t - before.t : Infinity));
    if (x != null && !ahead && x > lim[n]!) ahead = `clock runs ahead: ${x} ms at ${f.t} ms, past the ${Math.round(lim[n]!)} ms the turn can have played`;
    if (x != null && run && !behind && pace - x > CLOCK_SLACK_MS) behind = `clock falls behind: ${x} ms at ${f.t} ms, ${Math.round(pace - x)} ms behind the time since it was read playing`;
    if (x == null || f[`${key}Pending`]) run = undefined;
    else run ??= f;
  });
  return {
    seen: !!first,
    problems: [ahead, behind].filter((m) => m),
    /** The most the clock may read at the view's `n`th frame. */
    limit: (n: number) => lim[n]!,
    /** Whether the turn's whole time can have passed by the view's `n`th frame, by both rules above. */
    couldHaveFinished: (n: number) => most(on[n]!) - CLOCK_SLACK_MS >= SAM_TURN_MS && ran[n]! + RUN_SLACK_MS >= SAM_TURN_MS,
  };
}

/**
 * What is wrong with a turn of `view`'s wheel (or its rim) that should start near `from` and ease to rest at 0: a far
 * start, no turn seen playing, a timing other than the turn's, a clock that runs ahead or falls behind (clockOf), the
 * other ring turned or with a turn on it (the rim turns with the wheel it sits in, but never on its own), a turn
 * about another point than the wheel's centre (the ring swings out of place), a step back (a replay), a move with no turn playing, a jump (a step its ease cannot make in the time between the two
 * frames, on its own clock when they have it, so a slow or late frame on a loaded machine or a software GPU is not
 * one; or any step at all where the turn stops playing before its whole time can have passed), or no rest.
 *
 * A turn ends when a frame has no clock after one with it. It ran to its clock's end only when it finished (not
 * cancelled) on the same node, or the node is new (the page plays nothing on a wheel drawn after the turn's time),
 * and its whole time can have passed by then; any other end is a snap whatever its step.
 */
export function turnProblems(fs: Frame[], view: string, from: number, key: Part = "rot") {
  const on = fs.filter((f) => f.v === view);
  const a = on.map((f) => f[key]);
  if (!a.length) return [`no frame of ${view}`];
  const out = new Set<string>();
  const at = (f: Frame) => clockAt(f, key);
  if (Math.abs(a[0]! - from) > 12) out.add(`starts at ${a[0]}°, not near ${from}°`);
  for (const f of on) if (at(f) != null) for (const p of timingProblems(f[`${key}Timing`])) out.add(p);
  const clock = clockOf(fs, on, key);
  if (!clock.seen && from !== 0) out.add(`no turn seen playing from ${from}°`);
  for (const m of clock.problems) out.add(m);
  // The other ring stays where it is, at rest, with no turn on it.
  const other: Part = key === "rot" ? "rim" : "rot";
  const name = { rot: "wheel", rim: "rim" }[other];
  const played = on.find((f) => clockAt(f, other) != null);
  if (played) out.add(`a turn plays on the ${name} too at ${played.t} ms`);
  const turned = on.find((f) => f[other] !== 0);
  if (turned) out.add(`the ${name} turns too: at ${turned[other]}° at ${turned.t} ms`);
  const swung = on.find((f) => (f[`${key}Off`] ?? 0) > CENTRE_PX);
  if (swung) out.add(`turns about another point: its centre drawn ${swung[`${key}Off`]} px from the wheel's at ${swung.t} ms`);
  const over = (n: number) => (on[n]!.swap || !!on[n]![`${key}Done`]) && clock.couldHaveFinished(n);
  let moved = "";
  for (let n = 1; n < a.length; n++) {
    const [p, q, step] = [on[n - 1]!, on[n]!, a[n]! - a[n - 1]!];
    if (Math.abs(step) <= STILL_DEG) continue;
    if (Math.sign(step) === Math.sign(from)) out.add(`turns back ${a[n - 1]}° → ${a[n]}° at ${q.t} ms`);
    else if (at(p) == null && at(q) == null) moved ||= `moves with no turn playing: ${a[n - 1]}° → ${a[n]}° at ${q.t} ms`;
    else if ((at(p) != null && at(q) == null && !over(n)) || Math.abs(step) > turnReach(from, elapsed(p, q, at(p), at(q) ?? SAM_TURN_MS, clock.limit(n)))) out.add(`jumps ${a[n - 1]}° → ${a[n]}° at ${q.t} ms`);
  }
  if (moved) out.add(moved);
  if (a.at(-1) !== 0) out.add(`does not come to rest: ends at ${a.at(-1)}°`);
  return [...out];
}
