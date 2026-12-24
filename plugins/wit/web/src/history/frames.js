// The Map at the playhead's frames (ARCH-29, ARCH-28): wit_evolution_page's map detail, read once a commit for the
// range History shows and what its page read (inputs_version, readiness and the commits held, so a mute, a fill or a
// commit landing reads them again). A read answered for another range or page state is dropped (a generation, as the
// loader's); a failed read is tried again on the loader's ladder, and asked again at once when the playhead or the
// page moves. A frame asked for by a tag or a short SHA is found again by its commit's SHA, which its answer echoes
// (range.at), so the strip's column finds it whatever the link named. The last frame shown stays drawn while the next
// is read, until the range changes. Pure scheduling:
// fetch and timers are passed in (test/history-frames.test.ts). Names carry an hx prefix: the page bundle shares one scope.
import { LOADER } from "./loader.js";

/** The map detail's input for a range's ends as the link gives them, at commit `at` (none: B). */
const hxMapArgs = (range, at) => ({ ...(range.from ? { from: range.from } : {}), ...(range.to ? { to: range.to } : {}), ...(at ? { at } : {}), detail: "map" });

/** A frame as the panel reads it: the map answer's flags with their commits again (it carries each commit once, in map.commits). */
function hxUnpack(d) {
  const m = d?.map;
  if (!m?.commits) return d;
  const { commits, ...rest } = m;
  const back = (f) => ({ ...f, commit: f.commit === null ? null : commits[f.commit] });
  return { ...d, map: { ...rest, flags: m.flags.map(back), fixed: m.fixed.map(back) } };
}

/** The frames. opts { fetch(args) → Promise, schedule(fn, ms) → cancel, onFrame(at) }. */
export function createFrames(opts) {
  let range = null;
  let key = null;
  let gen = null;
  let frames = new Map();
  let asked = new Set();
  /** Each frame by its commit's full SHA, as its answer echoes it. */
  let bySha = new Map();
  let tries = new Map();
  let retries = [];
  let shown;

  /** Drops every frame and pending try (a new range drops the one shown too). */
  function drop(all) {
    frames = new Map();
    asked = new Set();
    bySha = new Map();
    tries = new Map();
    for (const cancel of retries) cancel();
    retries = [];
    if (all) shown = undefined;
  }

  /** The frame read for `at`: as asked, else one whose commit's SHA starts with it (7 characters or more). */
  function held(at) {
    const own = frames.get(at ?? "");
    if (own || !at || at.length < 7) return own;
    for (const [sha, d] of bySha) if (sha.startsWith(at)) return d;
    return undefined;
  }

  return {
    /** The range shown ({from, to}) and its page's answer (undefined outside History): another range or page state drops the frames. */
    page(next, page) {
      const k = JSON.stringify([next.from ?? null, next.to ?? null]);
      if (k !== key) {
        key = k;
        range = next;
        gen = null;
        drop(true);
      }
      if (!page?.ready) return;
      const g = JSON.stringify([page.inputs_version, page.readiness, page.horizon?.filled]);
      if (g !== gen) {
        gen = g;
        drop(false);
      }
    },
    /** Reads the frame at commit `at` (null: B), once for this range and page. */
    ask(at) {
      const k = at ?? "";
      if (!gen || asked.has(k) || held(at)) return;
      asked.add(k);
      const g = gen;
      opts.fetch(hxMapArgs(range, at)).then(
        (got) => {
          if (g !== gen) return;
          const d = hxUnpack(got);
          frames.set(k, d);
          if (d?.range?.at) bySha.set(d.range.at, d);
          opts.onFrame(at);
        },
        () => {
          if (g !== gen) return;
          asked.delete(k);
          const n = tries.get(k) ?? 0;
          tries.set(k, n + 1);
          retries.push(opts.schedule(() => this.ask(at), LOADER.ladder[Math.min(n, LOADER.ladder.length - 1)]));
        },
      );
    },
    /** The frame read at commit `at` (as asked, or by its commit's SHA). */
    get: held,
    /** The frame at `at`, else the last one shown. */
    shown(at) {
      const d = held(at);
      if (d) shown = d;
      return shown;
    },
  };
}
