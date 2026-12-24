// Earlier history for a selected file's flags (ARCH-26, plan §3): opening a file (sel=) whose flag's blame stops at the
// range's start, the history before it not read yet, asks History to read it (wit_evolution with flag=<fid>, detail
// state: the lightest read that records intent) once per flag and range. A failed request is tried again on the
// loader's ladder for the range still shown; another range drops what was asked and every pending retry. Pure
// scheduling: fetch and timers are passed in (test/history-asker.test.ts). Names carry an hx prefix: one page scope.
import { LOADER } from "./loader.js";
import { hmAsks } from "./timemap.js";

/** The asker. opts { fetch(args) → Promise, schedule(fn, ms) → cancel }. */
export function createAsker(opts) {
  let key = null;
  let asked = new Set();
  let tries = new Map();
  let retries = [];
  let last = null;

  /** Asks for the selected file's bounded flags not asked yet in the range shown. */
  function ask(range, map, sel) {
    const k = JSON.stringify([range.from ?? null, range.to ?? null]);
    if (k !== key) {
      key = k;
      asked = new Set();
      tries = new Map();
      for (const cancel of retries) cancel();
      retries = [];
    }
    last = { range, map, sel };
    if (!sel || !map) return;
    for (const fid of hmAsks(map, sel)) {
      if (asked.has(fid)) continue;
      asked.add(fid);
      opts.fetch({ ...(range.from ? { from: range.from } : {}), ...(range.to ? { to: range.to } : {}), flag: fid, detail: "state" }).catch(() => {
        if (k !== key) return;
        asked.delete(fid);
        const n = tries.get(fid) ?? 0;
        tries.set(fid, n + 1);
        retries.push(opts.schedule(() => ask(last.range, last.map, last.sel), LOADER.ladder[Math.min(n, LOADER.ladder.length - 1)]));
      });
    }
  }
  return { ask };
}
