// What the stage's one polite status region says (UX-26): after a discrete step, its commit, its place in (A, B] and
// its change (files changed, flags introduced, reintroduced, worse and fixed between the Map's frames before and after
// it); the play state when play starts or doubles; B or A reached; a pause where it stopped, at a chapter or on a
// hidden page; waiting for history once a buffering episode; A or B set at the playhead, by the keys or the brush; the
// level after a drill or a level up. Continuous play says
// nothing. Pure words; the shell decides when each is said. Names carry a said prefix: the page bundle shares one scope.
import { pbTouched } from "./playback.js";
import { tlIndexOf, tlRefAt, tlValueText } from "./timeline.js";

/** Said once when play holds for a frame not read yet. */
export const SAID_WAITING = "Waiting for history…";
/** Said when play stops without a pause: another range or tab, or Back off the Play entry (nothing is written). */
export const SAID_STOPPED = "Play stopped.";

const saidN = (n, one, many) => `${n} ${n === 1 ? one : many}`;
/** Each flag's fid and class in a frame. */
const saidClasses = (flags) => new Map(flags.map((f) => [f.fid, f.class]));

/**
 * A step's change between the frames before and after it (wit_evolution_page's map detail): how many files changed
 * (pbTouched), then how many flags were introduced, reintroduced, made worse or fixed there; null without both frames.
 */
export function saidChanges(prev, next) {
  if (!prev || !next) return null;
  const was = saidClasses(prev.flags);
  const counts = { introduced: 0, reintroduced: 0, worse: 0, fixed: 0 };
  for (const f of next.flags) {
    const before = was.get(f.fid);
    if (f.class === "worse" ? before !== "worse" : before === undefined && f.class in counts) counts[f.class] += 1;
  }
  const fixedBefore = new Set(prev.fixed.map((f) => f.fid));
  counts.fixed = next.fixed.filter((f) => !fixedBefore.has(f.fid)).length;
  const files = pbTouched(prev, next).length;
  const flags = Object.entries(counts).filter(([, n]) => n).map(([w, n], i) => (i ? `${n} ${w}` : `${saidN(n, "flag", "flags")} ${w}`));
  const parts = [...(files ? [`${saidN(files, "file", "files")} changed`] : []), ...flags];
  return parts.length ? parts.join(", ") : "no change to files or flags";
}

/** A discrete step's line: the column as its slider says it, its place in (A, B], and its change when both frames are read. pc { a, b }. */
export function saidStep(strip, pc, col, prev, next) {
  const change = saidChanges(prev, next);
  return `${tlValueText(strip, col)}, ${col - pc.a} of ${pc.b - pc.a}${change ? `: ${change}` : ""}`;
}

/** The play state, said when play starts or its speed doubles: "Playing forwards at 1×". */
export const saidPlay = (dir, speed) => `Playing ${dir > 0 ? "forwards" : "backwards"} at ${speed === 0.5 ? "½" : speed}×`;
/** Play reached its end: B going forwards, A going backwards. */
export const saidEnd = (strip, col, dir) => `Reached ${dir > 0 ? "B" : "A"}: ${tlValueText(strip, col)}.`;
/**
 * A pause where play stopped: at a chapter (its title), or on a page that was hidden.
 * @param {any} strip @param {number} col @param {{ title: string } | null} [chapter] @param {boolean} [hidden]
 */
export function saidPause(strip, col, chapter = null, hidden = false) {
  const at = tlValueText(strip, col);
  if (chapter) return `Paused at a chapter: ${chapter.title}, ${at}.`;
  return `Paused at ${at}${hidden ? " (the page was hidden)" : ""}.`;
}
/** A or B set at the playhead: the ref the link now names (a SHA as 7 characters). */
export const saidSet = (end, ref) => `Range ${end === "from" ? "start (A)" : "end (B)"} set to ${/^[0-9a-f]{12,}$/.test(ref) ? ref.slice(0, 7) : ref}.`;
/**
 * A range the keys or the brush moved (draft { a, b } as columns): each end that moved from the range the link held
 * (`held`, the frames answer's range; none yet: both) said once, A before B; null when neither moved.
 * @param {any} strip @param {{ from: { sha: string }, to: { sha: string } } | undefined} held @param {{ a: number, b: number }} draft
 */
export function saidMoved(strip, held, draft) {
  const ends = /** @type {const} */ ([["from", draft.a], ["to", draft.b]]);
  const said = ends.filter(([end, col]) => !held || tlIndexOf(strip, held[end].sha) !== col).map(([end, col]) => saidSet(end, tlRefAt(strip, col)));
  return said.length ? said.join(" ") : null;
}
/** The level after a drill or a level up: its badge's word, its focus (the project at the system level), its items and how many are flagged. */
export const saidLevel = (word, focus, n, k) => `${word}: ${focus || "the project"}, ${saidN(n, "item", "items")}, ${k} flagged`;
