/**
 * Builds dist/: each src/**\/*.ts with its types stripped (Node's own stripper, no bundler), imports
 * renamed to .js, the domain folders kept, and a package.json that says they are ES modules. dist/ is
 * committed so `npx github:niiashikwei/wit` runs without a build: Node won't strip types inside node_modules.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, chmodSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join } from "node:path";

import { inlinePage } from "./inline.ts";

const root = join(import.meta.dirname, "..");
const src = join(root, "src");
const out = join(root, "dist");
rmSync(out, { recursive: true, force: true });
let n = 0;
for (const f of readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts")).sort()) {
  const js = stripTypeScriptTypes(readFileSync(join(src, f), "utf8"), { mode: "strip" })
    .replace(/(from\s+["']\.\.?\/[\w./-]+)\.ts(["'])/g, "$1.js$2")
    .replace(/(import\s*\(\s*["']\.\.?\/[\w./-]+)\.ts(["'])/g, "$1.js$2");
  const dest = join(out, f.replace(/\.ts$/, ".js"));
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, js);
  if (f === join("surfaces", "cli.ts")) chmodSync(dest, 0o755);
  n++;
}
// dist/ is a module package of its own: an installed plugin has no package.json of Wit's above it, and Node would
// otherwise take the module type from whatever package.json lies above the plugin cache (PKG-17).
writeFileSync(join(out, "package.json"), `${JSON.stringify({ type: "module" })}\n`);
console.log(`Built ${n} files into dist/`);

// The page: web/src/shell.html with the dashboard's modules inlined as one script, so the page
// stays a single file (it is also published as a claude.ai artifact).
const web = join(root, "web");
// web/src/code/metric-pics.js first, as the page bundles it: each Code metric's View, from the registry (DEF-5).
const { glossary, metricPicsModule } = await import("../src/core/definitions.ts");
writeFileSync(join(web, "src", "code", "metric-pics.js"), metricPicsModule());
writeFileSync(join(web, "dashboard.html"), inlinePage(readFileSync(join(web, "src", "shell.html"), "utf8"), (f) => readFileSync(join(web, "src", f), "utf8")));
console.log("Built web/dashboard.html");

// docs/glossary.md: every metric's definition, from the registry (`npm run check` fails when stale).
writeFileSync(join(root, "..", "..", "docs", "glossary.md"), glossary());
console.log("Built docs/glossary.md");
