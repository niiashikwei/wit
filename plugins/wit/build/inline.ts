/**
 * Inlines the dashboard's ES modules (web/src/*.js) into its page as one classic script that
 * defines `W`, the modules' exports. Imports between the modules are dropped: they share a scope.
 */
export const MODULES = [
  "format.js", "charts.js", "lens.js", "views.js", "code/pics.js", "nav.js", "live.js", "liveroutes.js", "host.js",
  // The Code view's renderers (shared by every design), each after what it imports.
  // The Map's scene and legend (ARCH-22): its glyphs, layout, small-size rules, entry table and gestures (UX-23, UX-25) and its stage (UX-22), before the renderers.
  "scene/svg.js", "history/layout.js", "history/lod.js", "history/legend.js", "history/gestures.js", "history/range.js", "history/summary.js", "history/timemap.js", "code/mutes.js", "history/playback.js", "history/timeline.js", "history/said.js", "history/head.js", "history/loader.js", "history/frames.js", "history/asker.js", "scene/stage.js", "scene/canvas.js",
  "code/treemap.js", "code/map.js", "code/depmap.js", "code/depmatrix.js", "code/metrics.js", "code/view.js", "code/notices.js",
  // The paradigms: shared helpers, then one file per paradigm, then the registry (which reads them all).
  "paradigms/geometry.js", "paradigms/shared.js", "paradigms/items.js", "paradigms/model.js", "paradigms/classic.js", "paradigms/samsara.js", "paradigms/matrix.js", "paradigms/removed.js", "paradigms/index.js",
];

export function bundle(read: (file: string) => string, modules = MODULES): string {
  const names: string[] = [];
  const body = modules
    .map((f) => {
      const src = read(f).replace(/^import\s[^;]*;\s*$/gm, "");
      for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([\w$]+)/gm)) names.push(m[1]!);
      return `// ${f}\n${src.replace(/^export\s+/gm, "")}`;
    })
    .join("\n");
  return `const W = (() => {\n"use strict";\n${body}\nreturn { ${names.join(", ")} };\n})();`;
}

export function inlinePage(shell: string, read: (file: string) => string): string {
  if (!shell.includes("<!-- @inline lib -->")) throw new Error("shell.html has no <!-- @inline lib --> marker");
  const js = bundle(read).replace(/<\/script/gi, "<\\/script");
  return shell.replace("<!-- @inline lib -->", () => `<script>\n${js}\n</script>`);
}
