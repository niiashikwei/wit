/**
 * Entities on the Map (ARCH-36, ARCH-37) in headless Chrome, on a small seed with an Express app whose endpoints come
 * and go, a plain SQL migration and a later column, and a DDD aggregate beside a repository named by convention: the
 * virtual roots api: and db: sit after the source root, each entity cell one fixed unit area with its kind keyline
 * (a 1 px inner keyline inset 4 px, one dash per kind) and word, and the Kinds legend counts them; focus=api: and
 * focus=db: reach each root and entity level (a table's columns, a column active), Backspace going up; in History the
 * roots hold every entity of the range, ghosted when gone and dotted when not there yet, so the playhead moves no
 * rectangle, and at HEAD a table's level draws the cells Now does; a type's DDD role is its methods' keyline and Kinds
 * word at L3; axe is clean in every design.
 *
 * Run: npm run build && npx playwright test code-history-entities.spec
 */
import assert from "node:assert/strict";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { scenario } from "../sim/scenario-types.ts";
import { DAY, NOW } from "../sim/time.ts";
import { axe, openPage, settle, uiTest, type Page } from "./fixtures.ts";
import { historyAt, SHAS, seedScenario } from "./history.ts";

const app = (routes: string[]) =>
  `import express from "express";\nimport admin from "./admin";\nconst app = express();\napp.use("/admin", admin);\n${routes.join("\n")}\nfunction listUsers(req, res) {\n  res.json([]);\n}\nfunction createOrder(req, res) {\n  res.json({});\n}\nexport default app;\n`;
/** A router another file mounts: its endpoint's key is its resolved path, /admin/stats, in Now and History alike. */
const ADMIN = 'import { Router } from "express";\nconst admin = Router();\nadmin.get("/stats", stats);\nfunction stats(req, res) {\n  res.json({});\n}\nexport default admin;\n';
const ORDER = "export class Order extends AggregateRoot {\n  add(item: string) {\n    this.items.push(item);\n  }\n  total() {\n    return this.items.length;\n  }\n}\n";
const USERS = "export class UserRepository {\n  find(id: string) {\n    return id;\n  }\n}\n";
const entities = scenario({
  name: "entities",
  steps: [
    {
      id: "c0", at: NOW - 5 * DAY, msg: "feat: start",
      files: { "src/app.ts": app(['app.get("/users", listUsers);']), "src/admin.ts": ADMIN, "db/1_users.sql": "CREATE TABLE users (id integer primary key, email text);\n", "src/domain/order.ts": ORDER, "src/domain/repositories/user-repository.ts": USERS },
    },
    { id: "c1", at: NOW - 4 * DAY, msg: "chore: release", files: { "README.md": "# entities\n" }, tag: "v1.0.0" },
    { id: "c2", at: NOW - 3 * DAY, msg: "feat: orders", files: { "src/app.ts": app(['app.get("/users", listUsers);', 'app.post("/orders", createOrder);']) } },
    { id: "c3", at: NOW - 2 * DAY, msg: "feat: drop the users list", files: { "src/app.ts": app(['app.post("/orders", createOrder);']) } },
    { id: "c4", at: NOW - DAY, msg: "feat: a user's name", files: { "db/2_name.sql": "ALTER TABLE users ADD COLUMN name text;\n" } },
  ],
  expect: {},
});

const test = uiTest("wit-history-entities", { extra: seedScenario(entities) }, "running");
const DESIGNS: string[] = (PARADIGMS as { id: string }[]).map((p) => p.id);
const sha = (id: string) => SHAS.get("entities")![id]!;
const TABLE = "sql:db.users";
const q = (focus: string) => encodeURIComponent(focus);

/** Waits for the Map's tree at a focus (and, given, a cell), then settles. */
async function treeAt(page: Page, focus: string, cell?: string) {
  await page.waitForFunction((f) => document.querySelector<HTMLElement>("#sum-code #hx-tree")?.dataset.focus === f, focus, { timeout: 30_000 });
  if (cell) await page.waitForSelector(`#hx-tree [data-focus="${cell}"]`, { timeout: 30_000 });
  await settle(page);
}

/** Each treeitem in tree order: its focus, kind keyline (its kind and dash), whether it has the change stroke, its name, its first rect's box. */
const items = (page: Page) =>
  page.$$eval("#hx-tree [role=treeitem]", (as) =>
    as
      .map((a) => {
        const key = a.querySelector("rect.hx-key");
        const r = a.querySelector("rect");
        return {
          focus: a.getAttribute("data-focus")!,
          pos: Number(a.getAttribute("aria-posinset")),
          kind: key?.getAttribute("data-kind") ?? null,
          dash: key ? getComputedStyle(key).strokeDasharray : null,
          inset: key && r ? [Number(key.getAttribute("x")) - Number(r.getAttribute("x")), Number(key.getAttribute("y")) - Number(r.getAttribute("y"))] : null,
          change: ["hx-chg", "hx-gone", "hx-later"].find((c) => a.classList.contains(c)) ?? null,
          sel: a.classList.contains("hx-sel"),
          name: a.getAttribute("aria-label")!,
          box: r ? ["x", "y", "width", "height"].map((k) => r.getAttribute(k)).join(",") : "",
          area: r ? Number(r.getAttribute("width")) * Number(r.getAttribute("height")) : 0,
        };
      })
      .sort((x, y) => x.pos - y.pos),
  );
/** The Kinds legend's rows, as they read. */
const kinds = (page: Page) => page.$$eval(".hx-legend .hx-kinds li", (ls) => ls.map((l) => l.textContent!.trim()));

// @req ARCH-36
test("Now: the virtual roots api: and db: come after the source root, each entity a cell of one unit area with its kind keyline and word, and the Kinds legend counts them; focus=api: and focus=db: reach the roots, a table's columns and a column, and Backspace goes up", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code");
  await treeAt(page, "", "db:");
  const all = await items(page);
  const at = (f: string) => all.find((x) => x.focus === f)!;
  const api = at("api:").pos, db = at("db:").pos;
  assert.ok(all.filter((x) => !/^(api|db):/.test(x.focus)).every((x) => x.pos < api), "every source item comes before the api: root");
  assert.ok(all.filter((x) => x.focus.startsWith("api:") && x.focus !== "api:").every((x) => x.pos > api && x.pos < db), "the endpoints are in api:, before db:");
  assert.ok(all.filter((x) => x.focus.startsWith("db:") && x.focus !== "db:").every((x) => x.pos > db), "the tables are in db:, last");
  const cells = all.filter((x) => /^(api|db):./.test(x.focus));
  assert.deepEqual(cells.map((x) => [x.focus, x.kind]), [["api:GET /admin/stats", "endpoint"], ["api:POST /orders", "endpoint"], [`db:${TABLE}`, "table"]], "HEAD's endpoints and table, each with its kind's keyline");
  assert.notEqual(at("api:POST /orders").dash, at(`db:${TABLE}`).dash, "one dash per kind");
  for (const c of cells) assert.deepEqual(c.inset, [4, 4], `${c.focus}: the keyline is inset 4 px`);
  assert.ok(cells.every((c) => Math.abs(c.area - cells[0]!.area) < 1), `one unit area each: ${cells.map((c) => c.area).join(" and ")}`);
  assert.match(at("api:POST /orders").name, /^POST \/orders, endpoint:/);
  assert.match(at(`db:${TABLE}`).name, /^users, table:/);
  assert.deepEqual(await kinds(page), ["Endpoint2", "Table1"], "the Kinds legend: each kind at the level with its count");

  // The api: root (L1) by its cell, then a table (L2: its columns) and a column (L3, active and ringed) by link.
  // A click on its header (its cells cover the rest) selects it, a second drills in.
  await page.click('#hx-tree [data-focus="api:"]', { position: { x: 6, y: 6 } });
  await page.waitForFunction(() => location.hash.includes("sel=api%3A"));
  await page.click('#hx-tree [data-focus="api:"]', { position: { x: 6, y: 6 } });
  await page.waitForFunction(() => location.hash.includes("focus=api%3A"));
  await treeAt(page, "api:", "api:POST /orders");
  assert.equal(await page.textContent("#sum-code .hx-level"), "L1 Module");
  assert.deepEqual((await items(page)).map((x) => [x.focus, x.kind]), [["api:GET /admin/stats", "endpoint"], ["api:POST /orders", "endpoint"]]);
  await page.goto(`${S.base}#code?focus=${q(`db:${TABLE}`)}`);
  await treeAt(page, `db:${TABLE}`, `db:${TABLE}.email`);
  assert.equal(await page.textContent("#sum-code .hx-level"), "L2 File");
  const cols = await items(page);
  assert.deepEqual(cols.map((x) => [x.focus, x.kind]), ["id", "email", "name"].map((c) => [`db:${TABLE}.${c}`, "column"]), "the table's columns in order, each a column");
  assert.ok(cols.every((c) => Math.abs(c.area - cols[0]!.area) < 1), "one unit area each");
  assert.deepEqual(await kinds(page), ["Column3"]);
  await page.goto(`${S.base}#code?focus=${q(`db:${TABLE}.email`)}`);
  await treeAt(page, `db:${TABLE}.email`, `db:${TABLE}.email`);
  assert.equal(await page.textContent("#sum-code .hx-level"), "L3 Symbol");
  const active = await page.$eval("#hx-tree", (t) => document.getElementById(t.getAttribute("aria-activedescendant")!)!.getAttribute("data-focus"));
  assert.equal(active, `db:${TABLE}.email`, "the column the link names is the active item");
  assert.ok((await items(page)).find((x) => x.focus === `db:${TABLE}.email`)!.sel, "and ringed");
  await page.focus("#hx-tree");
  await page.keyboard.press("Backspace");
  await treeAt(page, `db:${TABLE}`);
  await page.keyboard.press("Backspace");
  await treeAt(page, "db:", `db:${TABLE}`);
  await page.keyboard.press("Backspace");
  await treeAt(page, "", "db:");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-36 ARCH-38
test("History: each root holds every entity of the range, a removed endpoint a ghost and a column not there yet dotted, the Kinds legend counting those added, changed and removed; the playhead moves no rectangle; at HEAD a table's level draws the cells Now does", async ({ S }) => {
  const { page, errors } = await openPage(S, `#code?from=v1.0.0&to=HEAD&at=${sha("c3")}`);
  await historyAt(page);
  await treeAt(page, "", "api:GET /users");
  const at3 = await items(page);
  const by = (xs: typeof at3, f: string) => xs.find((x) => x.focus === f)!;
  assert.deepEqual(at3.filter((x) => /^api:./.test(x.focus)).map((x) => [x.focus, x.change]), [["api:GET /admin/stats", null], ["api:GET /users", "hx-gone"], ["api:POST /orders", "hx-chg"]], "unchanged; removed in c3: a ghost; added in c2: changed");
  assert.match(by(at3, "api:GET /users").name, /^GET \/users, endpoint: removed in range/);
  assert.deepEqual(await kinds(page), ["Endpoint3(1 added, 1 removed)", "Table1"], "the Kinds legend counts the endpoints added and removed at the playhead");
  await page.goto(`${S.base}#code?from=v1.0.0&to=HEAD&at=${sha("c4")}`);
  await historyAt(page);
  await treeAt(page, "", "api:GET /users");
  const at4 = await items(page);
  assert.deepEqual(at4.map((x) => `${x.focus} ${x.box}`), at3.map((x) => `${x.focus} ${x.box}`), "the playhead moved no rectangle");
  // A table's level: at c3 the column c4 adds is dotted; at HEAD the cells are Now's.
  await page.goto(`${S.base}#code?focus=${q(`db:${TABLE}`)}&from=v1.0.0&to=HEAD&at=${sha("c3")}`);
  await historyAt(page);
  await treeAt(page, `db:${TABLE}`, `db:${TABLE}.name`);
  await page.waitForFunction((f) => document.querySelector(`#hx-tree [data-focus="${f}"]`)?.classList.contains("hx-later"), `db:${TABLE}.name`, { timeout: 30_000 });
  await page.goto(`${S.base}#code?focus=${q(`db:${TABLE}`)}&from=v1.0.0&to=HEAD&at=${sha("c4")}`);
  await historyAt(page);
  await treeAt(page, `db:${TABLE}`, `db:${TABLE}.name`);
  await page.waitForFunction((f) => document.querySelector(`#hx-tree [data-focus="${f}"]`)?.classList.contains("hx-chg"), `db:${TABLE}.name`, { timeout: 30_000 });
  const history = (await items(page)).map((x) => [x.focus, x.kind]);
  const now = await openPage(S, `#code?focus=${q(`db:${TABLE}`)}`);
  await treeAt(now.page, `db:${TABLE}`, `db:${TABLE}.name`);
  assert.deepEqual((await items(now.page)).map((x) => [x.focus, x.kind]), history, "Now and History draw the same cells at HEAD");
  // An endpoint's level: History's endpoints there at HEAD (a mounted router's by its resolved path) are Now's, keyed alike.
  const ep = "api:GET /admin/stats";
  await page.goto(`${S.base}#code?focus=${q(ep)}&from=v1.0.0&to=HEAD&at=${sha("c4")}`);
  await historyAt(page);
  await treeAt(page, ep, ep);
  const eps = (await items(page)).filter((x) => x.change !== "hx-gone").map((x) => [x.focus, x.kind, x.sel]);
  assert.deepEqual(eps, [[ep, "endpoint", true], ["api:POST /orders", "endpoint", false]]);
  await now.page.goto(`${S.base}#code?focus=${q(ep)}`);
  await treeAt(now.page, ep, ep);
  assert.deepEqual((await items(now.page)).map((x) => [x.focus, x.kind, x.sel]), eps, "Now and History draw the same endpoint cells at HEAD");
  assert.deepEqual([...errors, ...now.errors], []);
  await now.page.close();
  await page.close();
});

// @req ARCH-37
test("a type's DDD role at L3: its methods carry the role's keyline and the Kinds legend's word, from a base type, or likely from a convention", async ({ S }) => {
  const { page, errors } = await openPage(S, `#code?focus=${q("src/domain/order.ts#Order.add")}`);
  await treeAt(page, "src/domain/order.ts#Order.add", "src/domain/order.ts#Order.total");
  const order = await items(page);
  assert.deepEqual(order.map((x) => [x.focus, x.kind]), [["src/domain/order.ts#Order.add", "aggregate-root"], ["src/domain/order.ts#Order.total", "aggregate-root"]]);
  assert.match(order[0]!.name, /^Order\.add, method: aggregate root,/);
  assert.deepEqual(await kinds(page), ["Aggregate root2"]);
  await page.goto(`${S.base}#code?focus=${q("src/domain/repositories/user-repository.ts")}`);
  await treeAt(page, "src/domain/repositories/user-repository.ts", "src/domain/repositories/user-repository.ts#UserRepository.find");
  const repo = (await items(page))[0]!;
  assert.equal(repo.kind, "repository");
  assert.match(repo.name, /^UserRepository\.find, method: repository \(likely\),/);
  assert.deepEqual(await kinds(page), ["Repository (likely)1"]);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-36 ARCH-37
test("axe is clean on the Map with its entity roots, an entity level and a role's keyline, in Now and History, in every design", async ({ S }) => {
  for (const paradigm of DESIGNS) {
    for (const [hash, focus, cell] of [
      ["#code", "", "db:"],
      [`#code?from=v1.0.0&to=HEAD&at=${sha("c3")}`, "", "api:GET /users"],
      [`#code?focus=${q(`db:${TABLE}`)}`, `db:${TABLE}`, `db:${TABLE}.email`],
      [`#code?focus=${q("src/domain/order.ts")}`, "src/domain/order.ts", "src/domain/order.ts#Order.add"],
    ] as const) {
      const { page, errors } = await openPage(S, hash, { paradigm });
      if (hash.includes("from=")) await historyAt(page);
      await treeAt(page, focus, cell);
      assert.deepEqual(await axe(page, [], ".hx-map"), [], `${paradigm} ${hash}`);
      assert.deepEqual(errors, [], `${paradigm} ${hash}`);
      await page.close();
    }
  }
});
