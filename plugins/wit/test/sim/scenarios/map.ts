/**
 * The Map's HEAD truth (ARCH-11, ARCH-22): a small project whose flags are planted, so each module's
 * family counts are known without Wit's code. src/api/server.ts and src/store/db.ts import one
 * another (an import cycle: one flagged file in each module); src/api/routes.ts has a function of
 * cyclomatic 13 (complexity) and churns most, every case's return changed yesterday (hotspot: the top tenth for
 * relative churn, over the complexity limit); src/ui/view.ts imports src/store, which `.claude/wit.json`'s rule
 * forbids (coupling and layering); src/core/big.ts is 420 lines and grew yesterday (single
 * responsibility, likely). HEAD also holds files outside the Map's universe: a lockfile, a binary
 * asset, a build output, a minified bundle, a README, package.json and a symlink; and two inside it
 * that the scanner doesn't read but a path class names (an SQL schema and a Dockerfile). src/api/router.ts
 * holds a class's methods and a free function, unflagged, for the symbol level (ARCH-23): Router.handle,
 * Router.mount and toolFor, in that order. src/api/shapes.ts holds the symbol level's hard cases (plan, ARCH-23):
 * two classes with a method of one name (Circle.area, Square.area), a TypeScript overload (the scanner reads
 * parse's body once, not its signatures) and a getter with its setter (Box.v twice).
 */
import { type Files, scenario } from "../scenario-types.ts";
import { DAY, NOW } from "../time.ts";

const big = (lines: number) => Array.from({ length: lines }, (_, i) => `export const v${i} = ${i};`).join("\n") + "\n";
/** A function of cyclomatic 13, its returns `k` times their case: c1 changes every one, so src/api/routes.ts churns most. */
const branchy = (k: number) => `export function route(x: number): number {\n${Array.from({ length: 12 }, (_, i) => `  if (x === ${i}) return ${i * k};`).join("\n")}\n  return -1;\n}\n`;

const router = `export class Router {
  handle(path: string): number {
    if (path === "/") return 0;
    return path.length;
  }
  mount(at: string): string {
    return \`/\${at}\`;
  }
}
export function toolFor(name: string): string {
  return name.toLowerCase();
}
`;

const shapes = `export class Circle {
  area(): number {
    return 3;
  }
}
export class Square {
  area(): number {
    return 4;
  }
}
export function parse(x: string): string;
export function parse(x: number): number;
export function parse(x: string | number): string | number {
  return x;
}
export class Box {
  get v(): number {
    return 1;
  }
  set v(x: number) {
    void x;
  }
}
`;

const start: Files = {
  "src/api/shapes.ts": shapes,
  "src/api/router.ts": router,
  "src/api/server.ts": 'import { db } from "../store/db.ts";\nexport const server = () => db + 1;\n',
  "src/api/routes.ts": branchy(2),
  "src/store/db.ts": 'import { server } from "../api/server.ts";\nexport const db = 1;\nexport const ping = () => server();\n',
  "src/ui/view.ts": 'import { db } from "../store/db.ts";\nexport const view = () => `db ${db}`;\n',
  "src/ui/theme.ts": 'export const theme = { ink: "#111", paper: "#fff" };\n',
  "src/core/big.ts": big(400),
  "src/core/util.ts": "export const id = <T>(x: T): T => x;\nexport const twice = (n: number) => n * 2;\n",
  "db/schema.sql": "create table users (id integer primary key, name text not null);\n",
  Dockerfile: "FROM node:24-alpine\nCOPY . /app\nCMD [\"node\", \"/app/src/api/server.ts\"]\n",
  "package.json": '{ "name": "map-truth", "type": "module" }\n',
  "package-lock.json": `${JSON.stringify({ name: "map-truth", lockfileVersion: 3, packages: { "": { name: "map-truth" } } }, null, 2)}\n`,
  "assets/logo.png": "\u0089PNG\r\n\u001a\n\u0000\u0000\u0000\rIHDR fake image bytes\n",
  "dist/bundle.js": "var a=1;var b=2;\n",
  "src/vendor.min.js": "!function(){var a=1}();\n",
  "README.md": "# Map truth\n\nA project for the Map's tests.\n",
  "src/link.ts": { mode: "120000", content: "api/server.ts" },
};

export const mapTruth = scenario({
  name: "map-truth",
  steps: [
    { id: "c0", at: NOW - 20 * DAY, msg: "feat: the project", files: start, config: { architecture: { rules: [{ from: "src/ui/**", mustNot: "src/store/**" }] } } },
    // An AI product's commit, so Who wrote it has a product and No AI mark.
    { id: "c1", at: NOW - DAY, msg: "feat: more constants\n\nCo-Authored-By: Claude <noreply@anthropic.com>", files: { "src/core/big.ts": big(420), "src/api/routes.ts": branchy(3) } },
  ],
  expect: {
    head: {
      modules: {
        "src/api": { cycles: 1, complexity: 1, hotspot: 1 },
        "src/store": { cycles: 1 },
        "src/ui": { coupling: 1 },
        "src/core": { solid: 1 },
      },
      outside: ["package.json", "package-lock.json", "assets/logo.png", "dist/bundle.js", "src/vendor.min.js", "README.md"],
    },
  },
});
