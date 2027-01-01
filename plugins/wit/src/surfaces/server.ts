/**
 * The dashboard's web server: the page, a JSON API over the same questions as the MCP server, and
 * a live stream that says when something new was written (Server-Sent Events, pushed as Claude
 * Code writes its transcripts, and as Wit's own spend log grows, BUD-11). It listens on 127.0.0.1 only and answers only requests addressed
 * to localhost, so other machines and other web pages can't read it; a tool that changes something is taken only as the
 * page's own POST, however its address is spelled (PRIV-10); no answer may be framed (PRIV-11); and no request ends it (UI-36).
 */
import { existsSync, mkdirSync, readFileSync, watch, type FSWatcher } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";
import { answer, BAD_PROJECT, badProject, project, refresh, refreshSdlc, TOOLS } from "./api.ts";
import { historySignal, onHistory } from "../collect/signal.ts";
import { fillMode } from "../collect/fill.ts";
import type { FillController } from "../collect/fillControl.ts";
import { watchHistory } from "../core/historyAccess.ts";
import { cacheKey, QUIET_MS, resultCache, SLOW_TOOLS, WARM_DELAY_MS, WARM_INPUTS, warmer } from "./warm.ts";
import { logDirs, projectDirs, witHome } from "../core/paths.ts";

/** The page: web/dashboard.html next to src/ (or dist/), two levels up from src/surfaces/. */
export function pagePath(from = import.meta.dirname): string {
  for (const p of [
    join(from, "..", "..", "web", "dashboard.html"),
    join(from, "..", "..", "..", "web", "dashboard.html"),
  ])
    if (existsSync(p)) return p;
  throw new Error("web/dashboard.html is missing");
}

/** Whether a request is addressed to this machine: blocks DNS-rebinding pages from reading the API. */
export function localHost(host: string | undefined, port: number): boolean {
  if (!host) return false;
  return [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`].includes(host.toLowerCase());
}

/** The tool input from a query string: plain params, and `kind`, `name`, `session`… as given. */
export function inputOf(url: URL): Record<string, unknown> {
  const input: Record<string, unknown> = {};
  for (const [k, v] of url.searchParams) if (v !== "") input[k] = v;
  return input;
}

/** The 400 for a project that isn't an existing absolute folder (PRIV-6): the server's own answer, for the page and the stream as for a tool. */
const BAD = JSON.stringify({ error: BAD_PROJECT });

/**
 * The tool a path names, by either spelling (`/api/wit_x` or `/api/x`): null when no tool has that name, undefined
 * when the path isn't a tool's. The one resolver for reads and writes, so a write tool is guarded however it is asked for (PRIV-10).
 */
function toolAt(pathname: string) {
  const m = pathname.match(/^\/api\/([a-z_]+)$/);
  if (!m) return undefined;
  const name = m[1]!.startsWith("wit_") ? m[1]! : `wit_${m[1]}`;
  return TOOLS.find((t) => t.name === name) ?? null;
}

/**
 * On every answer (PRIV-11): no page may show the dashboard in a frame, so another site cannot put it under its own
 * page and borrow a click on Apply. Both headers, since an older browser reads only the second.
 */
const NO_FRAMING = { "content-security-policy": "frame-ancestors 'none'", "x-frame-options": "DENY" };

/** A POST's JSON body as an object (at most 64 KB); anything else is an empty one. */
export function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((ok) => {
    let data = "";
    req.on("data", (c) => {
      data += c;
      if (data.length > 65_536) req.destroy();
    });
    req.on("end", () => {
      try {
        const v = JSON.parse(data);
        ok(v && typeof v === "object" && !Array.isArray(v) ? v : {});
      } catch {
        ok({});
      }
    });
  });
}

type Client = { res: ServerResponse; root: string };

export interface ServeOptions {
  root: string;
  port: number;
  /** Debounce for the live stream, ms. */
  debounceMs?: number;
  /** How often to look for new lines anyway, and to keep the stream open, ms. */
  pollMs?: number;
  beatMs?: number;
  /** How long a slow read-only tool's answer is kept and shared by every caller, ms (0 or none: never kept). */
  cacheMs?: number;
  /** With a cache: warm the default scope's slow answers in the background on start and after each change. */
  warm?: boolean;
  /** The tools whose answers are kept (and, of those, the slow ones warmed); the slow read-only tools when none is given. */
  cachedTools?: Iterable<string>;
  /** Tests: the answering function, the clock (also the SDLC sources' read throttle's) and the warm-up's timers. */
  answer?: typeof answer;
  now?: () => number;
  /** The least time between two reads of a project's SDLC sources by this server's answers, ms (15 s when none). */
  sdlcMinMs?: number;
  schedule?: (fn: () => void, ms: number) => () => void;
  /**
   * How often to check history.db's data_version for a filler in another process while a page is
   * open, ms (0: never). Once a second when History fills in a detached filler (spawn mode); never
   * otherwise, since an in-process fill tells the pages itself.
   */
  historyPollMs?: number;
  /**
   * Tests: a fill controller (the e2e server's), bound to this server's root while it listens: its
   * in-process fills hold where a test asks, and a test's refs() is this server's SDLC read, made now, and push.
   */
  fill?: FillController;
}

export function serveWeb(opts: ServeOptions) {
  const clients = new Set<Client>();
  const watchers = new Map<string, FSWatcher[]>();
  const timers = new Map<string, NodeJS.Timeout>();
  const now = opts.now ?? Date.now;
  const ask = opts.answer ?? answer;
  // Slow read-only answers shared within their window (PERF-5): every view of every open page reads them.
  const cache = resultCache({ ttlMs: opts.cacheMs ?? 0, now });
  const cached = new Set(opts.cachedTools ?? SLOW_TOOLS);
  const kept = (name: string) => !!opts.cacheMs && cached.has(name);
  const read = (name: string, input: Record<string, unknown>) => {
    const run = () => ask(name, input, { root: opts.root, sdlcNow: now(), sdlcMinMs: opts.sdlcMinMs });
    return kept(name) ? cache.get(cacheKey(name, input, opts.root), run) : run();
  };
  let active = 0;
  let lastAt = -Infinity;
  const warm = warmer({
    steps: WARM_INPUTS.filter(([name]) => cached.has(name)),
    run: read,
    busy: () => active > 0 || now() - lastAt < QUIET_MS,
    schedule:
      opts.schedule ??
      ((fn, ms) => {
        const t = setTimeout(fn, ms).unref();
        return () => clearTimeout(t);
      }),
    now,
  });
  const warming = !!(opts.warm && opts.cacheMs);

  /** Reads what's new for a project (its SDLC sources too, within their throttle, so History hears of a commit or a tag) and tells its open pages. */
  const push = (root: string) => {
    let lines = 0;
    try {
      const p = project(root);
      lines = refresh(p, 0);
      try {
        refreshSdlc(p, now(), opts.sdlcMinMs);
      } catch {
        // The lines already read still count: the next poll reads the SDLC sources again.
      }
    } catch {
      return;
    }
    if (lines) {
      // New lines: every kept answer may be out of date. Warm the default scope's again before the pages ask.
      cache.clear();
      if (warming) warm.start();
    }
    const msg = `event: changed\ndata: ${JSON.stringify({ lines, at: Date.now() })}\n\n`;
    for (const c of clients) if (c.root === root) c.res.write(msg);
  };
  const soon = (root: string) => {
    clearTimeout(timers.get(root));
    timers.set(
      root,
      setTimeout(() => push(root), opts.debounceMs ?? 750),
    );
  };
  /** Watches the project's transcript folders and hook logs once, for as long as a page is open. */
  const watchProject = (root: string) => {
    if (watchers.has(root)) return;
    const list: FSWatcher[] = [];
    const tried = (look: () => void) => {
      try {
        look();
      } catch {
        /* a folder that vanished or can't be listed: the poll below still catches up */
      }
    };
    for (const dirs of [projectDirs, logDirs])
      tried(() => dirs(root).forEach((dir) => tried(() => void list.push(watch(dir, { recursive: true }, () => soon(root))))));
    watchers.set(root, list);
  };
  /**
   * Wit's spend log (hook injections, judges, benchmark runs, scans) is one for every project: a line
   * added there tells every open page, so Wit's own tokens move without a reload (BUD-11).
   */
  let spendWatch: FSWatcher | null = null;
  const watchSpend = () => {
    if (spendWatch) return;
    try {
      mkdirSync(witHome(), { recursive: true });
      spendWatch = watch(witHome(), (_event, file) => {
        if (file === "spend.jsonl") for (const root of new Set([...clients].map((c) => c.root))) soon(root);
      });
    } catch {
      /* a data home that can't be watched: the poll below still catches up */
    }
  };
  const unwatch = (root: string) => {
    if ([...clients].some((c) => c.root === root)) return;
    for (const w of watchers.get(root)!) w.close();
    watchers.delete(root);
    versions.forget(root);
  };

  /**
   * History's progress (DATA-15), sent to the pages open on `root` as `event: history`. It runs on a timer
   * of its own: a store that can't be read now (damaged, busy, a newer Wit's) skips the signal, never ends
   * the server, and the next push or answer mends or refuses it (DATA-18, DATA-19).
   */
  const sendHistory = (root: string) => {
    const pages = [...clients].filter((c) => c.root === root);
    if (!pages.length) return;
    let msg: string;
    try {
      msg = `event: history\ndata: ${JSON.stringify(historySignal(root, project(root).db))}\n\n`;
    } catch {
      return;
    }
    for (const c of pages) c.res.write(msg);
  };
  // This process's own changes: a head move ingest marked, each transaction of an in-process fill.
  const unheard = onHistory(sendHistory);
  // A filler in another process: its writes show as history.db's data_version moving.
  const versions = watchHistory();
  const checkHistory = (root: string) => {
    if (versions.moved(root)) sendHistory(root);
  };
  const historyPoll = opts.historyPollMs ?? (fillMode() === "spawn" ? 1000 : 0);
  const historyWatch = historyPoll
    ? setInterval(() => {
        for (const root of new Set([...clients].map((c) => c.root))) checkHistory(root);
      }, historyPoll).unref()
    : undefined;
  const unbound = opts.fill?.bind(project(opts.root).root, {
    read: () => void refreshSdlc(project(opts.root), now(), 0),
    push: () => push(opts.root),
  });
  // A slow poll as well: fs.watch can miss events (network drives, some Linux setups).
  const poll = setInterval(() => {
    for (const root of new Set([...clients].map((c) => c.root))) push(root);
  }, opts.pollMs ?? 15_000).unref();
  const beat = setInterval(() => {
    for (const c of clients) c.res.write(": keep-alive\n\n");
  }, opts.beatMs ?? 25_000).unref();

  const send = (res: ServerResponse, status: number, body: string, type = "application/json", extra: Record<string, string> = {}) => {
    res.writeHead(status, {
      ...extra,
      ...NO_FRAMING,
      "content-type": `${type}; charset=utf-8`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    });
    res.end(body);
  };

  const route = (req: IncomingMessage, res: ServerResponse) => {
    const port = (server.address() as { port: number } | null)?.port ?? opts.port;
    if (!localHost(req.headers.host, port)) return send(res, 403, '{"error":"localhost only"}');
    // A request target the URL parser refuses (`//`, `http://`) is the asker's error, never the server's end (UI-36).
    let url: URL;
    try {
      url = new URL(req.url!, `http://${req.headers.host}`);
    } catch {
      return send(res, 400, '{"error":"bad request"}');
    }
    // Warm-up waits while a request (not the long-lived stream) is in flight, and just after one.
    if (url.pathname !== "/api/stream") {
      active++;
      res.once("close", () => {
        active--;
        lastAt = now();
      });
      lastAt = now();
    }
    const tool = toolAt(url.pathname);
    if (tool?.write) {
      // A change or token spend: only a POST from the page itself. Other sites can't add the header
      // without a CORS preflight, which this server never grants.
      if (req.method !== "POST") return send(res, 405, '{"error":"POST only"}');
      if (req.headers["x-wit"] !== "1" || (req.headers.origin && !localHost(req.headers.origin.replace(/^https?:\/\//, ""), port)))
        return send(res, 403, '{"error":"same-origin requests only"}');
      // A change may take a while (a scan, a folder dialog): its answer can be a promise.
      return readBody(req)
        .then((body) => {
          const input = { ...inputOf(url), ...body };
          if (badProject(input.project)) return send(res, 400, BAD);
          // A change is never kept, and drops every kept answer: what it changed may be in them.
          cache.clear();
          return Promise.resolve(ask(tool.name, input, { root: opts.root })).then((out) => send(res, 200, JSON.stringify(out)));
        })
        // A change Wit refused (the file changed, a home item, a lock) is a conflict, and one asked wrongly a bad request, not a server failure.
        .catch((e) => {
          const { message } = e as Error;
          send(res, /^Refused: /.test(message) ? 409 : /^Invalid: /.test(message) ? 400 : 500, JSON.stringify({ error: message }));
        });
    }
    if (req.method !== "GET") return send(res, 405, '{"error":"GET only"}');
    // The project checked is the one used: of a repeated parameter, the last that isn't empty (inputOf), as the tool reads it.
    const input = inputOf(url);
    if (badProject(input.project)) return send(res, 400, BAD);
    if (url.pathname === "/" || url.pathname === "/index.html")
      return send(res, 200, readFileSync(pagePath(), "utf8"), "text/html");
    if (url.pathname === "/api/stream") {
      const root = project((input.project as string | undefined) ?? opts.root).root;
      res.writeHead(200, {
        ...NO_FRAMING,
        "content-type": "text/event-stream",
        "cache-control": "no-store",
        connection: "keep-alive",
      });
      res.write(`event: hello\ndata: ${JSON.stringify({ root })}\n\n`);
      const c = { res, root };
      clients.add(c);
      watchProject(root);
      watchSpend();
      req.on("close", () => {
        clients.delete(c);
        unwatch(root);
      });
      return;
    }
    if (tool !== undefined) {
      if (!tool) return send(res, 404, '{"error":"no such tool"}');
      const { name } = tool;
      // A read refused for its input (`Invalid: …`, naming what it takes) is the asker's error.
      const failed = (e: unknown) => send(res, /^Invalid: /.test((e as Error).message) ? 400 : 500, JSON.stringify({ error: (e as Error).message }));
      try {
        // Whether a kept answer was shared (hit) or computed now (miss); nothing for a tool never kept.
        const cached: Record<string, string> = kept(name) ? { "x-wit-cache": cache.fresh(cacheKey(name, input, opts.root)) ? "hit" : "miss" } : {};
        // A read may answer later (History's in-process fill): it is awaited, as a write is.
        return Promise.resolve(read(name, input)).then((out) => send(res, 200, JSON.stringify(out), "application/json", cached), failed);
      } catch (e) {
        return failed(e);
      }
    }
    return send(res, 404, '{"error":"not found"}');
  };
  const server = createServer((req, res) => {
    // The backstop (UI-36): whatever a request's handling throws before its answer began (a store that can't be
    // opened, on the stream) is that request's 500, with the message, never the server's end. Once it has begun
    // there is no status left to send: the answer is cut off.
    try {
      route(req, res);
    } catch (e) {
      if (res.headersSent) return void res.destroy();
      send(res, 500, JSON.stringify({ error: (e as Error).message }));
    }
  });
  server.on("close", () => {
    warm.stop();
    clearInterval(poll);
    clearInterval(historyWatch);
    unheard();
    unbound?.();
    versions.close();
    clearInterval(beat);
    for (const list of watchers.values()) for (const w of list) w.close();
    spendWatch?.close();
  });
  return new Promise<typeof server>((ok, fail) => {
    server.once("error", fail);
    server.listen(opts.port, "127.0.0.1", () => {
      if (warming) warm.start(WARM_DELAY_MS);
      ok(server);
    });
  });
}
