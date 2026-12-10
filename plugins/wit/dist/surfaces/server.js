/**
 * The dashboard's web server: the page, a JSON API over the same questions as the MCP server, and
 * a live stream that says when something new was written (Server-Sent Events, pushed as Claude
 * Code writes its transcripts, and as Wit's own spend log grows, BUD-11). It listens on 127.0.0.1 only and answers only requests addressed
 * to localhost, so other machines and other web pages can't read it.
 */
import { existsSync, mkdirSync, readFileSync, statSync, watch,                } from "node:fs";
import { createServer,                                           } from "node:http";
import { isAbsolute, join } from "node:path";
import { answer, project, refresh, TOOLS } from "./api.js";
import { logDirs, projectDirs, witHome } from "../core/paths.js";

/** The page: web/dashboard.html next to src/ (or dist/), two levels up from src/surfaces/. */
export function pagePath(from = import.meta.dirname)         {
  for (const p of [
    join(from, "..", "..", "web", "dashboard.html"),
    join(from, "..", "..", "..", "web", "dashboard.html"),
  ])
    if (existsSync(p)) return p;
  throw new Error("web/dashboard.html is missing");
}

/** Whether a request is addressed to this machine: blocks DNS-rebinding pages from reading the API. */
export function localHost(host                    , port        )          {
  if (!host) return false;
  return [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`].includes(host.toLowerCase());
}

/** The tool input from a query string: plain params, and `kind`, `name`, `session`… as given. */
export function inputOf(url     )                          {
  const input                          = {};
  for (const [k, v] of url.searchParams) if (v !== "") input[k] = v;
  return input;
}

/** A project asked for that isn't an existing absolute folder (PRIV-6); empty or none means the server's own. */
export const badProject = (v         ) => typeof v === "string" && v !== "" && !(isAbsolute(v) && statSync(v, { throwIfNoEntry: false })?.isDirectory());
const BAD_PROJECT = '{"error":"The project must be an existing folder, given as an absolute path."}';

/** A POST's JSON body as an object (at most 64 KB); anything else is an empty one. */
export function readBody(req                 )                                   {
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

                                                    

                               
               
               
                                          
                      
                                                                                 
                  
                  
 

export function serveWeb(opts              ) {
  const clients = new Set        ();
  const watchers = new Map                     ();
  const timers = new Map                        ();

  /** Reads what's new for a project and tells its open pages. */
  const push = (root        ) => {
    let lines = 0;
    try {
      lines = refresh(project(root), 0);
    } catch {
      return;
    }
    const msg = `event: changed\ndata: ${JSON.stringify({ lines, at: Date.now() })}\n\n`;
    for (const c of clients) if (c.root === root) c.res.write(msg);
  };
  const soon = (root        ) => {
    clearTimeout(timers.get(root));
    timers.set(
      root,
      setTimeout(() => push(root), opts.debounceMs ?? 750),
    );
  };
  /** Watches the project's transcript folders and hook logs once, for as long as a page is open. */
  const watchProject = (root        ) => {
    if (watchers.has(root)) return;
    const list              = [];
    for (const dir of [...projectDirs(root), ...logDirs(root)])
      try {
        list.push(watch(dir, { recursive: true }, () => soon(root)));
      } catch {
        /* a folder that vanished: the poll below still catches up */
      }
    watchers.set(root, list);
  };
  /**
   * Wit's spend log (hook injections, judges, benchmark runs, scans) is one for every project: a line
   * added there tells every open page, so Wit's own tokens move without a reload (BUD-11).
   */
  let spendWatch                   = null;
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
  const unwatch = (root        ) => {
    if ([...clients].some((c) => c.root === root)) return;
    for (const w of watchers.get(root) ) w.close();
    watchers.delete(root);
  };
  // A slow poll as well: fs.watch can miss events (network drives, some Linux setups).
  const poll = setInterval(() => {
    for (const root of new Set([...clients].map((c) => c.root))) push(root);
  }, opts.pollMs ?? 15_000).unref();
  const beat = setInterval(() => {
    for (const c of clients) c.res.write(": keep-alive\n\n");
  }, opts.beatMs ?? 25_000).unref();

  const send = (res                , status        , body        , type = "application/json") => {
    res.writeHead(status, {
      "content-type": `${type}; charset=utf-8`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    });
    res.end(body);
  };

  const server = createServer((req                 , res                ) => {
    const port = (server.address()                           )?.port ?? opts.port;
    if (!localHost(req.headers.host, port)) return send(res, 403, '{"error":"localhost only"}');
    const url = new URL(req.url , `http://${req.headers.host}`);
    const write = TOOLS.find((t) => t.write && url.pathname === `/api/${t.name}`);
    if (write) {
      // A change or token spend: only a POST from the page itself. Other sites can't add the header
      // without a CORS preflight, which this server never grants.
      if (req.method !== "POST") return send(res, 405, '{"error":"POST only"}');
      if (req.headers["x-wit"] !== "1" || (req.headers.origin && !localHost(req.headers.origin.replace(/^https?:\/\//, ""), port)))
        return send(res, 403, '{"error":"same-origin requests only"}');
      // A change may take a while (a scan, a folder dialog): its answer can be a promise.
      return readBody(req)
        .then((body) => {
          const input = { ...inputOf(url), ...body };
          if (badProject(input.project)) return send(res, 400, BAD_PROJECT);
          return Promise.resolve(answer(write.name, input, { root: opts.root })).then((out) => send(res, 200, JSON.stringify(out)));
        })
        .catch((e) => send(res, 500, JSON.stringify({ error: (e         ).message })));
    }
    if (req.method !== "GET") return send(res, 405, '{"error":"GET only"}');
    if (badProject(url.searchParams.get("project"))) return send(res, 400, BAD_PROJECT);
    if (url.pathname === "/" || url.pathname === "/index.html")
      return send(res, 200, readFileSync(pagePath(), "utf8"), "text/html");
    if (url.pathname === "/api/stream") {
      const root = project(url.searchParams.get("project") || opts.root).root;
      res.writeHead(200, {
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
    const m = url.pathname.match(/^\/api\/([a-z_]+)$/);
    if (m) {
      const name = m[1] .startsWith("wit_") ? m[1]  : `wit_${m[1]}`;
      if (!TOOLS.some((t) => t.name === name)) return send(res, 404, '{"error":"no such tool"}');
      try {
        return send(res, 200, JSON.stringify(answer(name, inputOf(url), { root: opts.root })));
      } catch (e) {
        return send(res, 500, JSON.stringify({ error: (e         ).message }));
      }
    }
    return send(res, 404, '{"error":"not found"}');
  });
  server.on("close", () => {
    clearInterval(poll);
    clearInterval(beat);
    for (const list of watchers.values()) for (const w of list) w.close();
    spendWatch?.close();
  });
  return new Promise               ((ok, fail) => {
    server.once("error", fail);
    server.listen(opts.port, "127.0.0.1", () => ok(server));
  });
}
