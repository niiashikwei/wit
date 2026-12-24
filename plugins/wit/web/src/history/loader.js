// History's loader (ARCH-28, UI-27): the answers of the range History shows (its frames, which carry the strip,
// and its page), read apart from live.js. While the range is below its target tier (complete, or a reason it
// can't be read) it polls on a ladder, 1, 2, 5, 10 then every 30 s; once there it reads again only on History's
// own event (`event: history`), and only when what it reads moved: inputs_version, the head (HEAD or the refs),
// or, still below target, the fold reaching B. A new range drops the old one's reads in flight (a generation
// count, as live.js's scope). Pure scheduling: fetch, the clock, visibility and timers are passed in, so all of
// it is unit-tested with fakes (test/history-loader.test.ts). Names carry an hx prefix: the page bundle shares one scope.

/** The waits between polls while below target, the last repeating; and, with no event stream, the probe's period. */
export const LOADER = { ladder: [1000, 2000, 5000, 10_000, 30_000], probe: 30_000 };
/** What the loader reads for a range, together. */
export const HX_LOADS = ["wit_evolution_frames", "wit_evolution_page"];

/** Whether an answer is at its target tier: complete, or not ready for a reason no wait will change. */
export const hxReached = (a) => !!a && (a.reason != null || a.readiness === "complete");

/** A range's input as one key, whatever the order of its keys. */
const hxKey = (args) => JSON.stringify(Object.keys(args).sort().map((k) => [k, args[k]]));

/**
 * The loader. opts { fetch(tool, args) → Promise, visible(), schedule(fn, ms) → cancel, onData(tool,
 * payload), onError?(tool, error) }.
 */
export function createLoader(opts) {
  let gen = 0;
  let args = null;
  let answers = {};
  let timer = null;
  let tries = 0;
  let busy = false;
  let pending = false;
  let stopped = false;
  let seen = null;

  const cancel = () => {
    timer?.();
    timer = null;
  };
  /** The next read on the ladder, or none at the target tier. */
  function next() {
    if (hxReached(answers[HX_LOADS[0]])) return;
    timer = opts.schedule(() => {
      timer = null;
      read();
    }, LOADER.ladder[Math.min(tries++, LOADER.ladder.length - 1)]);
  }
  function read() {
    if (!opts.visible()) {
      pending = true;
      return;
    }
    cancel();
    busy = true;
    const g = gen;
    const asked = args;
    Promise.all(
      HX_LOADS.map((tool) =>
        Promise.resolve()
          .then(() => opts.fetch(tool, asked))
          .then(
            (payload) => {
              if (g !== gen) return;
              answers[tool] = payload;
              opts.onData(tool, payload);
            },
            (error) => {
              if (g === gen) opts.onError?.(tool, error);
              throw error;
            },
          ),
      ),
    )
      .catch(() => {})
      .finally(() => {
        if (g !== gen) return;
        busy = false;
        next();
      });
  }
  /** Whether History's event says what the range reads moved: inputs_version or the commits held differ from the answer's, the head from the event before, or (below target) the fold reached B. */
  function moved(sig) {
    const a = answers[HX_LOADS[0]];
    const was = seen;
    seen = sig;
    if (!a) return false;
    if (sig.inputs_version !== a.inputs_version) return true;
    // The commits History holds moved since the answer (a commit landed, or a rewrite): the first event after a read has no event before it to compare the head with.
    if (typeof sig.filled === "number" && a.horizon && sig.filled !== a.horizon.filled) return true;
    if (was && JSON.stringify(sig.head) !== JSON.stringify(was.head)) return true;
    // B is the frames' last position; a range not yet held has none, and the ladder reads it.
    const b = a.frames?.pos.at(-1);
    return !hxReached(a) && b != null && sig.folded_pos != null && sig.folded_pos >= b;
  }

  return {
    /** Shows a range (its from, to and project): read now; the same range again reads nothing. */
    open(next) {
      if (stopped || (args && hxKey(args) === hxKey(next))) return;
      gen++;
      cancel();
      args = next;
      answers = {};
      tries = 0;
      busy = false;
      read();
    },
    /** Leaves History: every read dropped, none scheduled. */
    close() {
      gen++;
      cancel();
      args = null;
      answers = {};
      busy = false;
      pending = false;
    },
    /** History's own event: read again when what the range reads moved (a read in flight already reads the new state; after a failure, the ladder retries). */
    history(sig) {
      if (!args || busy || !moved(sig)) return;
      tries = 0;
      read();
    },
    /** The page was shown or hidden: a read the ladder held while hidden goes now. */
    visibility() {
      if (!pending || !opts.visible()) return;
      pending = false;
      read();
    },
    /** The last answer of a tool for the range shown. */
    get: (tool) => answers[tool],
    stop() {
      stopped = true;
      this.close();
    },
  };
}

/** History's signal (what `event: history` carries) from wit_evolution's version answer. */
const hxSignalOf = (v) => ({ inputs_version: v.inputs_version, filled: v.horizon.filled, head: v.head, folded_pos: v.folded_pos });

/**
 * With no event stream (the desktop app's page, UI-32): one probe every LOADER.probe ms, wit_evolution's version
 * (under 1 KB, no intent), while the page is shown; History's signal is passed on (onSignal, as the stream's event
 * would be) only when it moved since the last probe, the first probe only noting it. opts { fetch(args) → Promise,
 * visible(), schedule(fn, ms) → cancel, onSignal(sig) }.
 */
export function createProbe(opts) {
  let timer = null;
  let last = null;
  const tick = () => {
    timer = opts.schedule(tick, LOADER.probe);
    if (!opts.visible()) return;
    opts.fetch({ detail: "version" }).then(
      (v) => {
        const sig = hxSignalOf(v);
        const key = JSON.stringify(sig);
        if (last !== null && key !== last) opts.onSignal(sig);
        last = key;
      },
      () => {},
    );
  };
  return {
    start() {
      timer = opts.schedule(tick, LOADER.probe);
    },
    stop() {
      timer?.();
      timer = null;
    },
  };
}
