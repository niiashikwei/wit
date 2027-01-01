/**
 * `wit serve`'s shared answers (PERF-5) over the local HTTP API: the seeded project served as
 * `wit serve` serves it (answers kept 10 s, warm-up on), by its own server process on the real clock
 * (req-flow-cache-serve.ts), so the window really lapses. The `x-wit-cache` header says whether an
 * answer was shared (hit) or computed (miss): the same tool, project and input share one answer and
 * any other input is computed; warm-up has the default scope's slow answers ready shortly after start
 * while the first request is answered at once; a write, and new transcript lines on disk, drop every
 * kept answer; writes and tools never kept carry no header; an answer is computed again after 10 s.
 *
 * Run: npm run build && npx playwright test req-flow-cache
 */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { get, type ClientRequest } from "node:http";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { APIRequestContext } from "@playwright/test";
import { slug } from "../../src/core/paths.ts";
import { WARM_DELAY_MS, WARM_INPUTS } from "../../src/surfaces/warm.ts";
import { openPage, uiTest, type Suite } from "./fixtures.ts";

const test = uiTest("wit-req-cache");
const WINDOW_MS = 10_000;

/** Starts the cached server on the worker's seeded project; resolves with its base URL and a stop. */
function serveCached(S: Suite): Promise<{ base: string; startedAt: number; stop: () => void }> {
  const startedAt = Date.now();
  const child: ChildProcess = spawn(process.execPath, ["--no-warnings", join(import.meta.dirname, "req-flow-cache-serve.ts")], { env: S.env, stdio: ["ignore", "pipe", "pipe"] });
  return new Promise((ok, fail) => {
    let out = "";
    let err = "";
    child.stdout!.on("data", (c) => {
      out += c;
      const m = out.match(/port (\d+)/);
      if (m) ok({ base: `http://localhost:${m[1]}/`, startedAt, stop: () => child.kill() });
    });
    child.stderr!.on("data", (c) => (err += c));
    child.once("exit", (code) => fail(new Error(`the cached server exited (${code}) before listening:\n${err}`)));
  });
}

/** A GET of the API: its cache header (undefined when the tool is never kept) and body. */
async function read(request: APIRequestContext, base: string, path: string) {
  const r = await request.get(base + path);
  assert.equal(r.status(), 200, `${path}: ${await r.text()}`);
  return { cache: r.headers()["x-wit-cache"], body: await r.json() };
}

/** Asks until the header is `want` (each ask between), at most `capMs`; returns when it was seen. */
async function until(request: APIRequestContext, base: string, path: string, want: string, capMs: number) {
  const end = Date.now() + capMs;
  const seen: string[] = [];
  while (Date.now() < end) {
    const { cache } = await read(request, base, path);
    seen.push(String(cache));
    if (cache === want) return { at: Date.now(), seen };
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`${path} never answered ${want} in ${capMs} ms (saw ${seen.join(",")})`);
}

/** An open live stream, so the server watches the project's transcripts. */
function stream(base: string): Promise<ClientRequest> {
  return new Promise((ok, fail) => {
    const req = get(`${base}api/stream`, (res) => res.once("data", () => ok(req)));
    req.once("error", fail);
  });
}

// One not warmed (warm-up asks for range 7d): its hits come only from callers sharing it.
const Q30 = "api/wit_quality?range=30d";

// @req PERF-5
test("the same tool, project and input share one answer for 10 s (miss, then hit); another input is computed; a tool never kept has no header", async ({ S, request }) => {
  const srv = await serveCached(S);
  try {
    const first = await read(request, srv.base, Q30);
    assert.equal(first.cache, "miss");
    const second = await read(request, srv.base, Q30);
    assert.equal(second.cache, "hit");
    assert.deepEqual(second.body, first.body, "the kept answer is the one computed");
    // The project named outright, and the same input in another order, are the same key.
    assert.equal((await read(request, srv.base, `api/wit_quality?project=${encodeURIComponent(S.root)}&range=30d`)).cache, "hit");
    assert.equal((await read(request, srv.base, "api/wit_tasks?sort=tokens&range=30d")).cache, "miss");
    assert.equal((await read(request, srv.base, "api/wit_tasks?range=30d&sort=tokens")).cache, "hit");
    // Another input is another computation.
    assert.equal((await read(request, srv.base, "api/wit_quality?range=90d")).cache, "miss");
    // wit_status (cheap, read every 10 s) is never kept: no header at all.
    assert.equal((await read(request, srv.base, "api/wit_status")).cache, undefined);
    assert.equal((await read(request, srv.base, "api/wit_status")).cache, undefined);
  } finally {
    srv.stop();
  }
});

// @req PERF-5
test("the first request is answered at once, not after warm-up; a second after start the default scope's slow answers are warmed and shared, the Code tab's own read among them", async ({ S, request }) => {
  // The Code tab's read of its structure, as the page sends it (from the suite's own server).
  const { page, requests } = await openPage(S, "#code");
  const code = requests.find((u) => u.includes("/api/wit_codebase"))!.slice(S.base.length);
  await page.close();
  const srv = await serveCached(S);
  try {
    // The very first request, before warm-up's delay: computed for it (a miss), not left waiting for a warm-up round.
    const t0 = Date.now();
    const [tool, input] = WARM_INPUTS[0]!;
    const path = `api/${tool}?${new URLSearchParams(input)}`;
    assert.equal((await read(request, srv.base, path)).cache, "miss");
    assert.ok(Date.now() - t0 < WARM_DELAY_MS + 5_000, "answered without waiting on a warm-up round");
    // Warm-up then computes the rest in the background: Overview's other slow answer is shared without anyone asking for it first.
    const [tool2, input2] = WARM_INPUTS[1]!;
    const path2 = `api/${tool2}?${new URLSearchParams(input2)}`;
    // Quiet for the delay and a step (requests in flight hold warm-up back), then one look.
    await new Promise((r) => setTimeout(r, WARM_DELAY_MS + 3_000));
    assert.equal((await read(request, srv.base, path2)).cache, "hit", `${tool2} was warmed`);
    assert.equal((await read(request, srv.base, code)).cache, "hit", `${code} was warmed`);
  } finally {
    srv.stop();
  }
});

// @req PERF-5
test("a write is never kept and drops every kept answer", async ({ S, request }) => {
  const srv = await serveCached(S);
  try {
    await read(request, srv.base, Q30);
    assert.equal((await read(request, srv.base, Q30)).cache, "hit");
    const w = await request.post(`${srv.base}api/wit_prompts_reset`, { headers: { "x-wit": "1", "content-type": "application/json" }, data: { forget: false } });
    assert.equal(w.status(), 200, await w.text());
    assert.equal(w.headers()["x-wit-cache"], undefined, "a write is never kept");
    assert.equal((await read(request, srv.base, Q30)).cache, "miss", "the write dropped the kept answer");
  } finally {
    srv.stop();
  }
});

// @req PERF-5
test("new transcript lines on disk drop every kept answer", async ({ S, request }) => {
  const srv = await serveCached(S);
  const live = await stream(srv.base);
  try {
    await read(request, srv.base, Q30);
    assert.equal((await read(request, srv.base, Q30)).cache, "hit");
    // A new session in the project's transcripts folder: the server reads its lines and drops what it kept.
    const dir = join(S.tmp, "claude", "projects", slug(S.root));
    mkdirSync(dir, { recursive: true });
    const id = `cache-${Date.now()}`;
    writeFileSync(join(dir, `${id}.jsonl`), `${JSON.stringify({ sessionId: id, cwd: S.root, type: "user", timestamp: new Date().toISOString(), uuid: `${id}-u`, message: { role: "user", content: "one more prompt" } })}\n`);
    const { seen } = await until(request, srv.base, Q30, "miss", 8_000);
    assert.ok(seen.slice(0, -1).every((c) => c === "hit"), `kept until the change was read: ${seen.join(",")}`);
  } finally {
    live.destroy();
    srv.stop();
  }
});

// @req PERF-5
test("a kept answer lasts 10 s, then is computed again", async ({ S, request }) => {
  const srv = await serveCached(S);
  try {
    const t0 = Date.now();
    assert.equal((await read(request, srv.base, Q30)).cache, "miss");
    const computed = Date.now();
    const { at, seen } = await until(request, srv.base, Q30, "miss", WINDOW_MS + 8_000);
    assert.ok(seen.slice(0, -1).every((c) => c === "hit") && seen.length > 1, `hits until it lapsed: ${seen.join(",")}`);
    // Kept from when it was computed (between t0 and `computed`) for 10 s.
    assert.ok(at - t0 >= WINDOW_MS - 50, `computed again only after the window (${at - t0} ms)`);
    assert.ok(at - computed <= WINDOW_MS + 5_000, `computed again soon after the window (${at - computed} ms)`);
  } finally {
    srv.stop();
  }
});
