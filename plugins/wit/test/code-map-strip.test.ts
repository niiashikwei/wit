// The family count strip (ARCH-22, ARCH-23; web/src/code/map.js, web/src/scene/canvas.js): at L0 and L1 each module
// carries a strip of its files' flags by family, in glyph order ("TDD 4 · S 2 · cycles 1"), its flag badges: in SVG in
// its header after its name, on a canvas in the scene for the header (2D) or the roof (2.5D). The property test: over
// random maps, every flag at HEAD is either drawn (its glyph on its file's cell) or counted in an ancestor (its
// module's strip, else the level's legend), and every count is the number of files with that family.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cvRenderMap } from "../web/src/code/map.js";
import { scHeldOf } from "../web/src/scene/model.js";
import { HX_FAMILIES, hxStrip, hxStripWords } from "../web/src/history/legend.js";
import { HX_LOD, hxStripShown } from "../web/src/history/lod.js";

type Flag = { family: string; observed: boolean };
type File = { path: string; group: string; bytes: number; scanned: boolean; nloc: number | null; complexity: number | null; churn: number; coverage: number | null; who: string | null; flags: Flag[] };
const file = (path: string, group: string, bytes: number, more: Partial<File> = {}): File => ({ path, group, bytes, scanned: true, nloc: 100, complexity: 4, churn: 10, coverage: 0.9, who: null, flags: [], ...more });
const href = (focus: string) => `#code?focus=${encodeURIComponent(focus)}`;
const opts = (more: Record<string, unknown> = {}) => ({ level: "system", focus: "", colour: "flags", href, tableHref: "#code?details=1", label: "Files", ...more });
const flags = (...fs: [string, boolean][]) => fs.map(([family, observed]) => ({ family, observed }));
const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const FAMILIES = (HX_FAMILIES as { value: string }[]).map((e) => e.value);
const SHORT = Object.fromEntries((hxStrip(FAMILIES.map((family) => ({ family, observed: true }))) as { family: string; short: string }[]).map((s) => [s.short, s.family]));

/** What the SVG draws: each file's glyphs, each module's strip (its counts and the text it shows) and its box, and the legend's counts. */
function readSvg(html: string) {
  const glyphs = new Map([...html.matchAll(/<a class="cv-node hx-cell[^"]*"[^>]*data-path="([^"]*)"[^>]*>(.*?)<\/a>/g)].map((m) => [unesc(m[1]!), new Set([...m[2]!.matchAll(/sc-g-([\w-]+)/g)].map((g) => g[1]!))]));
  const modules = new Map([...html.matchAll(/<a class="cv-node hx-mod[^"]*"[^>]*data-focus="([^"]*)"[^>]*data-strip="([^"]*)"[^>]*><rect class="hx-mbox" x="[^"]*" y="[^"]*" width="([^"]*)"[^>]*>.*?<\/a>(?:<text class="hx-strip"[^>]*>([^<]*)<\/text>)?/g)].map((m) => [
    unesc(m[1]!),
    { counts: Object.fromEntries(m[2]!.split(" ").filter(Boolean).map((x) => [x.split(":")[0]!, Number(x.split(":")[1])])), width: Number(m[3]), shown: m[4] ? unesc(m[4]) : "" },
  ]));
  const legend = Object.fromEntries([...html.matchAll(/<li class="hx-fam" data-family="([\w-]+)">.*?<span class="hx-n">([\d,]+)<\/span>/g)].map((m) => [m[1]!, Number(m[2]!.replace(/,/g, ""))]));
  return { glyphs, modules, legend };
}
/** A shown strip's segments, family → count. */
const shownCounts = (text: string) => Object.fromEntries(text ? text.split(" · ").map((s) => [SHORT[s.slice(0, s.lastIndexOf(" "))]!, Number(s.slice(s.lastIndexOf(" ") + 1).replace(/,/g, ""))]) : []);

// @req ARCH-22 ARCH-23
test("at L0 and L1 a module's header carries its strip after its name, hidden from assistive technology (its name counts each family) and outside its link; a module with no flags has none", () => {
  const files = [
    file("src/a/x.ts", "src/a", 50_000, { flags: flags(["cycles", true], ["solid", false]) }),
    file("src/a/y.ts", "src/a", 50_000, { flags: flags(["cycles", true]) }),
    file("src/a/z.ts", "src/a", 50_000),
    file("src/b/w.ts", "src/b", 150_000),
  ];
  for (const focus of ["", "src"]) {
    const html = cvRenderMap({ files, other: 0, capped: 0 }, opts({ level: focus ? "module" : "system", focus }));
    const strips = [...html.matchAll(/<text class="hx-strip"[^>]*>[^<]*<\/text>/g)].map((m) => m[0]);
    assert.equal(strips.length, 1, `${focus || "system"}: one module has flags`);
    assert.match(strips[0]!, /aria-hidden="true"/);
    assert.match(strips[0]!, />S 1 · cycles 2</, "glyph order: S before cycles");
    const a = /<a class="cv-node hx-mod[^"]*"[^>]*data-focus="src\/a"[^>]*>.*?<\/a>/.exec(html)![0];
    assert.doesNotMatch(a, /hx-strip/, "outside the link, so the link's visible text is its name's");
    assert.match(a, /data-strip="solid:1 cycles:2"/);
    assert.match(a, /aria-label="src\/a, module: 3 files, 2 flagged: single responsibility 1 \(likely\), import cycle 2 \(observed\)"/);
    assert.match(/<a class="cv-node hx-mod[^"]*"[^>]*data-focus="src\/b"[^>]*>/.exec(html)![0], /data-strip=""/);
  }
});

// @req ARCH-22
test("a strip that doesn't fit its module's header shows its leading whole segments, the name keeping its least room; none on a module with no header", () => {
  const all = flags(["solid", false], ["coupling", true], ["cycles", true], ["complexity", true], ["hotspot", true]);
  const files = [file("src/big/a.ts", "src/big", 400_000), file("src/thin/b.ts", "src/thin", 30_000, { flags: all })];
  const { modules } = readSvg(cvRenderMap({ files, other: 0, capped: 0 }, opts()));
  const thin = modules.get("src/thin")!;
  const full = hxStripShown(hxStripWords(hxStrip(all)), Infinity);
  assert.ok(thin.shown.length < full.length && full.startsWith(thin.shown), `a prefix: ${thin.shown}`);
  assert.ok(!thin.shown || full.slice(thin.shown.length).startsWith(" · "), "whole segments");
  assert.ok(thin.shown.length * HX_LOD.char <= thin.width + 1 - 10 - HX_LOD.labelMin, "the name keeps its room");
  assert.equal(Object.keys(thin.counts).length, 5, "the link's data keeps every family");
});

// @req ARCH-22 ARCH-24
test("on a canvas each module's box in the scene carries its strip's segments, in 2D and 2.5D; a file's box none", () => {
  const files = [file("src/a/x.ts", "src/a", 50_000, { flags: flags(["hotspot", true], ["solid", false]) }), file("src/b/y.ts", "src/b", 50_000)];
  for (const d3 of [null, "0"]) {
    const html = cvRenderMap({ files, other: 0, capped: 0 }, opts({ svgMax: 1, d3 }));
    const scene = scHeldOf(/data-scene-id="([^"]*)"/.exec(html)![1]!) as { boxes: { key: string; strip?: string[] }[] };
    const by = Object.fromEntries(scene.boxes.map((b) => [b.key, b.strip]));
    assert.deepEqual([by["src/a"], by["src/b"], by["src/a/x.ts"]], [["S 1", "hotspot 1"], undefined, undefined], `d3 ${d3}`);
  }
});

/** A seeded random number in [0, 1). */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A random map under `src`: modules src/mN of 1 to 40 files, and loose files in src itself; sizes from 100 B to 200 KB; each file a random set of flags. */
function randomMap(rnd: () => number) {
  const files: File[] = [];
  const pick = () => FAMILIES.filter(() => rnd() < 0.25).map((family) => ({ family, observed: rnd() < 0.7 }));
  const size = () => Math.round(100 * 2000 ** rnd());
  const mods = 1 + Math.floor(rnd() * 12);
  for (let m = 0; m < mods; m++) for (let i = 0, n = 1 + Math.floor(rnd() * 40); i < n; i++) files.push(file(`src/m${m}/f${i}.ts`, `src/m${m}`, size(), { flags: pick() }));
  for (let i = 0, n = Math.floor(rnd() * 6); i < n; i++) files.push(file(`src/l${i}.ts`, "src", size(), { flags: pick() }));
  return files.sort((a, b) => (a.path < b.path ? -1 : 1));
}

// @req ARCH-22
test("property: over random maps at L0 and L1, in SVG and on a canvas, every flag is drawn as its glyph or counted in an ancestor (its module's strip, else the legend), and each count is the files with that family", () => {
  const rnd = random(2012);
  for (let run = 0; run < 60; run++) {
    const files = randomMap(rnd);
    const count = (fs: File[], family: string) => fs.filter((f) => f.flags.some((x) => x.family === family)).length;
    for (const [level, focus] of [["system", ""], ["module", "src"]] as const) {
      const html = cvRenderMap({ files, other: 0, capped: 0 }, opts({ level, focus }));
      const { glyphs, modules, legend } = readSvg(html);
      for (const family of FAMILIES) assert.equal(legend[family] ?? 0, count(files, family), `run ${run} ${level}: the legend counts ${family}`);
      // A file's module is its group, but at L1 the focus's own files are loose: the level is their ancestor.
      const groupOf = (f: File) => f.group;
      assert.equal(modules.size, new Set(files.map(groupOf).filter((g) => g !== focus)).size, `run ${run} ${level}: every module read, none lost to the reader`);
      for (const [key, m] of modules) {
        const own = files.filter((f) => groupOf(f) === key);
        for (const family of FAMILIES) assert.equal(m.counts[family] ?? 0, count(own, family), `run ${run} ${level}: ${key}'s strip counts ${family}`);
        for (const [family, n] of Object.entries(shownCounts(m.shown))) assert.equal(n, m.counts[family], `run ${run}: ${key} shows ${family} as counted`);
      }
      for (const f of files) {
        for (const x of f.flags) {
          const drawn = glyphs.get(f.path)?.has(x.family) ?? false;
          const strip = modules.get(groupOf(f));
          // Counted in its module's strip (its data and name count every family; the header shows what fits), or for a file loose in the level, in the legend.
          assert.ok(drawn || (strip ? (strip.counts[x.family] ?? 0) > 0 : (legend[x.family] ?? 0) > 0), `run ${run} ${level}: ${f.path}'s ${x.family}`);
        }
      }
      // On a canvas (no glyphs): each module's box counts its files' flags.
      const canvas = cvRenderMap({ files, other: 0, capped: 0 }, opts({ level, focus, svgMax: 1 }));
      const boxes = (scHeldOf(/data-scene-id="([^"]*)"/.exec(canvas)![1]!) as { boxes: { key: string; kind: string; strip?: string[] }[] }).boxes;
      for (const b of boxes.filter((x) => x.kind === "module")) {
        const own = files.filter((f) => groupOf(f) === b.key);
        assert.deepEqual(shownCounts((b.strip ?? []).join(" · ")), Object.fromEntries(FAMILIES.filter((fam) => count(own, fam)).map((fam) => [fam, count(own, fam)])), `run ${run} ${level}: ${b.key} on the canvas`);
      }
    }
  }
});
