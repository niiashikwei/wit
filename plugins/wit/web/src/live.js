// The dashboard's live data: every view's answers read once just after the page opens, kept fresh in
// the background, and read from memory when a tab is clicked, so a tab never opens empty. Pure
// scheduling: the network (fetch), the clock (now), visibility and timers (schedule) are passed in,
// so all of it is unit-tested with fakes (test/live.test.ts).

/** The timings and lanes (ms and reads at once). */
export const LIVE = {
  /** Every answer is read again at least this often while the page is visible. */
  every: 30_000,
  /** How often the clock is checked for old answers. */
  tick: 5_000,
  /** Older than this is read again on the next tick, or when the page is shown again. */
  staleAfter: 25_000,
  /** On a changed signal: the current view's answers younger than this are read again only once they reach it… */
  minAge: 3_000,
  /** …nor the other views' younger than this (a busy session sends a change every second). */
  backgroundMinAge: 10_000,
  /** Changed signals closer together than this count once. */
  debounce: 250,
  /** Reads at once for the current view (its own lane, so a slow background read never holds it up)… */
  foreground: 3,
  /** …and for everything else. */
  background: 2,
  /** Waits before each retry after a failure; the last repeats. */
  retry: [1000, 2000, 5000, 10_000, 30_000],
};

/** A tool and its input as one key, whatever the order of the input's keys. */
export function liveKey(tool, args = {}) {
  return `${tool} ${JSON.stringify(Object.keys(args).sort().map((k) => [k, args[k]]))}`;
}

/**
 * Entries in the order to read them: what every view needs (`always`), then the current view's
 * tools, then the views next to it in tab order, nearest first, then the lazy entries (History's
 * teaser) in the same order; ties keep their order.
 * @template {{ views: string[], always?: boolean, lazy?: boolean }} T
 * @param {T[]} entries
 * @param {string[]} views
 * @param {string | null} focus
 * @returns {T[]}
 */
export function prefetchOrder(entries, views, focus) {
  const f = views.indexOf(focus);
  const distance = (v) => {
    const i = views.indexOf(v);
    return i < 0 || f < 0 ? views.length : Math.abs(i - f);
  };
  const rank = (e) => (e.always ? -1 : Math.min(...e.views.map(distance))) + (e.lazy ? views.length + 2 : 0);
  return entries.map((e, i) => [rank(e), i, e]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
}

/**
 * The answers kept, one entry per tool and input: what to keep (`set`), dropping them all (`invalidate`),
 * an entry's age and its last answer or failure (`get`). It knows nothing of when they are read.
 * @param {() => number} now
 */
export function liveStore(now) {
  const entries = new Map();
  let gen = 0;
  return {
    /** Every entry, in the order they were added. */
    all: () => [...entries.values()],
    /** How long ago an entry's last good answer was read (Infinity if never). */
    age: (e) => (e.has ? now() - e.at : Infinity),
    /** Whether a lazy entry's last answer has reached what it waits for (its `until`): the tick, a changed signal and visibility then leave it. */
    held: (e) => e.has && !!e.until?.(e.payload),
    /** A check that `e` is still kept, in the same scope, when its read comes back: an answer for a scope or input that has gone since is dropped. */
    claim(e) {
      const g = gen;
      return () => g === gen && entries.get(e.key) === e;
    },
    /**
     * The entries to keep (tool, args, the views that read it, `always`; `lazy` with `until`, its answer's
     * test of having reached what it waits for; `on`, the stream event it is read again on besides its own
     * signals, "history" for History's): new ones are due, gone ones dropped, the rest kept.
     */
    set(list) {
      const want = new Map();
      for (const x of list) {
        const key = liveKey(x.tool, x.args);
        const w = want.get(key);
        if (w) { w.views = [...new Set([...w.views, ...x.views])]; w.always ||= !!x.always; }
        else want.set(key, { tool: x.tool, args: x.args, views: [...x.views], always: !!x.always, lazy: !!x.lazy, until: x.until ?? null, on: x.on ?? null });
      }
      for (const key of [...entries.keys()]) if (!want.has(key)) entries.delete(key);
      for (const [key, w] of want) {
        const e = entries.get(key);
        if (e) Object.assign(e, { views: w.views, always: w.always, lazy: w.lazy, until: w.until, on: w.on });
        else entries.set(key, { ...w, key, has: false, payload: undefined, at: 0, error: null, fails: 0, retryAt: 0, due: true, busy: false, again: false });
      }
    },
    /** A new scope: every entry dropped, and reads in flight no longer claimed. */
    invalidate() {
      gen++;
      entries.clear();
    },
    /** The last good answer and when it was read (null if never), and the last failure since; undefined when neither. */
    get(tool, args) {
      const e = entries.get(liveKey(tool, args));
      return e && (e.has || e.error) ? { payload: e.payload, at: e.has ? e.at : null, error: e.error } : undefined;
    },
  };
}

/**
 * When the store's entries are read: two lanes (the view on screen's, the rest's), retries with growing
 * waits, the changed signal's debounce, the stale tick and visibility. It reads through `c.fetch` and
 * reports through `c.onData` / `c.onError`.
 * @param {typeof LIVE & { fetch: Function, now: () => number, visible: () => boolean, schedule: (fn: () => void, ms: number) => () => void,
 *   onData: Function, onError?: Function, views: string[], static?: boolean }} c
 * @param {ReturnType<typeof liveStore>} store
 */
export function liveScheduler(c, store) {
  const lanes = { fg: 0, bg: 0 };
  let focus = null, started = false, stopped = false;
  let wake = null, debounce = null, tick = null;
  const isFg = (e) => e.always || e.views.includes(focus);
  // The background waits while the current view still has a tool with no first answer (and no failure); a lazy one never holds it.
  const waiting = () => store.all().some((e) => isFg(e) && !e.lazy && !e.has && !e.error);
  // A lazy entry waits for every other answer due or in flight, and for another lazy one in flight: one at a time, last.
  const lazyWaits = () => store.all().some((e) => e.busy || (!e.lazy && e.due));

  function pump() {
    if (!started || stopped || !c.visible()) return;
    const t = c.now();
    let next = Infinity;
    for (const e of prefetchOrder(store.all(), c.views, focus)) {
      if (!e.due || e.busy) continue;
      if (e.retryAt > t) { next = Math.min(next, e.retryAt); continue; }
      if (e.lazy && lazyWaits()) continue;
      const fg = isFg(e);
      if (fg ? lanes.fg >= c.foreground : lanes.bg >= c.background || waiting()) continue;
      run(e, fg ? "fg" : "bg");
    }
    wake?.();
    wake = next < Infinity ? c.schedule(() => { wake = null; pump(); }, next - t) : null;
  }

  function run(e, lane) {
    e.busy = true;
    e.due = false;
    lanes[lane]++;
    const mine = store.claim(e);
    Promise.resolve()
      .then(() => c.fetch(e.tool, e.args))
      .then(
        (payload) => {
          if (!mine()) return;
          Object.assign(e, { has: true, payload, at: c.now(), error: null, fails: 0, retryAt: 0 });
          c.onData(e.tool, e.args, payload, e.at);
        },
        (error) => {
          if (!mine()) return;
          e.error = error;
          e.fails++;
          if (!c.static) {
            e.due = true;
            e.retryAt = c.now() + c.retry[Math.min(e.fails, c.retry.length) - 1];
          }
          c.onError?.(e.tool, e.args, error);
        },
      )
      .finally(() => {
        lanes[lane]--;
        e.busy = false;
        if (e.again) { e.again = false; e.due = true; }
        pump();
      });
  }

  /** Marks every answer at least `ms` old to be read again (a lazy one that has reached its `until` is left). */
  function stale(ms) {
    for (const e of store.all()) if (!e.busy && store.age(e) >= ms && !store.held(e)) e.due = true;
    pump();
  }
  function onTick() {
    tick = c.schedule(onTick, c.tick);
    stale(c.staleAfter);
  }

  return {
    /** Starts the reads that are due and may go now. */
    pump,
    /** The view on screen: its tools go first, and its answers older than the minimum age are read again quietly. */
    focus(view) {
      focus = view;
      if (!c.static) for (const e of store.all()) if (e.views.includes(view) && !e.busy && store.age(e) >= c.minAge && !store.held(e)) e.due = true;
      pump();
    },
    start() {
      if (started) return;
      started = true;
      if (!c.static) tick = c.schedule(onTick, c.tick);
      pump();
    },
    /** The live stream says something new was written. */
    changed() {
      if (c.static) return;
      debounce?.();
      debounce = c.schedule(() => {
        debounce = null;
        for (const e of store.all()) {
          if (store.held(e)) continue;
          const fg = isFg(e);
          if (e.busy) e.again ||= fg;
          else if (store.age(e) >= (fg ? c.minAge : c.backgroundMinAge)) e.due = true;
          // The view on screen's answer read just now is read again once it reaches the minimum age, so a change is never dropped.
          else if (fg) Object.assign(e, { due: true, retryAt: Math.max(e.retryAt, c.now() + c.minAge - store.age(e)) });
        }
        pump();
      }, c.debounce);
    },
    /** History's own event (`event: history`): every entry that follows it (`on: "history"`) is read again (it says whether it still holds). */
    history() {
      if (c.static) return;
      for (const e of store.all()) if (e.on === "history") { if (e.busy) e.again = true; else Object.assign(e, { due: true, retryAt: 0 }); }
      pump();
    },
    /** The page was shown or hidden. */
    visibility() {
      if (!c.static && c.visible()) stale(c.staleAfter);
    },
    /** Reads one answer (or every one) again now, whatever its age; one in flight is read once more after it. */
    refresh(tool, args) {
      if (c.static) return;
      const key = tool === undefined ? null : liveKey(tool, args);
      for (const e of store.all()) {
        if (key && e.key !== key) continue;
        if (e.busy) e.again = true;
        else Object.assign(e, { due: true, retryAt: 0 });
      }
      pump();
    },
    stop() {
      stopped = true;
      for (const f of [wake, debounce, tick]) f?.();
    },
  };
}

/**
 * The live data manager: a store of answers and a scheduler that reads them, composed.
 * @param {{ fetch: (tool: string, args: Record<string, unknown>) => Promise<unknown>, now: () => number, visible: () => boolean,
 *   schedule: (fn: () => void, ms: number) => () => void, onData: (tool: string, args: Record<string, unknown>, payload: unknown, at: number) => void,
 *   onError?: (tool: string, args: Record<string, unknown>, error: unknown) => void, views: string[], static?: boolean }} opts
 *   `static`: a snapshot, read once from the page and never again.
 */
export function createLive(opts) {
  const c = { ...LIVE, ...opts };
  const store = liveStore(c.now);
  const reads = liveScheduler(c, store);
  /** The entries to keep live (tool, args, the views that read it, `always`): new ones are read, gone ones dropped, the rest kept. */
  function set(list) {
    store.set(list);
    reads.pump();
  }
  return {
    set,
    /** A new scope: every answer dropped (reads in flight ignored), then `list` prefetched afresh. */
    invalidate(list) {
      store.invalidate();
      set(list);
    },
    focus: reads.focus,
    start: reads.start,
    changed: reads.changed,
    history: reads.history,
    visibility: reads.visibility,
    refresh: reads.refresh,
    get: store.get,
    stop: reads.stop,
  };
}
