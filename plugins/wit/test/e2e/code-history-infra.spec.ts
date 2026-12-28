/**
 * Infra as entities (ARCH-41, 2.15) in headless Chrome, on a small seed with a workflow that gains a job, a Dockerfile
 * that loses a stage, a compose file and a Terraform file: the ci: root sits after api: and db: and holds each Infra
 * file a cell of one unit; focus=ci:<file> draws its jobs, stages, services or resources (L2) and an entity its level
 * with it active (L3), Backspace going up; Dependencies and Matrix are not offered under ci: (the pipeline DAG is
 * 2.17's); History's Infra section counts them added, changed and removed with a Show me on ci:, and a removed stage is
 * a ghost at its file's level; axe is clean in every design.
 *
 * Run: npm run build && npx playwright test code-history-infra.spec
 */
import assert from "node:assert/strict";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { scenario } from "../sim/scenario-types.ts";
import { DAY, NOW } from "../sim/time.ts";
import { axe, openPage, settle, uiTest, type Page } from "./fixtures.ts";
import { historyAt, SHAS, seedScenario } from "./history.ts";

const WF = ".github/workflows/ci.yml";
const workflow = (test: boolean) => `on: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: make\n${test ? "  test:\n    needs: build\n    runs-on: ubuntu-latest\n    steps:\n      - run: make test\n" : ""}`;
const dockerfile = (app: boolean) => `FROM node:24 AS deps\nRUN npm ci\n${app ? "FROM deps AS app\nCMD [\"node\", \"index.js\"]\n" : ""}`;
const infra = scenario({
  name: "infra",
  steps: [
    { id: "c0", at: NOW - 5 * DAY, msg: "feat: start", files: { "src/index.ts": "export const one = 1;\n", [WF]: workflow(false), Dockerfile: dockerfile(true) } },
    { id: "c1", at: NOW - 4 * DAY, msg: "chore: release", files: { "README.md": "# infra\n" }, tag: "v1.0.0" },
    { id: "c2", at: NOW - 3 * DAY, msg: "ci: a test job and a database", files: { [WF]: workflow(true), "compose.yaml": "services:\n  db:\n    image: postgres:16\n" } },
    { id: "c3", at: NOW - 2 * DAY, msg: "build: one stage", files: { Dockerfile: dockerfile(false) } },
    { id: "c4", at: NOW - DAY, msg: "infra: a bucket", files: { "infra/main.tf": 'resource "aws_s3_bucket" "logs" {\n  bucket = "logs"\n}\n' } },
  ],
  expect: {},
});

const test = uiTest("wit-history-infra", { extra: seedScenario(infra) }, "running");
const DESIGNS: string[] = (PARADIGMS as { id: string }[]).map((p) => p.id);
const sha = (id: string) => SHAS.get("infra")![id]!;
const sha7 = (id: string) => sha(id).slice(0, 7);
const q = (focus: string) => encodeURIComponent(focus);

/** Waits for the Map's tree at a focus (and, given, a cell), then settles. */
async function treeAt(page: Page, focus: string, cell?: string) {
  await page.waitForFunction((f) => document.querySelector<HTMLElement>("#sum-code #hx-tree")?.dataset.focus === f, focus, { timeout: 30_000 });
  if (cell) await page.waitForSelector(`#hx-tree [data-focus="${cell}"]`, { timeout: 30_000 });
  await settle(page);
}
/** Each treeitem in tree order: its focus, kind keyline, change class, whether ringed, its name and its first rect's area. */
const items = (page: Page) =>
  page.$$eval("#hx-tree [role=treeitem]", (as) =>
    as
      .map((a) => {
        const r = a.querySelector("rect");
        return {
          focus: a.getAttribute("data-focus")!,
          pos: Number(a.getAttribute("aria-posinset")),
          kind: a.querySelector("rect.hx-key")?.getAttribute("data-kind") ?? null,
          change: ["hx-chg", "hx-gone", "hx-later"].find((c) => a.classList.contains(c)) ?? null,
          sel: a.classList.contains("hx-sel"),
          name: a.getAttribute("aria-label")!,
          area: r ? Number(r.getAttribute("width")) * Number(r.getAttribute("height")) : 0,
        };
      })
      .sort((x, y) => x.pos - y.pos),
  );
const kinds = (page: Page) => page.$$eval(".hx-legend .hx-kinds li", (ls) => ls.map((l) => l.textContent!.trim()));

// @req ARCH-41
test("Now: the ci: root comes after the source root and holds each Infra file a cell of one unit area; focus=ci:<file> draws its jobs (L2) and a job its level with it active (L3), Backspace going up; Dependencies and Matrix aren't offered under ci:", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code");
  await treeAt(page, "", "ci:");
  const all = await items(page);
  const root = all.find((x) => x.focus === "ci:")!;
  assert.ok(all.filter((x) => !x.focus.startsWith("ci:")).every((x) => x.pos < root.pos), "every source item comes before the ci: root");
  assert.match(root.name, /^Infra, root: 4 infra files/);
  const files = all.filter((x) => x.focus.startsWith("ci:") && x.focus !== "ci:");
  assert.deepEqual(files.map((x) => [x.focus, x.kind]), [[`ci:${WF}`, "infra-file"], ["ci:Dockerfile", "infra-file"], ["ci:compose.yaml", "infra-file"], ["ci:infra/main.tf", "infra-file"]], "the workflow, the Dockerfile, the compose file and the Terraform file, by key; no job at the system level");
  assert.ok(files.every((c) => Math.abs(c.area - files[0]!.area) < 1), `one unit area each: ${files.map((c) => c.area).join(" and ")}`);

  await page.goto(`${S.base}#code?focus=${q(`ci:${WF}`)}`);
  await treeAt(page, `ci:${WF}`, `ci:${WF}#test`);
  assert.equal(await page.textContent("#sum-code .hx-level"), "L2 File");
  assert.deepEqual((await items(page)).map((x) => [x.focus, x.kind]), [[`ci:${WF}#build`, "job"], [`ci:${WF}#test`, "job"]]);
  assert.deepEqual(await kinds(page), ["CI job2"]);
  assert.deepEqual(await page.$$eval("#sum-code .cv-views a", (as) => as.map((a) => a.getAttribute("data-pic"))), ["map", "tests", "delivery"], "Dependencies and Matrix aren't offered under ci:; Delivery (2.16) is, as at every focus");

  await page.goto(`${S.base}#code?focus=${q(`ci:${WF}#test`)}`);
  await treeAt(page, `ci:${WF}#test`, `ci:${WF}#test`);
  assert.equal(await page.textContent("#sum-code .hx-level"), "L3 Symbol");
  const active = await page.$eval("#hx-tree", (t) => document.getElementById(t.getAttribute("aria-activedescendant")!)!.getAttribute("data-focus"));
  assert.equal(active, `ci:${WF}#test`, "the job the link names is the active item");
  assert.match((await items(page)).find((x) => x.focus === `ci:${WF}#test`)!.name, /^test, CI job:/);
  await page.focus("#hx-tree");
  await page.keyboard.press("Backspace");
  await treeAt(page, `ci:${WF}`);
  await page.keyboard.press("Backspace");
  await treeAt(page, "ci:", `ci:${WF}`);
  await page.keyboard.press("Backspace");
  await treeAt(page, "", "ci:");

  // A ci: link to Dependencies draws the Map: the pipeline graph is 2.17's.
  await page.goto(`${S.base}#code?focus=${q("ci:Dockerfile")}&pic=deps`);
  await treeAt(page, "ci:Dockerfile", "ci:Dockerfile#deps");
  assert.deepEqual((await items(page)).map((x) => [x.focus, x.kind]), [["ci:Dockerfile#deps", "stage"]]);
  assert.deepEqual(errors, []);
  await page.close();
});

/** Waits for History's summary: the server's headline drawn in the panel. */
async function summaryAt(page: Page) {
  await historyAt(page);
  await page.waitForFunction(() => !!document.querySelector("#hx-panel .hs-head")?.textContent?.trim(), null, { timeout: 30_000 });
  await settle(page);
}

// @req ARCH-41
test("History: the Infra section counts the range's jobs, stages, services and resources and lists each added or removed with its commit, a Show me on ci:; at the playhead a removed stage is a ghost at its file's level", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?from=v1.0.0&to=HEAD");
  await summaryAt(page);
  assert.match((await page.textContent('#hx-panel .hs-sec[data-section="infra"]')) ?? "", /Infra\s*3 → 5/, "a job, two stages at A; two jobs, a stage, a service and a resource at B");
  await page.click("#hs-d-infra");
  await page.waitForSelector("#hs-infra .hs-entity");
  const rows = await page.$$eval("#hs-infra .hs-entity", (ls) => ls.map((l) => [l.getAttribute("data-key"), l.querySelector(".hs-cls")!.textContent, l.querySelector(".hs-story")!.textContent]));
  assert.deepEqual(rows, [
    [`ci:${WF}#test`, "added", `CI job ${WF}#test added in ${sha7("c2")}`],
    ["ci:compose.yaml#db", "added", `compose service compose.yaml#db added in ${sha7("c2")}`],
    ["ci:infra/main.tf#aws_s3_bucket.logs", "added", `Terraform resource infra/main.tf#aws_s3_bucket.logs added in ${sha7("c4")}`],
    ["ci:Dockerfile#app", "removed", `Docker stage Dockerfile#app removed in ${sha7("c3")}`],
  ]);
  await page.click(`#hs-infra .hs-entity[data-key="ci:${WF}#test"] > .hs-d`);
  const show = page.locator(`#hs-infra .hs-entity[data-key="ci:${WF}#test"] a.hs-show`);
  await show.waitFor();
  await show.click();
  await page.waitForFunction(() => /[?&]focus=ci/.test(location.hash), null, { timeout: 10_000 });
  await historyAt(page);
  await treeAt(page, `ci:${WF}#test`, `ci:${WF}#test`);

  await page.goto(`${S.base}#code?focus=${q("ci:Dockerfile")}&from=v1.0.0&to=HEAD&at=${sha("c4")}`);
  await historyAt(page);
  await treeAt(page, "ci:Dockerfile", "ci:Dockerfile#app");
  await page.waitForFunction(() => document.querySelector('#hx-tree [data-focus="ci:Dockerfile#app"]')?.classList.contains("hx-gone"), null, { timeout: 30_000 });
  assert.deepEqual(await kinds(page), ["Docker stage2(1 removed)"]);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-41
test("axe is clean on the ci: root, an Infra file's level and a job's, in Now and History, in every design", async ({ S }) => {
  for (const paradigm of DESIGNS) {
    for (const [hash, focus, cell] of [
      ["#code", "", "ci:"],
      [`#code?focus=${q(`ci:${WF}`)}`, `ci:${WF}`, `ci:${WF}#build`],
      [`#code?focus=${q("ci:Dockerfile")}&from=v1.0.0&to=HEAD&at=${sha("c4")}`, "ci:Dockerfile", "ci:Dockerfile#app"],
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
