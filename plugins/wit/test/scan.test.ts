// Scan: the one network module, the registries' adapters and the 7-day cache (DISC-2, DISC-5, PRIV-5). Never the real network.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { after, before, test } from "node:test";
import { httpGet, SCAN_HOSTS, TIMEOUT_MS } from "../src/collect/scan/net.ts";
import { githubFacts, marketplaceListings, mcpRegistry, npmSearch, perTopic, productListings, REVIEWED_MARKETPLACES, SCAN_SOURCES } from "../src/collect/scan/sources.ts";
import { catalogOf, freshness, MAX_LOOKUPS, readScan, scan, type Scanned, withRepoFacts } from "../src/collect/scan/catalog.ts";
import { listing } from "../src/improve/discover/listing.ts";
import { readSpend } from "../src/core/budget.ts";
import { PLUGIN } from "./hooks-helpers.ts";
import { fakeNet } from "./scan-helpers.ts";

const DAY = 86_400_000, NOW = Date.UTC(2026, 11, 5);
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-scan-")));
const saved = process.env.WIT_HOME;
before(() => (process.env.WIT_HOME = join(tmp, "home")));
after(() => {
  if (saved === undefined) delete process.env.WIT_HOME;
  else process.env.WIT_HOME = saved;
  rmSync(tmp, { recursive: true, force: true });
});

// @req PRIV-5
test("only one module reaches the network, no hook can import it, and it asks only the four registries", () => {
  const src = join(PLUGIN, "src");
  const files: string[] = [];
  const walk = (d: string) => readdirSync(d).forEach((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : f.endsWith(".ts") && files.push(join(d, f))));
  walk(src);
  const text = (f: string) => readFileSync(f, "utf8");
  const rel = (f: string) => relative(src, f);
  // A call of fetch, or a network built-in, appears only in the network module (the server only listens).
  for (const f of files) {
    if (rel(f) === join("collect", "scan", "net.ts")) continue;
    assert.ok(!/(^|[^.\w])fetch\s*\(|XMLHttpRequest|WebSocket/.test(text(f)), `${rel(f)} calls the network`);
    assert.ok(!/from "node:(https|http2|net|tls|dgram|dns)"/.test(text(f)), `${rel(f)} imports a network module`);
  }
  const importers = files.filter((f) => /from "[./]*(collect\/scan\/|\.\/)net\.ts"/.test(text(f))).map(rel).sort();
  assert.deepEqual(importers, [join("collect", "scan", "sources.ts"), join("surfaces", "discover.ts")]);
  assert.deepEqual(files.filter((f) => text(f).includes("globalThis.fetch")).map(rel), [join("surfaces", "discover.ts")]);
  // Nothing a hook loads leads to it: hooks import only their own folder.
  const hooks = files.filter((f) => rel(f).startsWith("hooks"));
  for (const f of hooks) for (const m of text(f).matchAll(/from "([^"]+)"/g)) assert.ok(m[1]!.startsWith("node:") || /^\.\/[\w-]+\.ts$/.test(m[1]!), `${rel(f)} imports ${m[1]}`);
  assert.deepEqual(SCAN_HOSTS, ["registry.modelcontextprotocol.io", "registry.npmjs.org", "api.npmjs.org", "api.github.com"]);
});

// @req PRIV-5 DISC-5
test("a request is an HTTPS GET to an allowed host: no credentials, no redirects, a generic agent, 10 seconds at most", async () => {
  const net = fakeNet({ "https://api.github.com/ok": { a: 1 }, "https://api.github.com/busy": 503 });
  let n = 0;
  const get = httpGet(net.fetch, () => n++);
  assert.deepEqual(await get("https://api.github.com/ok"), { a: 1 });
  const { init } = net.asked[0]!;
  assert.deepEqual([init.method, init.credentials, init.redirect, init.headers["user-agent"], init.signal instanceof AbortSignal, TIMEOUT_MS], ["GET", "omit", "error", "wit", true, 10_000]);
  await assert.rejects(get("https://api.github.com/busy"), (e: any) => e.status === 503 && /answered 503/.test(e.message));
  await assert.rejects(get("http://api.github.com/x"), /Refused: Wit doesn't ask api.github.com/);
  await assert.rejects(get("https://example.com/x"), /Refused: Wit doesn't ask example.com/);
  assert.deepEqual([n, net.asked.length], [2, 2], "a refused request is never made");
});

const SERVER = {
  server: { name: "io.github.acme/lint", title: "Acme Lint", description: "Lint review for pull requests", repository: { url: "https://github.com/Acme/lint" }, websiteUrl: "https://acme.dev", packages: [{ registryType: "npm", identifier: "@acme/lint", version: "1.2.0", environmentVariables: [{ name: "ACME_KEY", isSecret: true }, { name: "LEVEL" }] }] },
  _meta: { "io.modelcontextprotocol.registry/official": { status: "active", updatedAt: "2026-11-01T00:00:00Z" } },
};

// @req DISC-2
test("the MCP registry and npm become listings with their install steps and signals; one failing topic doesn't lose the others", async () => {
  const net = fakeNet({
    "https://registry.modelcontextprotocol.io/v0/servers?search=review": { servers: [SERVER, { server: { name: "com.example/remote", remotes: [{ type: "sse", url: "https://x/sse", headers: [{ name: "Auth", isSecret: true }] }] }, _meta: { "io.modelcontextprotocol.registry/official": { status: "deprecated" } } }, { server: { name: "com.example/py", packages: [{ registryType: "pypi", identifier: "ex-py" }] } }, { server: { name: "com.example/http", remotes: [{ type: "streamable-http", url: "https://y" }] } }, { server: { name: "com.example/odd", packages: [{ registryType: "oci", identifier: "x" }] } }, { server: { name: "com.example/py2", packages: [{ registryType: "pypi", identifier: "ex-py", version: "2" }] } }, { server: { name: "com.example/npm0", packages: [{ registryType: "npm", identifier: "z" }] } }, { server: { name: "com.example/bare" } }, { nope: 1 }, "junk"] },
    "https://registry.modelcontextprotocol.io/v0/servers?search=github": 500,
    "https://registry.modelcontextprotocol.io/v0/servers?search=empty": {},
    "https://registry.npmjs.org/-/v1/search?text=review": { objects: [{ package: { name: "@acme/lint", version: "1.2.0", description: "lint", keywords: ["mcp", 3], publisher: { username: "acme" }, links: { repository: "git+https://github.com/acme/lint.git", homepage: "https://acme.dev" }, license: "MIT", date: "2026-10-01" }, downloads: { monthly: 4000 } }, { package: { name: "bare" } }, { package: {} }] },
    "https://registry.npmjs.org/-/v1/search?text=empty": { objects: "x" },
  });
  const get = httpGet(net.fetch);
  const mcp = await mcpRegistry(get).list(["review", "github", "empty"]);
  const lint = mcp.find((l) => l.id === "mcp:io.github.acme/lint")!;
  assert.deepEqual([lint.name, lint.publisher, lint.repository, lint.install, lint.uninstall, lint.toolId, lint.npm], ["Acme Lint", "acme", "https://github.com/acme/lint", ["claude mcp add lint -- npx -y @acme/lint@1.2.0"], ["claude mcp remove lint"], "mcp:lint", "@acme/lint"]);
  assert.deepEqual([lint.signals.secrets, lint.signals.pinned, lint.signals.remote, lint.signals.archived, lint.signals.updatedAt], [["ACME_KEY"], true, false, false, Date.parse("2026-11-01T00:00:00Z")]);
  const by = Object.fromEntries(mcp.map((l) => [l.id, l]));
  assert.deepEqual([by["mcp:com.example/remote"]!.install, by["mcp:com.example/remote"]!.signals.remote, by["mcp:com.example/remote"]!.signals.archived, by["mcp:com.example/remote"]!.signals.secrets, by["mcp:com.example/remote"]!.publisher], [["claude mcp add --transport sse remote https://x/sse"], true, true, ["Auth"], "example.com"]);
  assert.deepEqual([by["mcp:com.example/py"]!.install, by["mcp:com.example/py"]!.signals.pinned], [["claude mcp add py -- uvx ex-py"], false]);
  assert.deepEqual(by["mcp:com.example/http"]!.install, ["claude mcp add --transport http http https://y"]);
  assert.deepEqual([by["mcp:com.example/odd"]!.install, by["mcp:com.example/odd"]!.signals.updatedAt], [[], null]);
  assert.deepEqual([by["mcp:com.example/py2"]!.install, by["mcp:com.example/npm0"]!.install, by["mcp:com.example/bare"]!.install, by["mcp:com.example/bare"]!.signals.remote], [["claude mcp add py2 -- uvx ex-py==2"], ["claude mcp add npm0 -- npx -y z"], [], null]);
  assert.equal(mcp.length, 8);
  const npm = await npmSearch(get).list(["review", "empty"]);
  assert.deepEqual(npm.map((l) => l.id), ["mcp:npm:@acme/lint", "mcp:npm:bare"]);
  assert.deepEqual([npm[0]!.install, npm[0]!.keywords, npm[0]!.signals.downloadsMonthly, npm[0]!.signals.license, npm[0]!.publisher], [["claude mcp add lint -- npx -y @acme/lint@1.2.0"], ["mcp"], 4000, "MIT", "acme"]);
  assert.deepEqual([npm[1]!.install, npm[1]!.signals.pinned, npm[1]!.signals.updatedAt], [["claude mcp add bare -- npx -y bare"], null, null]);
  assert.match(net.asked.find((a) => a.url.includes("npmjs"))!.url, /text=review%20keywords%3Amcp&size=20$/);
  await assert.rejects(mcpRegistry(get).list(["github"]), /answered 500/, "every topic failed");
  assert.deepEqual(await perTopic([], async () => []), []);
});

// @req DISC-2
test("GitHub gives a repository's stars, archive flag, last push and licence; a missing one is null", async () => {
  const net = fakeNet({ "https://api.github.com/repos/acme/lint": { stargazers_count: 120, archived: false, pushed_at: "2026-11-02T00:00:00Z", license: { spdx_id: "MIT" } }, "https://api.github.com/repos/acme/odd": { license: { spdx_id: "NOASSERTION" } }, "https://api.github.com/repos/acme/down": 500 });
  const facts = githubFacts(httpGet(net.fetch));
  assert.deepEqual(await facts("https://github.com/acme/lint"), { stars: 120, archived: false, pushedAt: Date.parse("2026-11-02T00:00:00Z"), license: "MIT" });
  assert.deepEqual(await facts("https://github.com/acme/odd"), { stars: null, archived: null, pushedAt: null, license: null });
  assert.equal(await facts("https://github.com/acme/gone"), null);
  assert.equal(await facts("https://gitlab.com/a/b"), null);
  await assert.rejects(facts("https://github.com/acme/down"), /answered 500/);
});

// @req DISC-2
test("this machine's catalogs: the AI products Wit reads, and the plugins of your Claude Code marketplaces", () => {
  const products = productListings();
  assert.ok(products.length >= 6 && products.every((l) => l.kind === "product" && l.toolId === l.id && l.install.length));
  const home = join(tmp, "claude");
  const market = (name: string, doc: unknown) => {
    const loc = join(tmp, "markets", name);
    mkdirSync(join(loc, ".claude-plugin"), { recursive: true });
    writeFileSync(join(loc, ".claude-plugin", "marketplace.json"), typeof doc === "string" ? doc : JSON.stringify(doc));
    return loc;
  };
  mkdirSync(join(home, "plugins"), { recursive: true });
  writeFileSync(join(home, "plugins", "known_marketplaces.json"), JSON.stringify({
    "claude-plugins-official": { installLocation: market("official", { plugins: [{ name: "review", description: "Code review", keywords: ["pr"], author: { name: "Anthropic" }, source: { source: "github", repo: "anthropics/review", sha: "abc" }, homepage: "h", license: "Apache-2.0" }, { nope: 1 }, "x"] }) },
    mine: { installLocation: market("mine", { plugins: [{ name: "lsp", source: { url: "https://gitlab.com/me/lsp.git" } }] }), source: { repo: "me/mine" } },
    mirror: { installLocation: market("mirror", { plugins: [{ name: "m", source: "./m" }] }), source: { repo: "anthropics/claude-plugins-official" } },
    broken: { installLocation: market("broken", "{ not json") },
    none: { installLocation: 5 },
    odd: "x",
  }));
  const l = marketplaceListings(home);
  assert.deepEqual(l.map((x) => x.id), ["plugin:claude-plugins-official/review", "plugin:mine/lsp", "plugin:mirror/m"]);
  assert.deepEqual([l[0]!.install, l[0]!.repository, l[0]!.publisher, l[0]!.signals.reviewed, l[0]!.signals.pinned, l[0]!.signals.license, l[0]!.toolId], [["claude plugin install review@claude-plugins-official"], "https://github.com/anthropics/review", "Anthropic", true, true, "Apache-2.0", "plugin:review"]);
  assert.deepEqual([l[1]!.repository, l[1]!.signals.reviewed, l[1]!.signals.pinned, l[1]!.summary, l[1]!.homepage, l[1]!.signals.license], ["https://gitlab.com/me/lsp", null, null, "", null, null]);
  assert.equal(l[2]!.signals.reviewed, true, "a copy of the official marketplace");
  // Which marketplaces review their plugins is data, not a check in the code.
  assert.deepEqual(REVIEWED_MARKETPLACES.map((r) => r.name), ["claude-plugins-official"]);
  const mineReviewed = marketplaceListings(home, [{ name: "mine", repo: "me/elsewhere" }]);
  assert.deepEqual(mineReviewed.map((x) => x.signals.reviewed), [null, true, null], "only the marketplaces listed as reviewed");
  assert.deepEqual(marketplaceListings(home, [{ name: "x", repo: "me/mine" }]).map((x) => x.signals.reviewed), [null, true, null], "or known by their repository");
  assert.deepEqual(marketplaceListings(join(tmp, "nobody")), []);
  writeFileSync(join(home, "plugins", "known_marketplaces.json"), "[1]");
  assert.deepEqual(marketplaceListings(home), []);
});

// @req DISC-5
test("a scan asks every registry, looks up at most 30 repositories (none fresh within a week), caches for 7 days and records its requests", async () => {
  assert.equal(readScan(), null);
  assert.deepEqual(freshness(null, NOW, ["review"]), { fetchedAt: null, stale: true });
  const repos = Array.from({ length: 40 }, (_, i) => `https://github.com/a/r${i}`);
  let lookups = 0;
  const ok = { id: "ok", label: "OK", list: async (t: string[]) => [listing({ id: `mcp:${t[0]}`, kind: "mcp", name: t[0]!, source: "ok", repository: repos[0] })] };
  const bad = { id: "bad", label: "Bad", list: async () => Promise.reject(new Error("down")) };
  const odd = { id: "odd", label: "Odd", list: async () => Promise.reject("plain") };
  const first = await scan(["review"], { sources: [ok, bad, odd], now: NOW, requests: () => 7, pick: () => [...repos, repos[0]!], repos: async (r) => (lookups++, r.endsWith("r1") ? null : r.endsWith("r2") ? Promise.reject(new Error("rate limited")) : { stars: 5, archived: false, pushedAt: NOW, license: null }) });
  assert.equal(lookups, MAX_LOOKUPS);
  assert.deepEqual(first.sources.map((s) => [s.id, s.ok, s.listings, s.error]), [["ok", true, 1, null], ["bad", false, 0, "down"], ["odd", false, 0, "plain"], ["github", false, 28, "rate limited"]]);
  assert.deepEqual([Object.keys(first.repos).length, first.requests, first.topics], [28, 7, { review: NOW }]);
  assert.deepEqual(readScan()!.listings.map((l) => l.id), ["mcp:review"]);
  assert.deepEqual(readSpend().map((s) => [s.part, s.usd, s.count, s.tokens, s.est]), [["scan", 0, 7, 0, false]], "requests, not model tokens (BUD-7)");
  assert.deepEqual(freshness(readScan(), NOW + 6 * DAY, ["review"]), { fetchedAt: NOW, stale: false });
  assert.deepEqual(freshness(readScan(), NOW + 8 * DAY, ["review"]).stale, true);
  assert.deepEqual(freshness(readScan(), NOW, ["other"]), { fetchedAt: null, stale: true });
  assert.deepEqual(freshness(readScan(), NOW, []), { fetchedAt: NOW, stale: false });
  lookups = 0;
  const second = await scan(["github"], { sources: [], now: NOW + DAY, requests: () => 0, pick: () => repos.slice(0, 31), repos: async () => (lookups++, { stars: 1, archived: null, pushedAt: null, license: null }), maxLookups: 5 });
  assert.equal(lookups, 3, "the 28 found a day ago are fresh: only r1, r2 and r30 are asked");
  assert.deepEqual([second.topics, second.listings.length, second.sources.at(-1)!.ok], [{ review: NOW, github: NOW + DAY }, 1, true]);
  writeFileSync(join(tmp, "home", "scan.json"), '{"fetchedAt":"x"}');
  assert.equal(readScan(), null);
});

// @req DISC-2
test("a repository's facts fill a listing in; a monorepo lends none of its listings its stars", () => {
  const l = listing({ id: "a", kind: "plugin", name: "a", source: "s", repository: "https://github.com/m/r", signals: { updatedAt: 5, archived: false } });
  assert.equal(withRepoFacts(l, undefined), l);
  assert.deepEqual(withRepoFacts(l, { stars: 9, archived: true, pushedAt: 3, license: "MIT" }).signals, { ...l.signals, stars: 9, archived: true, updatedAt: 5, license: "MIT" });
  assert.deepEqual(withRepoFacts({ ...l, signals: { ...l.signals, updatedAt: null, archived: null } }, { stars: null, archived: null, pushedAt: 3, license: null }).signals.updatedAt, 3);
  assert.deepEqual(withRepoFacts(l, { stars: null, archived: null, pushedAt: null, license: null }).signals.updatedAt, 5);
  assert.deepEqual(withRepoFacts(l, { stars: null, archived: null, pushedAt: 9, license: null }).signals.updatedAt, 9);
  const scanned: Scanned = { fetchedAt: NOW, topics: {}, sources: [], requests: 0, listings: [], repos: { "https://github.com/m/r": { stars: 50, archived: false, pushedAt: 1, license: null, at: NOW }, "https://github.com/s/r": { stars: 7, archived: false, pushedAt: 1, license: null, at: NOW } } };
  const two = [l, listing({ id: "b", kind: "plugin", name: "b", source: "s", repository: "https://github.com/m/r" }), listing({ id: "c", kind: "plugin", name: "c", source: "s", repository: "https://github.com/s/r" }), listing({ id: "d", kind: "plugin", name: "d", source: "s" })];
  assert.deepEqual(catalogOf([two], scanned).map((x) => x.signals.stars), [null, null, 7, null]);
  assert.equal(catalogOf([two], null).length, 4);
});

// @req DISC-8
test("every registry source keeps the CatalogSource contract: one host, topics encoded, odd answers skipped, fails only when every topic fails", async () => {
  assert.equal(SCAN_SOURCES.length, 2);
  const ids = new Set<string>();
  for (const make of SCAN_SOURCES) {
    const asked: string[] = [];
    const odd = make(async (u) => (asked.push(u), { servers: [null, 7, { server: {} }], objects: ["x", { package: { name: 3 } }] }));
    assert.ok(odd.id && odd.label, "an id and a label");
    assert.ok(!ids.has(odd.id), "ids are unique");
    ids.add(odd.id);
    assert.deepEqual(await odd.list(["a b&c", "lsp"]), [], `${odd.id}: rows it can't read are skipped, not thrown`);
    assert.equal(asked.length, 2, `${odd.id}: one request a topic`);
    assert.ok(asked.every((u) => new URL(u).protocol === "https:" && SCAN_HOSTS.includes(new URL(u).hostname)), `${odd.id}: only the allowed hosts, over HTTPS`);
    assert.ok(asked[0]!.includes(encodeURIComponent("a b&c")), `${odd.id}: the topic is encoded`);
    assert.deepEqual(await make(async () => null).list(["x"]), [], `${odd.id}: an empty answer is no listings`);
    assert.deepEqual(await make(async () => { throw new Error("down"); }).list([]), [], `${odd.id}: no topics, no requests`);
    await assert.rejects(make(async () => { throw new Error("down"); }).list(["x", "y"]), /down/, `${odd.id}: every topic failing is an error`);
    let n = 0;
    const half = make(async () => { if (n++ === 0) throw new Error("down"); return null; });
    assert.deepEqual(await half.list(["x", "y"]), [], `${odd.id}: one topic failing still answers`);
  }
});
