// The endpoints-node detector family (CODE-16, plan §5 Detectors): a pure, linear, never-throwing
// JavaScript and TypeScript lexer, the Express, Fastify, Hono, Koa and NestJS endpoints and mounts read
// from its tokens, and the pure resolver that joins mounts across a project's files. It is measured on its
// sealed held-out corpus (`test/corpus/endpoints-node/`) by the one accuracy gate, and stores only methods,
// route templates and names.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { type NodeRead, readEndpointsNode } from "../src/analyze/detectors/endpoints-node.ts";
import { lexJs } from "../src/analyze/detectors/endpoints-node-lexer.ts";
import { endpointKey, joinPath, resolveEndpoints } from "../src/analyze/detectors/endpoints-node-mounts.ts";
import { scanSource } from "../src/analyze/code/scan.ts";

const CORPUS = join(import.meta.dirname, "corpus", "endpoints-node");
const corpus = JSON.parse(readFileSync(join(CORPUS, "expect.json"), "utf8")) as CorpusExpect;
const fixtures = [...new Set([...corpus.positives, ...corpus.negatives].map((l) => l.fixture))].sort();

/** Every file under a fixture folder, as a `/`-separated path relative to it. */
const filesOf = (dir: string, prefix = ""): string[] =>
  readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesOf(dir, `${prefix}${e.name}/`) : [`${prefix}${e.name}`]));
const sources = (fixture: string) => filesOf(join(CORPUS, fixture)).map((path) => ({ path, text: readFileSync(join(CORPUS, fixture, path), "utf8") }));
const readAll = (files: { path: string; text: string }[]) => files.map(({ path, text }) => ({ path, read: readEndpointsNode(text, { path }) }));
const keysOf = (files: { path: string; text: string }[]) => resolveEndpoints(readAll(files)).map(endpointKey);
const keysIn = (text: string, path = "app.ts") => keysOf([{ path, text }]);

// @req CODE-16
test("the sealed endpoints-node corpus passes the detector gate: recall's and precision's Wilson 95% lower bounds are both at least 0.90", (t) => {
  const found = Object.fromEntries(fixtures.map((f) => [f, keysOf(sources(f))]));
  const score = scoreCorpus(corpus, found);
  const gate = accuracyGate(score);
  const fmt = (x: number | null) => (x === null ? "-" : x.toFixed(3));
  t.diagnostic(`recall ${fmt(gate.recall.value)} (lower ${fmt(gate.recall.lower)}), precision ${fmt(gate.precision.value)} (lower ${fmt(gate.precision.lower)}, n ${gate.precision.n})`);
  for (const [fw, c] of Object.entries(score.byFramework)) t.diagnostic(`${fw}: ${c.tp} of ${c.positives} found, ${c.fp} extra`);
  const list = (ms: { fixture: string; key: string }[]) => ms.map((m) => `  ${m.fixture}: ${m.key}`).join("\n");
  assert.ok(gate.pass, `${gate.reasons.join("; ")}\nmissed:\n${list(score.missed)}\nextra:\n${list(score.extra)}`);
});

// @req CODE-16
test("Express: routers from express(), Router() and express.Router(), shorthand methods, all, path arrays, route(path) chains, handler names, mounts and exports", () => {
  const text = `
import express, { Router } from 'express';
import users from './routes/users';
const { orders } = require('../lib/orders');
const app = express();
const api = Router();
const admin = express.Router({ mergeParams: true });
app.get('/', home);
app.get(['/a', '/b'], ab);
app.all('/any', (req, res) => res.end());
api.route('/items').get(items.list).post(auth, items.create);
api.delete('/items/:id', auth, wrap(items.remove));
admin.patch('/flags/:name', flags.set);
app.use('/api', api);
app.use('/admin', auth, admin);
app.use(users);
app.use('/orders', orders);
app.use('/v2', require('./v2'));
app.use('/x', express.static('x'));
module.exports = app;
export { api as apiRouter };`;
  const read = readEndpointsNode(text, { path: "src/app.ts" });
  const app = "src/app.ts#app";
  const api = "src/app.ts#api";
  assert.deepEqual(read.endpoints, [
    { method: "GET", path: "/", handler: "home", router: app },
    { method: "GET", path: "/a", handler: "ab", router: app },
    { method: "GET", path: "/b", handler: "ab", router: app },
    { method: "ALL", path: "/any", handler: null, router: app },
    { method: "GET", path: "/items", handler: "items.list", router: api },
    { method: "POST", path: "/items", handler: "items.create", router: api },
    { method: "DELETE", path: "/items/:id", handler: null, router: api },
    { method: "PATCH", path: "/flags/:name", handler: "flags.set", router: "src/app.ts#admin" },
  ]);
  assert.deepEqual(read.mounts, [
    { parent: app, prefix: "/api", child: api },
    { parent: app, prefix: "/admin", child: "src/app.ts#admin" },
    { parent: app, prefix: "", child: "@src/routes/users#default" },
    { parent: app, prefix: "/orders", child: "@lib/orders#orders" },
    { parent: app, prefix: "/v2", child: "@src/v2#default" },
  ]);
  assert.deepEqual(read.bases, []);
  assert.deepEqual(read.exports, [
    { name: "default", router: app },
    { name: "apiRouter", router: api },
  ]);
  assert.deepEqual(resolveEndpoints([{ path: "src/app.ts", read }]).map(endpointKey), [
    "GET /", "GET /a", "GET /b", "ALL /any", "GET /api/items", "POST /api/items", "DELETE /api/items/:id", "PATCH /admin/flags/:name",
  ]);
});

// @req CODE-16
test("Express registrars: a function exported with an app parameter is a router, and calling it with the app mounts it", () => {
  const files = [
    { path: "index.js", text: "const express = require('express');\nconst app = express();\nrequire('./routes')(app);\nconst legacy = require('./legacy');\nlegacy(app);\nsetup(app);\nfunction setup(app) { app.get('/local', h); }" },
    { path: "routes/index.js", text: "module.exports = function routes(app) {\n  app.get('/accounts', accounts.list);\n};" },
    { path: "legacy.js", text: "module.exports = (app) => app.get('/v0', old);" },
    { path: "client.js", text: "export async function load(api) { return api.get('/users', { params }); }\nexports.list = (req, res) => res.json([]);" },
  ];
  assert.deepEqual(readEndpointsNode(files[0]!.text, { path: "index.js" }).mounts, [
    { parent: "index.js#app", prefix: "", child: "@routes#default" },
    { parent: "index.js#app", prefix: "", child: "@legacy#default" },
    { parent: "index.js#app", prefix: "", child: "index.js#setup" },
  ]);
  assert.deepEqual(readEndpointsNode(files[1]!.text, { path: "routes/index.js" }), {
    endpoints: [{ method: "GET", path: "/accounts", handler: "accounts.list", router: "routes/index.js#default" }],
    mounts: [],
    bases: [],
    exports: [{ name: "default", router: "routes/index.js#default" }],
  });
  assert.deepEqual(keysOf(files), ["GET /local", "GET /accounts", "GET /v0"]);
});

// @req CODE-16
test("Fastify: fastify() and require('fastify')(), plugin functions (exported, typed, fastify-plugin wrapped, registered inline), route({method, url}), options objects, generics and register prefixes", () => {
  const plugin = `
import type { FastifyInstance } from 'fastify';
import admin from './admin';
export default async function users(fastify: FastifyInstance) {
  fastify.get('/', list);
  fastify.get<{ Params: { id: string } }>('/:id', { schema }, show);
  fastify.route({ method: ['POST', 'PUT'], url: '/:id', handler: save });
  fastify.route({ method: 'DELETE', path: '/:id', handler });
  fastify.register(admin, { prefix: '/admin' });
  fastify.register(async (scoped) => { scoped.get('/me', { handler: me.show }); }, { prefix: 'self' });
  fastify.get('/search', { handler: search.run, schema });
  fastify.db.get('users');
}`;
  const read = readEndpointsNode(plugin, { path: "routes/users.ts" });
  const me = "routes/users.ts#default";
  const scoped = `routes/users.ts#@${plugin.indexOf("register(async") + "register".length}`;
  assert.deepEqual(read.endpoints, [
    { method: "GET", path: "/", handler: "list", router: me },
    { method: "GET", path: "/:id", handler: "show", router: me },
    { method: "POST", path: "/:id", handler: "save", router: me },
    { method: "PUT", path: "/:id", handler: "save", router: me },
    { method: "DELETE", path: "/:id", handler: "handler", router: me },
    { method: "GET", path: "/me", handler: "me.show", router: scoped },
    { method: "GET", path: "/search", handler: "search.run", router: me },
  ]);
  assert.deepEqual(read.mounts, [
    { parent: me, prefix: "/admin", child: "@routes/admin#default" },
    { parent: me, prefix: "self", child: scoped },
  ]);
  assert.deepEqual(read.exports, [{ name: "default", router: me }]);

  const server = `
const fastify = require('fastify')({ logger: true });
const fp = require('fastify-plugin');
fastify.register(require('./routes/users'), { prefix: '/users' });
fastify.register(require('@fastify/cors'), { origin: '*' });
fastify.register(local);
fastify.get('/', root);
async function local(f) { f.get('/local', h); }
module.exports.health = fp(async function (instance) { instance.head('/ping', ping); });`;
  const files = [
    { path: "server.js", text: server },
    { path: "routes/users.ts", text: plugin },
    { path: "routes/admin.js", text: "async function admin(app) { app.delete('/cache', purge); }\nmodule.exports = admin;" },
  ];
  assert.deepEqual(keysOf(files), [
    "GET /", "GET /local", "HEAD /ping", "GET /users", "GET /users/:id", "POST /users/:id", "PUT /users/:id", "DELETE /users/:id", "GET /users/self/me", "GET /users/search", "DELETE /users/admin/cache",
  ]);
});

// @req CODE-16
test("Hono: new Hono() with type arguments, chained methods, on(methods, paths), basePath on a new app and derived from one, and route(path, app) mounts", () => {
  const text = `
import { Hono } from 'hono';
import books from './books';
const app = new Hono<{ Bindings: Env }>().basePath('/api');
const v1 = app.basePath('/v1');
app.get('/', (c) => c.text('hi')).post('/echo', echo);
app.on('PURGE', '/cache', purge);
app.on(['GET', 'HEAD'], ['/x', '/y'], xy);
v1.route('/books', books);
export const sub = new Hono().get('/s', s).route('/deep', books);
app.use('*', logger());
export default app;`;
  const read = readEndpointsNode(text, { path: "index.ts" });
  assert.deepEqual(read.endpoints, [
    { method: "GET", path: "/", handler: null, router: "index.ts#app" },
    { method: "POST", path: "/echo", handler: "echo", router: "index.ts#app" },
    { method: "PURGE", path: "/cache", handler: "purge", router: "index.ts#app" },
    { method: "GET", path: "/x", handler: "xy", router: "index.ts#app" },
    { method: "GET", path: "/y", handler: "xy", router: "index.ts#app" },
    { method: "HEAD", path: "/x", handler: "xy", router: "index.ts#app" },
    { method: "HEAD", path: "/y", handler: "xy", router: "index.ts#app" },
    { method: "GET", path: "/s", handler: "s", router: "index.ts#sub" },
  ]);
  assert.deepEqual(read.mounts, [
    { parent: "index.ts#app", prefix: "/v1", child: "index.ts#v1" },
    { parent: "index.ts#v1", prefix: "/books", child: "@books#default" },
    { parent: "index.ts#sub", prefix: "/deep", child: "@books#default" },
  ]);
  assert.deepEqual(read.bases, [{ router: "index.ts#app", prefix: "/api" }]);
  assert.deepEqual(read.exports, [
    { name: "sub", router: "index.ts#sub" },
    { name: "default", router: "index.ts#app" },
  ]);
  const books = { path: "books.ts", text: "import { Hono } from 'hono';\nconst app = new Hono();\napp.get('/:id', show);\nexport default app;" };
  assert.deepEqual(keysOf([{ path: "index.ts", text }, books]), [
    "GET /api", "POST /api/echo", "PURGE /api/cache", "GET /api/x", "GET /api/y", "HEAD /api/x", "HEAD /api/y", "GET /s", "GET /api/v1/books/:id", "GET /deep/:id",
  ]);
});

// @req CODE-16
test("Koa: new Router() with a prefix, prefix(), named routes, del, all, chained methods, and use(child.routes()) mounts from the app and between routers", () => {
  const text = `
const Koa = require('koa');
const Router = require('@koa/router');
const app = new Koa();
const router = new Router({ prefix: '/api' });
const nested = new Router();
const other = new Router();
other.prefix('/o');
router.get('/', index).post('/', create);
router.get('item', '/items/:id', show);
router.del('/items/:id', remove);
router.all('/any', any);
nested.get('/n', n);
other.get('/p', p);
router.use('/nested', nested.routes(), nested.allowedMethods());
router.use(require('./more').routes());
app.use(router.routes()).use(router.allowedMethods());
app.use(other.middleware());
module.exports = router;`;
  const read = readEndpointsNode(text, { path: "app.js" });
  assert.deepEqual(read.endpoints.map((e) => [e.method, e.path, e.handler, e.router]), [
    ["GET", "/", "index", "app.js#router"],
    ["POST", "/", "create", "app.js#router"],
    ["GET", "/items/:id", "show", "app.js#router"],
    ["DELETE", "/items/:id", "remove", "app.js#router"],
    ["ALL", "/any", "any", "app.js#router"],
    ["GET", "/n", "n", "app.js#nested"],
    ["GET", "/p", "p", "app.js#other"],
  ]);
  assert.deepEqual(read.mounts, [
    { parent: "app.js#router", prefix: "/nested", child: "app.js#nested" },
    { parent: "app.js#router", prefix: "", child: "@more#default" },
    { parent: "app.js#app", prefix: "", child: "app.js#router" },
    { parent: "app.js#app", prefix: "", child: "app.js#other" },
  ]);
  assert.deepEqual(read.bases, [
    { router: "app.js#router", prefix: "/api" },
    { router: "app.js#other", prefix: "/o" },
  ]);
  assert.deepEqual(keysIn(text, "app.js"), ["GET /api", "POST /api", "GET /api/items/:id", "DELETE /api/items/:id", "ALL /api/any", "GET /api/nested/n", "GET /o/p"]);
});

// @req CODE-16
test("NestJS: @Controller prefixes (none, a string, an array, {path}), method decorators with no path, a path or an array, handler names past other decorators and modifiers, and setGlobalPrefix", () => {
  const text = `
import { Controller, Get, Post, Delete, Put, HttpCode, UseGuards } from '@nestjs/common';
@ApiTags('users')
@Controller('users')
@UseGuards(Guard)
export class UsersController {
  constructor(private readonly svc: UsersService) {}
  @Get() list() { return this.svc.get('x'); }
  @Get([':id', 'by-id/:id']) show(@Param('id') id: string) {}
  @Post() @HttpCode(201) async create() {}
  @Delete(':id')
  @UseGuards(Guard)
  public async remove(@Param('id') id: string) {}
  helper() {}
}
@Controller({ path: 'admin', host: 'x' }) export class AdminController { @Put('x') put() {} }
@Controller(['a', 'b'])
export default class MultiController { @Get() g() {} }
@Controller() export class RootController { @Get() root() {} @Get(path) dynamic() {} }`;
  const read = readEndpointsNode(text, { path: "users.controller.ts" });
  const c = (name: string) => `users.controller.ts#${name}`;
  assert.deepEqual(read.endpoints, [
    { method: "GET", path: "", handler: "UsersController.list", router: c("UsersController") },
    { method: "GET", path: ":id", handler: "UsersController.show", router: c("UsersController") },
    { method: "GET", path: "by-id/:id", handler: "UsersController.show", router: c("UsersController") },
    { method: "POST", path: "", handler: "UsersController.create", router: c("UsersController") },
    { method: "DELETE", path: ":id", handler: "UsersController.remove", router: c("UsersController") },
    { method: "PUT", path: "x", handler: "AdminController.put", router: c("AdminController") },
    { method: "GET", path: "", handler: "MultiController.g", router: c("MultiController") },
    { method: "GET", path: "", handler: "RootController.root", router: c("RootController") },
  ]);
  assert.deepEqual(read.mounts, [
    { parent: "nest:", prefix: "users", child: c("UsersController") },
    { parent: "nest:", prefix: "admin", child: c("AdminController") },
    { parent: "nest:", prefix: "a", child: c("MultiController") },
    { parent: "nest:", prefix: "b", child: c("MultiController") },
    { parent: "nest:", prefix: "", child: c("RootController") },
  ]);
  const main = "async function bootstrap() {\n  const app = await NestFactory.create(AppModule);\n  app.setGlobalPrefix('v1');\n}";
  assert.deepEqual(readEndpointsNode(main, { path: "main.ts" }).bases, [{ router: "nest:", prefix: "v1" }]);
  assert.deepEqual(keysOf([{ path: "users.controller.ts", text }, { path: "main.ts", text: main }]), [
    "GET /v1/users", "GET /v1/users/:id", "GET /v1/users/by-id/:id", "POST /v1/users", "DELETE /v1/users/:id", "PUT /v1/admin/x", "GET /v1/a", "GET /v1/b", "GET /v1",
  ]);
});

// @req CODE-16
test("tricky negatives: one-argument gets, Maps, HTTP clients, supertest and inject, middleware, member receivers, routes in comments, strings, templates and regexes, and decorators that are commented out or outside a controller read as nothing", () => {
  const none: [string, string][] = [
    ["one-argument app.get", "const app = express(); app.get('env'); if (app.get('trust proxy')) x(); app.set('a', 'b');"],
    ["Map get and set", "const app = express(); const map = new Map(); map.get('/x'); map.set('/y', 1);"],
    ["axios", "import axios from 'axios'; axios.get('/users'); axios.post('/users', {}); const api = axios.create(); api.get('/x', {});"],
    ["fetch", "fetch('/api/x', { method: 'POST' });"],
    ["supertest", "const request = require('supertest'); const app = require('./app'); request(app).get('/x').expect(200); request.agent(app).delete('/y', {});"],
    ["line and block comments", "const app = express(); // app.get('/a', h)\n/* app.post('/b', h) */"],
    ["strings and templates", "const app = express(); const s = \"app.get('/a', h)\"; const t = `app.post('/b', h)`; const u = 'router.get(\"/c\", h)';"],
    ["a regex literal", "const app = express(); const re = /app.get('\\/a', h)/g; const n = 4 / 2;"],
    ["a dynamic template path", "const app = express(); app.get(`/users/${id}`, h);"],
    ["member receivers", "const app = express(); this.app.get('/a', h); server.app.get('/b', h); foo?.app.get('/c', h);"],
    ["a Router from another library", "import Router from 'vue-router'; const router = new Router({ routes }); router.get('/x', h);"],
    ["an exported client function", "export async function load(api) { return api.get('/users', { params }); }"],
    ["Koa context", "const app = new Koa(); app.use(async (ctx) => { ctx.get('x'); ctx.set('a', 'b'); ctx.throw(404, 'GET /x'); }); app.on('error', log);"],
    ["Fastify inject, decorate and hooks", "const fastify = Fastify(); fastify.inject({ method: 'GET', url: '/x' }); fastify.decorate('get', f); fastify.addHook('onRequest', f); fastify.inject().get('/y');"],
    ["a route-shaped object", "const fastify = Fastify(); const r = { method: 'GET', url: '/x', handler }; fastify.decorate('r', r);"],
    ["Hono context and test requests", "const app = new Hono(); app.use('*', async (c, next) => { c.get('user'); c.set('a', 1); await next(); }); app.notFound((c) => c.text('x')); app.request('/x', { method: 'POST' }); app.mount('/l', other.fetch);"],
    ["Express middleware and static files", "const app = express(); app.use(express.json()); app.use('/static', express.static('public')); app.use(cors());"],
    ["commented decorators", "@Controller('x') export class C {\n  // @Get('a')\n  a() {}\n  /* @Post('b') */ b() {}\n}"],
    ["a commented controller", "// @Controller('x')\nexport class C { @Get('a') a() {} }"],
    ["a route decorator outside a controller", "export class S { @Get('a') a() {} }"],
    ["other Nest decorators", "@Controller('x') export class C { @MessagePattern('a') a() {} @Header('a', 'b') b() {} @Cron('* * * * *') c() {} }"],
    ["a method decorator outside the class body", "@Controller('x') export class C { a() { const o = { @Get('z') b() {} }; } }"],
    ["a URL as a path", "const router = Router(); router.get('https://example.com/x', h);"],
    ["a non-literal path", "const router = Router(); router.get(BASE + '/x', h); router.get(path, h);"],
  ];
  for (const [what, text] of none) assert.deepEqual(keysIn(text), [], what);
});

// @req CODE-16
test("stores only methods, route templates and names: a planted secret in handlers, headers, defaults, client URLs, options and comments is never in the answer", () => {
  const secret = "SECRET-TOKEN-a1b2c3";
  const text = `
import express from 'express';
import axios from 'axios';
const app = express();
const key = process.env.API_KEY ?? '${secret}';
app.get('/users', (req, res) => res.set('Authorization', 'Bearer ${secret}').json({ k: '${secret}' }));
app.post('/login', auth('${secret}'), login);
app.use('/v1', basicAuth({ users: { admin: '${secret}' } }), v1);
axios.get('https://user:${secret}@api.example.com/x', { headers: { 'x-key': '${secret}' } });
app.get('https://user:${secret}@example.com/x', h);
const fastify = Fastify({ logger: { token: '${secret}' } });
fastify.route({ method: 'GET', url: '/r', handler, config: { token: '${secret}' } });
fastify.register(plugin, { prefix: '/p', token: '${secret}' });
// ${secret}
/* ${secret} */
@Controller('c')
export class C {
  @Get(':id') @Header('x-key', '${secret}') one(@Query('token') token = '${secret}') {}
}`;
  const read = readEndpointsNode(text, { path: "app.ts" });
  assert.ok(read.endpoints.length >= 4);
  const all = JSON.stringify([read, resolveEndpoints([{ path: "app.ts", read }])]);
  assert.ok(!all.includes("SECRET"), all);
});

// @req CODE-16
test("Unicode and poisoned names and templates are kept as data, paths capped at 256 characters and names at 128", () => {
  assert.deepEqual(keysIn("const app = express();\napp.get('/café/:naïve', h);\napp.get('/名前', h);\napp.get('/🙂', h);\nconst ルーター = express.Router();\nルーター.get('/r', h);\napp.use('/ü', ルーター);"), [
    "GET /café/:naïve", "GET /名前", "GET /🙂", "GET /ü/r",
  ]);
  assert.deepEqual(keysIn("const app = express();\napp.get('/<img src=x onerror=alert(1)>', h);\nconst __proto__ = express();\n__proto__.get('/p', constructor);"), [
    "GET /<img src=x onerror=alert(1)>", "GET /p",
  ]);
  const long = readEndpointsNode(`const app = express(); app.get('/${"x".repeat(10_000)}', h${"y".repeat(1000)});`).endpoints[0]!;
  assert.equal(long.path.length, 256);
  assert.equal(long.handler!.length, 128);
  assert.equal(readEndpointsNode("const app = express(); app.get('/a', h);").endpoints[0]!.router, "#app");
});

// @req CODE-16
test("the resolver joins prefixes across files through index modules and extensions, mounts a router twice, drops a mount that names no router, and keeps a cycle finite", () => {
  const read = (r: Partial<NodeRead>): NodeRead => ({ endpoints: [], mounts: [], bases: [], exports: [], ...r });
  const files = [
    { path: "src/app.ts", read: read({ mounts: [
      { parent: "src/app.ts#app", prefix: "/api/", child: "@src/routes#default" },
      { parent: "src/app.ts#app", prefix: "v2", child: "@src/routes/index#default" },
      { parent: "src/app.ts#app", prefix: "/m", child: "@src/middleware#auth" },
      { parent: "src/app.ts#app", prefix: "/x", child: "@src/missing#default" },
    ] }) },
    { path: "src/routes/index.js", read: read({
      endpoints: [{ method: "GET", path: "/", handler: "list", router: "src/routes/index.js#r" }, { method: "GET", path: "items/:id/", handler: null, router: "src/routes/index.js#r" }],
      exports: [{ name: "default", router: "src/routes/index.js#r" }],
    }) },
    { path: "a.ts", read: read({
      endpoints: [{ method: "GET", path: "/a", handler: null, router: "a.ts#a" }],
      mounts: [{ parent: "a.ts#a", prefix: "/b", child: "a.ts#b" }, { parent: "a.ts#b", prefix: "/a", child: "a.ts#a" }],
    }) },
  ];
  assert.deepEqual(resolveEndpoints(files).map(endpointKey), ["GET /api", "GET /v2", "GET /api/items/:id", "GET /v2/items/:id", "GET /a/a"]);
  assert.deepEqual(resolveEndpoints(files)[0], { method: "GET", path: "/api", handler: "list", router: "src/routes/index.js#r" });
  assert.equal(joinPath("", ""), "/");
  assert.equal(joinPath("/api/", "/x/"), "/api/x");
  assert.equal(joinPath("users", ":id"), "/users/:id");
  assert.equal(joinPath("/a//b", "*"), "/a/b/*");
});

// @req CODE-16
test("the resolver bounds fan-out: a router reached by many mount paths keeps at most 32 prefixes, and the same endpoint at the same path is listed once", () => {
  const mounts = [];
  for (let i = 0; i < 20; i++) mounts.push({ parent: `#l${i}`, prefix: "/x", child: `#l${i + 1}` }, { parent: `#l${i}`, prefix: "/y", child: `#l${i + 1}` });
  const files = [{ path: "f.ts", read: { endpoints: [{ method: "GET", path: "/e", handler: null, router: "#l20" }, { method: "GET", path: "/e", handler: null, router: "#l20" }], mounts, bases: [], exports: [] } }];
  const keys = resolveEndpoints(files).map(endpointKey);
  assert.equal(keys.length, 32);
  assert.equal(new Set(keys).size, 32);
});

// @req CODE-16
test("Hono basePath on an existing app, chained inline or assigned, makes a router at that prefix and the chain goes on on it", () => {
  const text = `
import { Hono } from 'hono';
const app = new Hono();
const r = new Hono();
r.get('/y', y);
app.basePath('/api').get('/x', x).post('/x', x);
app.basePath('/api').route('/b', r);
const v1 = app.basePath('/v1').get('/z', z);
v1.get('/w', w);`;
  assert.deepEqual(keysIn(text).sort(), ["GET /api/b/y", "GET /api/x", "GET /v1/w", "GET /v1/z", "POST /api/x"]);
  assert.equal(readEndpointsNode(text, { path: "app.ts" }).mounts.filter((m) => m.child === "app.ts#v1").length, 1);
});

// @req CODE-16
test("NestJS: setGlobalPrefix applies to the controllers under its own main file's folder, so two apps in one project keep their own prefixes, and one app's prefix applies to every controller", () => {
  const main = (p: string) => `async function bootstrap() { const app = await NestFactory.create(M); app.setGlobalPrefix('${p}'); }`;
  const ctl = (p: string) => `@Controller('${p}') export class C { @Get() g() {} }`;
  assert.deepEqual(keysOf([
    { path: "apps/a/main.ts", text: main("a") },
    { path: "apps/a/x/x.controller.ts", text: ctl("x") },
    { path: "apps/b/main.ts", text: main("b") },
    { path: "apps/b/y.controller.ts", text: ctl("y") },
    { path: "libs/z.controller.ts", text: ctl("z") },
  ]), ["GET /a/x", "GET /b/y", "GET /z"]);
  assert.deepEqual(keysOf([{ path: "src/main.ts", text: main("v1") }, { path: "libs/z.controller.ts", text: ctl("z") }]), ["GET /v1/z"]);
});

// @req CODE-16
test("router ids and export names keep at most 128 characters of a name, and an import specifier over 256 characters names nothing", () => {
  const n = "r".repeat(300);
  const text = `import ${n}i from './x';
const app = express();
const ${n} = express.Router();
${n}.get('/a', h);
${n}c(app);
export function ${n}f(app) { app.get('/b', h); }
app.use(${n}i);
export { ${n} };`;
  const read = readEndpointsNode(text, { path: "f.js" });
  const ids = [...read.endpoints.map((e) => e.router), ...read.mounts.flatMap((m) => [m.parent, m.child]), ...read.exports.map((e) => e.router)];
  for (const id of ids) assert.ok(id.length - id.lastIndexOf("#") - 1 <= 128, id);
  for (const e of read.exports) assert.ok(e.name.length <= 128, e.name);
  assert.equal(read.endpoints.length, 2);
  assert.equal(read.mounts.length, 2);
  assert.deepEqual(read.exports.map((e) => e.name), [`${n}f`.slice(0, 128), n.slice(0, 128)]);
  const spec = (k: number) => readEndpointsNode(`import r from './${"d".repeat(k)}';\nconst app = express();\napp.use('/x', r);\nrequire('./${"d".repeat(k)}')(app);`, { path: "a.js" }).mounts.length;
  assert.equal(spec(250), 2);
  assert.equal(spec(300), 0);
});

// @req CODE-16
test("the resolver walks a mount chain of any depth without recursion and drops a resolved path over 256 characters", () => {
  const deep = (k: number, prefix: string) => {
    const mounts = Array.from({ length: k }, (_, i) => ({ parent: `#r${i}`, prefix, child: `#r${i + 1}` }));
    return [{ path: "f.ts", read: { endpoints: [{ method: "GET", path: "/e", handler: null, router: `#r${k}` }], mounts, bases: [], exports: [] } }];
  };
  assert.deepEqual(resolveEndpoints(deep(20_000, "")).map(endpointKey), ["GET /e"]);
  assert.deepEqual(resolveEndpoints(deep(20_000, "/x")), []);
  assert.deepEqual(resolveEndpoints(deep(127, "/x")).map((e) => e.path.length), [256]);
  assert.deepEqual(resolveEndpoints(deep(128, "/x")), []);
  const read = { endpoints: [{ method: "GET", path: `/${"e".repeat(200)}`, handler: null, router: "#b" }], mounts: [{ parent: "#a", prefix: `/${"p".repeat(100)}`, child: "#b" }], bases: [], exports: [] };
  assert.deepEqual(resolveEndpoints([{ path: "f.ts", read }]), []);
});

// @req CODE-16
test("a route call keeps at most 16 methods and 32 paths, and each endpoint it gives is a counted step", () => {
  const methods = Array.from({ length: 40 }, (_, i) => `'M${String.fromCharCode(65 + (i % 26), 65 + Math.floor(i / 26))}'`).join(", ");
  const paths = Array.from({ length: 40 }, (_, i) => `'/p${i}'`).join(", ");
  const on = readEndpointsNode(`const app = new Hono(); app.on([${methods}], [${paths}], h);`);
  assert.equal(on.endpoints.length, 16 * 32);
  const route = readEndpointsNode(`const r = Router(); r.route([${paths}]).get(h).post(h);`);
  assert.equal(route.endpoints.length, 2 * 32);
  const fastify = readEndpointsNode(`const f = Fastify(); f.route({ method: [${methods}], url: [${paths}], handler: h });`);
  assert.equal(fastify.endpoints.length, 16 * 32);
  const get = readEndpointsNode(`const app = express(); app.get([${paths}], h);`);
  assert.equal(get.endpoints.length, 32);
  const work = { n: 0 };
  const big = `const app = new Hono(); app.on([${methods}], [${paths}], h);`;
  const read = readEndpointsNode(big, { work });
  const bare = { n: 0 };
  readEndpointsNode(big.replace("app.on(", "app.no("), { work: bare });
  assert.ok(work.n - bare.n >= read.endpoints.length, `${work.n - bare.n} steps for ${read.endpoints.length} endpoints`);
});

// @req CODE-16
test("the detector's work on every corpus file stays within 1.3 times the code scan's for the same file", () => {
  for (const f of fixtures)
    for (const { path, text } of sources(f)) {
      if (path.endsWith(".json")) continue;
      const mine = { n: 0 };
      const scan = { n: 0 };
      readEndpointsNode(text, { path, work: mine });
      scanSource(path, text, { work: scan });
      assert.ok(mine.n <= 1.3 * scan.n, `${f}/${path}: ${mine.n} steps against the scan's ${scan.n}`);
    }
});

// @req CODE-16
test("corners: namespace and member imports, require members and calls, inline plugins of every shape, route objects and on() missing a part, and Nest decorators without a call, on a property, on a generic method or too far from it", () => {
  const text = `
import * as routes from './routes';
const express = require('express');
const r1 = require('express').Router();
const r2 = require('express')();
const legacy = require('./legacy').default;
const made = require('./made').make();
const app = express();
app.use('/ns', routes.users);
app.use(routes);
app.use((req, res, next) => next());
app.use('/m', require('./m').router);
app.use('/n', require('./n').a.b);
require('./wire')(app, { verbose: true });
app.get([], h);
app.get(['/a', other], h);
app.on(method, '/x', h);
r1.get('/r1', h);
r2.get('/r2', h);
const f = Fastify();
f.route({ url: '/no-method', handler });
f.route({ ...base, method: 'GET', url: '/spread', [key]: 1, handler });
f.register(function (g) { g.get('/fn', h); }, { prefix: '/fn' });
f.register(g => g.get('/bare', h), { prefix: '/bare' });
f.register((g) => g.get('/paren', h));
f.register(makePlugin(), { prefix: '/made' });
[1].forEach((router: Router) => { router.get('/typed', h); });
module.exports = fp(plugin, { name: 'p' });
async function plugin(p) { p.get('/plugin', h); }`;
  const read = readEndpointsNode(text, { path: "src/app.js" });
  const at = (s: string) => `src/app.js#@${text.indexOf(s)}`;
  assert.deepEqual(read.endpoints.map((e) => [e.path, e.router]), [
    ["/r1", "src/app.js#r1"],
    ["/r2", "src/app.js#r2"],
    ["/spread", "src/app.js#f"],
    ["/fn", at("(function (g)")],
    ["/bare", at("(g => g")],
    ["/paren", at("((g) =>")],
    ["/typed", at("(router: Router)")],
    ["/plugin", "src/app.js#plugin"],
  ]);
  assert.deepEqual(read.mounts.map((m) => [m.parent, m.prefix, m.child]), [
    ["src/app.js#app", "/ns", "@src/routes#users"],
    ["src/app.js#app", "/m", "@src/m#router"],
    ["src/app.js#app", "", "@src/wire#default"],
    ["src/app.js#f", "/fn", at("(function (g)")],
    ["src/app.js#f", "/bare", at("(g => g")],
    ["src/app.js#f", "", at("((g) =>")],
  ]);
  assert.deepEqual(read.exports, [{ name: "default", router: "src/app.js#plugin" }]);

  const nest = `@Controller(PREFIX) export class A { @Get('a') @Public @Roles('x') find<T>() {} @Get('p') prop = 1; @Get('b') ${"@D() ".repeat(40)} far() {} }
@Controller('c') export class B extends ${"X.".repeat(20)}Y { @Get('z') z() {} }
@Controller('t') export class T { @Get() @A(`;
  assert.deepEqual(readEndpointsNode(nest, { path: "n.ts" }), {
    endpoints: [{ method: "GET", path: "a", handler: "A.find", router: "n.ts#A" }],
    mounts: [{ parent: "nest:", prefix: "t", child: "n.ts#T" }],
    bases: [],
    exports: [],
  });
});

// @req CODE-16
test("a chain ends at a call it can't read: register() with nothing, on() with two arguments, route() with a computed prefix, basePath() and prefix() of a name, and no router comes from require() of a name", () => {
  const text = `
const app = new Hono();
app.get('/a', a).on('GET', '/b').get('/no', h);
app.route(p, r).get('/no', h);
app.basePath(p).get('/no', h);
const f = Fastify();
f.register().get('/no', h);
const k = new Router();
k.prefix(p).get('/no', h);
const x = require(name)();
x.get('/no', h);`;
  const read = readEndpointsNode(text, { path: "app.js" });
  assert.deepEqual(read.endpoints.map((e) => `${e.method} ${e.path}`), ["GET /a"]);
  assert.deepEqual([read.mounts, read.bases], [[], []]);
});

/** A tiny deterministic generator, so the garbage is the same on every run. */
function prng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

const wellFormed = (read: NodeRead, what: string) => {
  for (const k of ["endpoints", "mounts", "bases", "exports"] as const) assert.ok(Array.isArray(read[k]), what);
  for (const e of read.endpoints) assert.ok(typeof e.method === "string" && typeof e.path === "string" && typeof e.router === "string", what);
  for (const r of resolveEndpoints([{ path: "x.ts", read }])) assert.equal(typeof endpointKey(r), "string", what);
};

// @req CODE-16
test("never throws: every truncation of every corpus file, random garbage, lone surrogates and non-strings give a well-formed answer", () => {
  for (const f of fixtures)
    for (const { path, text } of sources(f)) for (let k = 0; k <= text.length; k += 7) wellFormed(readEndpointsNode(text.slice(0, k), { path }), `${f}/${path} cut at ${k}`);
  const rand = prng(42);
  const alphabet = ["app", "router", "fastify", "express", "Router", "new", "Hono", "Koa", "(", ")", "{", "}", "[", "]", ".", ",", "=", "=>", ":", "<", ">", "'/a'", '"', "'", "`", "${", "/", "//", "/*", "*/", "\n", "get", "use", "route", "register", "on", "basePath", "prefix", "@", "Controller", "Get", "class", "export", "default", "module", "exports", "require", "import", "from", "async", "function", "?.", "\\", "\u0000", "\ud800", "é"];
  for (let i = 0; i < 3000; i++) {
    const n = Math.floor(rand() * 40);
    const s = Array.from({ length: n }, () => alphabet[Math.floor(rand() * alphabet.length)]).join(" ");
    wellFormed(readEndpointsNode(s), JSON.stringify(s));
  }
  for (const s of ["", " ", "\ud800\udc00\ud800", "app.get(", "const app = express(", "@Controller(", "@Controller('x') class", "@Get(", "module.exports =", "export default", "import", "import {", "require(", "app.route(", "x => {", "function (", "`${", "/[", "'"])
    wellFormed(readEndpointsNode(s), JSON.stringify(s));
  assert.deepEqual(readEndpointsNode(undefined as unknown as string), { endpoints: [], mounts: [], bases: [], exports: [] });
  assert.deepEqual(readEndpointsNode(42 as unknown as string, { path: 3 as unknown as string }).endpoints, []);
  assert.deepEqual(resolveEndpoints(undefined as unknown as []), []);
  assert.deepEqual(lexJs(undefined as unknown as string), []);
});

/** Steps for reading a file, from the lexer's and reader's step counter (passed in: the detector keeps no state). */
const workOf = (text: string) => {
  const work = { n: 0 };
  readEndpointsNode(text, { path: "src/app.ts", work });
  return work.n;
};

/**
 * The linear-work budget: steps per input character, lexer and reader together. The two worst units below
 * measure 6.1 (route path arrays: each 7-character `.get(h)` gives 32 endpoints, and every endpoint given
 * is a counted step) and 6.0 (a run of `a=`, one-character tokens that the lexer, the bracket matcher and
 * the reader each visit, and each `=` looks back one name for a declaration), so the bound sits just above.
 * The truncation stride (7) and the whole-corpus unit (`repeat(k)`) are the red run's: at about 3 s and 5 s
 * on a loaded machine their tests are slow but not too slow to keep.
 */
const STEPS_PER_CHAR = 6.5;

// @req CODE-16
test("linear work: doubling the input at most doubles the steps, pathological inputs included, within the per-character budget", () => {
  const all = fixtures.flatMap((f) => sources(f).map((s) => s.text)).join("\n");
  const units: [string, (k: number) => string][] = [
    ["the corpus", (k) => all.repeat(k)],
    ["open calls", (k) => "const app = express();\n" + "app.get(".repeat(100 * k)],
    ["open brackets", (k) => "[{(".repeat(100 * k)],
    ["closers", (k) => ")}]".repeat(100 * k)],
    ["template nesting", (k) => "`${".repeat(100 * k)],
    ["unterminated strings", (k) => "'abc\n".repeat(100 * k)],
    ["regex classes", (k) => "(/[\n".repeat(100 * k)],
    ["open comments", (k) => "/* ".repeat(100 * k)],
    ["route decorators", (k) => "@Controller('x') export class C {\n" + "@Get('a') @HttpCode(200) a() {}\n".repeat(50 * k) + "}"],
    ["open decorators", (k) => "@Get(".repeat(100 * k)],
    ["controllers", (k) => "@Controller('x') @A() @B() export class C { @Get() g() {} }\n".repeat(30 * k)],
    ["chained routes", (k) => "const app = new Hono()" + ".get('/a', h)".repeat(100 * k) + ";"],
    ["route chains", (k) => "const r = Router(); r.route('/x')" + ".get(h)".repeat(100 * k) + ";"],
    ["arrows", (k) => "x => ".repeat(100 * k)],
    ["nested plugins", (k) => "export default fp(async (fastify) => {".repeat(30 * k) + "fastify.get('/a', h);" + "});".repeat(30 * k)],
    ["nested registers", (k) => "const app = Fastify();\n" + "app.register(async (a) => { a.register(async (b) => { b.get('/x', h); }, { prefix: '/p' }); }, { prefix: '/q' });\n".repeat(30 * k)],
    ["generics", (k) => "const app = express(); app.get<".repeat(50 * k)],
    ["exports", (k) => "module.exports = ".repeat(100 * k)],
    ["imports", (k) => "import a, { b as c, d } from './x';\n".repeat(50 * k)],
    ["requires", (k) => "const { a, b: c } = require('./x');\n".repeat(50 * k)],
    ["declarations", (k) => "const r = express.Router({ mergeParams: true });\n".repeat(50 * k)],
    ["mount lists", (k) => "const app = express(); app.use('/a', " + "r, ".repeat(100 * k) + "r);"],
    ["path arrays", (k) => "const app = express(); app.get([" + "'/a', ".repeat(100 * k) + "'/b'], h);"],
    ["route objects", (k) => "const f = Fastify(); f.route({ " + "method: 'GET', ".repeat(100 * k) + "url: '/x', handler: h });"],
    ["long identifier", (k) => "const " + "x".repeat(500 * k) + " = express();"],
    ["typed declarations", (k) => "const a: " + "B.".repeat(100 * k) + "C = Router();"],
    ["function keywords", (k) => "function ".repeat(100 * k)],
    ["assignment runs", (k) => "a=".repeat(100 * k)],
    ["arrow parameters", (k) => "(a)=>".repeat(100 * k)],
    ["comma runs", (k) => ",".repeat(100 * k)],
    ["methods by paths", (k) => "const app = new Hono(); app.on([" + "'GET', ".repeat(10 * k) + "'PUT'], [" + "'/a', ".repeat(10 * k) + "'/b'], h);"],
    ["route path arrays", (k) => "const r = Router(); r.route([" + "'/a', ".repeat(10 * k) + "'/b'])" + ".get(h)".repeat(10 * k) + ";"],
    ["specifier uses", (k) => `import r from './${"d".repeat(100 * k)}';\nconst app = express();\n` + "app.use(r);\n".repeat(10 * k)],
  ];
  for (const [what, make] of units) {
    const w1 = workOf(make(10));
    const w2 = workOf(make(20));
    assert.ok(w1 > 0, `${what}: the counter passed in is counted`);
    assert.ok(w2 <= 2.2 * w1, `${what}: ${w1} -> ${w2}`);
    assert.ok(w2 <= STEPS_PER_CHAR * make(20).length, `${what}: ${w2} steps for ${make(20).length} chars`);
    const size = (text: string) => JSON.stringify(readEndpointsNode(text, { path: "src/app.ts" })).length;
    assert.ok(size(make(20)) <= 2.2 * size(make(10)), `${what}: the answer grows at most linearly`);
  }
  const chain = (k: number) => {
    const mounts = Array.from({ length: k }, (_, i) => ({ parent: `#r${i}`, prefix: "/x", child: `#r${i + 1}` }));
    const endpoints = Array.from({ length: k }, (_, i) => ({ method: "GET", path: "/e", handler: null, router: `#r${i}` }));
    const work = { n: 0 };
    resolveEndpoints([{ path: "f.ts", read: { endpoints, mounts, bases: [], exports: [] } }], { work });
    return work.n;
  };
  assert.ok(chain(400) <= 2.2 * chain(200), "a long mount chain resolves in linear work");
  const read = { endpoints: Array.from({ length: 400 }, (_, i) => ({ method: "GET", path: "/e", handler: null, router: `#r${i}` })), mounts: Array.from({ length: 400 }, (_, i) => ({ parent: `#r${i}`, prefix: "/x", child: `#r${i + 1}` })), bases: [], exports: [] };
  for (const e of resolveEndpoints([{ path: "f.ts", read }])) assert.ok(e.path.length <= 256, `${e.path.length} characters`);
});

// @req CODE-16
test("the lexer gives names, strings, templates, numbers, regexes and punctuation with their offsets, drops comments, and tells a regex from a division", () => {
  const js = "a?.get('it\\'s', `t${b}u`, /re[/]x/g, 1.5) // c\n/* d */ x => y / 2 ... #p === z";
  const toks = lexJs(js);
  assert.deepEqual(toks.map((t) => [t.kind, t.value]), [
    ["ident", "a"], ["punct", "?."], ["ident", "get"], ["punct", "("], ["string", "it's"], ["punct", ","], ["template", "t"], ["ident", "b"], ["template", "u"], ["punct", ","],
    ["regex", "/re[/]x/g"], ["punct", ","], ["number", "1.5"], ["punct", ")"], ["ident", "x"], ["punct", "=>"], ["ident", "y"], ["punct", "/"], ["number", "2"], ["punct", "..."], ["ident", "#p"], ["punct", "==="], ["ident", "z"],
  ]);
  for (const t of toks) assert.ok(t.end > t.start);
  assert.equal(js.slice(toks[4]!.start, toks[4]!.end), "'it\\'s'");
  assert.deepEqual(lexJs("`plain`").map((t) => [t.kind, t.value]), [["string", "plain"]]);
  assert.deepEqual(lexJs("return /x/; f() / 2; [1] / 3").map((t) => t.kind), ["ident", "regex", "punct", "ident", "punct", "punct", "punct", "number", "punct", "punct", "number", "punct", "punct", "number"]);
  const work = { n: 0 };
  lexJs("a", { work });
  assert.ok(work.n > 0);
});

// @req CODE-16
test("the lexer never throws on unterminated strings, templates, regexes and comments: a string or regex runs to the end of its line, a template or comment to the end of the text", () => {
  assert.deepEqual(lexJs("'abc\nx").map((t) => [t.kind, t.value]), [["string", "abc"], ["ident", "x"]]);
  assert.deepEqual(lexJs("= /ab[c\nx").map((t) => [t.kind, t.value]), [["punct", "="], ["regex", "/ab[c"], ["ident", "x"]]);
  assert.deepEqual(lexJs("`a${b").map((t) => [t.kind, t.value]), [["template", "a"], ["ident", "b"]]);
  assert.deepEqual(lexJs("`a${`b${c}`}d").map((t) => [t.kind, t.value]), [["template", "a"], ["template", "b"], ["ident", "c"], ["template", ""], ["template", "d"]]);
  assert.deepEqual(lexJs("`a${ {b} }c`").map((t) => [t.kind, t.value]), [["template", "a"], ["punct", "{"], ["ident", "b"], ["punct", "}"], ["template", "c"]]);
  assert.deepEqual(lexJs("/* abc"), []);
  assert.deepEqual(lexJs("x // y"), [{ kind: "ident", value: "x", start: 0, end: 1 }]);
  assert.deepEqual(lexJs("'a\\").map((t) => t.kind), ["string"]);
});
