/**
 * What the Map says about files too small to draw (ARCH-22), in headless Chrome in every design: on a project
 * whose src module holds one 1 MB schema and three files of a few bytes (two of them an import cycle), the
 * module's header reads "src +3 too small (2 flagged)", counting the three it doesn't draw and the two of
 * those flagged, never the module's own four files; its accessible name counts both.
 *
 * Run: npm run build && npx playwright test code-map-small
 */
import assert from "node:assert/strict";
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { build } from "../sim/build/scenario.ts";
import { scenario } from "../sim/scenario-types.ts";
import { DAY, NOW } from "../sim/time.ts";
import { openPage, settle, uiTest } from "./fixtures.ts";

const DESIGNS: string[] = (PARADIGMS as { id: string }[]).map((p) => p.id);

/** One big file beside specks: at L0 the specks' cells are under 4 units, so src counts them. */
const specks = scenario({
  name: "map-specks",
  steps: [
    {
      id: "c0",
      at: NOW - 2 * DAY,
      msg: "feat: a schema and specks",
      files: {
        "src/schema.sql": `${"-- the schema\n".repeat(70_000)}`,
        "src/a.ts": 'import "./b.ts";\n',
        "src/b.ts": 'import "./a.ts";\n',
        "src/c.ts": "export {};\n",
        "lib/x.ts": `${"export const x = 1;\n".repeat(20_000)}`,
      },
    },
  ],
  expect: {},
});

/** The seed's own repository and files make way for the scenario's (its sessions and settings stay). */
function seedSpecks(root: string) {
  rmSync(join(root, ".git"), { recursive: true, force: true });
  for (const f of readdirSync(root)) if (/^f\d\.ts$/.test(f)) rmSync(join(root, f));
  build(specks, root);
}

const test = uiTest("wit-codemap-small", { extra: seedSpecks });

// @req ARCH-22
test("in every design, a module whose files are too small to draw says so after its name, +k too small (j flagged), counting only those files; its name counts them too", async ({ S }) => {
  for (const paradigm of DESIGNS) {
    const { page, errors } = await openPage(S, "#code", { paradigm });
    await page.waitForSelector("#sum-code .hx-map .hx-svg", { state: "visible", timeout: 20_000 });
    await settle(page);
    const src = await page.evaluate(() => {
      const a = document.querySelector<SVGAElement>('#sum-code .hx-map a.hx-mod[data-focus="src"]');
      return a && { label: a.querySelector(".hx-ml")?.textContent ?? null, name: a.getAttribute("aria-label"), cells: [...document.querySelectorAll<SVGAElement>("#sum-code .hx-map a.hx-cell")].map((c) => c.dataset.path) };
    });
    assert.ok(src, `${paradigm}: the src module is drawn`);
    assert.equal(src.label, "src +3 too small (2 flagged)", `${paradigm}: the header counts the files it doesn't draw, and the flagged ones among them`);
    assert.match(src.name ?? "", /^src, module: 4 files, 2 flagged: import cycle 2 \(observed\), 3 too small to draw/, `${paradigm}: the name counts the module's own files and the hidden ones`);
    assert.deepEqual(src.cells.filter((p) => p?.startsWith("src/")), ["src/schema.sql"], `${paradigm}: the specks are not drawn`);
    assert.deepEqual(errors, []);
    await page.close();
  }
});
