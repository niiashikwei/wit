// Checks every built board, and fails the build on a problem:
// - text contrast below 4.5:1 (HTML text, and SVG text by its fill against what is behind the svg);
// - SVG text drawn under 11 px on screen (its font size × the svg's scale);
// - markup leaked into visible text ("font:" or a #rrggbb colour), as a regex over HTML once spliced a link into a style;
// - project/canvas.json not listing every board, or a board's canvas height or $preview height differing from heights.json.
import { readFileSync, existsSync } from "node:fs";
import { chromium } from "playwright";
const DIR = process.argv[2];
const { boards } = JSON.parse(readFileSync(`${DIR}/boards.json`, "utf8"));
const heights = JSON.parse(readFileSync(`${DIR}/heights.json`, "utf8"));
const canvas = JSON.parse(readFileSync(`${DIR}/project/canvas.json`, "utf8"));
const problems = [];
for (const b of boards) {
  if (!canvas.boards[b.file]) problems.push(`canvas.json: no ${b.file}`);
  else if (canvas.boards[b.file].h !== heights[b.file]) problems.push(`canvas.json: ${b.file} h ${canvas.boards[b.file].h} ≠ ${heights[b.file]}`);
  const html = readFileSync(`${DIR}/project/${b.file}`, "utf8");
  const m = /"\$preview":\{"width":(\d+),"height":(\d+)\}/.exec(html);
  if (!m || Number(m[2]) !== heights[b.file]) problems.push(`${b.file}: $preview height ${m?.[2]} ≠ ${heights[b.file]}`);
  if (!html.startsWith("<!doctype html>") || !html.includes('<script src="./support.js"></script>') || !html.includes("data-dc-script")) problems.push(`${b.file}: not in the .dc.html shape`);
}
if (Object.keys(canvas.boards).length !== boards.length) problems.push(`canvas.json lists ${Object.keys(canvas.boards).length} boards, not ${boards.length}`);
const CHROME = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath: CHROME });
for (const b of boards) {
  const name = b.file.replace(/\.dc\.html$/, "");
  const page = await browser.newPage({ viewport: { width: b.w, height: 900 } });
  await page.goto(`file://${DIR}/preview/${name}.html`);
  const bad = await page.evaluate(() => {
    const parse = (c) => { const m = c.match(/[\d.]+/g); return m ? m.map(Number) : null; };
    const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const bgOf = (el) => { while (el) { const c = parse(getComputedStyle(el).backgroundColor); if (c && (c.length < 4 || c[3] > 0.5)) return c; el = el.parentElement; } return [255, 255, 255]; };
    const ratio = (fg, bg) => { const a = fg[3] ?? 1; const mix = fg.slice(0, 3).map((v, i) => v * a + bg[i] * (1 - a)); const L1 = lum(mix), L2 = lum(bg.slice(0, 3)); return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); };
    const out = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      const t = w.currentNode; if (!t.textContent.trim()) continue;
      const el = t.parentElement; const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || el.closest("[hidden]") || el.closest("svg")) continue;
      const r = el.getBoundingClientRect(); if (!r.width) continue;
      const k = ratio(parse(cs.color), bgOf(el));
      // Large text (24 px, or 18.7 px bold) needs 3:1.
      const large = parseFloat(cs.fontSize) >= 24 || (parseFloat(cs.fontSize) >= 18.66 && Number(cs.fontWeight) >= 700);
      if (k < (large ? 3 : 4.5)) out.push(`contrast ${k.toFixed(2)} "${t.textContent.trim().slice(0, 40)}"`);
    }
    // SVG text: its fill against the svg's own background, or what is behind it; and its size on screen.
    for (const te of document.querySelectorAll("svg text")) {
      if (te.closest("[hidden]") || !te.getBoundingClientRect().width || !te.textContent.trim()) continue;
      const svg = te.ownerSVGElement, cs = getComputedStyle(te);
      const size = parseFloat(cs.fontSize) * Math.abs(te.getScreenCTM().a);
      if (size < 10.95) out.push(`svg text ${size.toFixed(1)} px "${te.textContent.trim().slice(0, 40)}"`);
      const fill = parse(cs.fill || "");
      // A label drawn on a shape names that shape's colour in data-on; otherwise it is read against the svg's background.
      const on = te.getAttribute("data-on") ? parse(te.getAttribute("data-on").replace(/^#(..)(..)(..)$/, (m, r, g, b) => `${parseInt(r, 16)},${parseInt(g, 16)},${parseInt(b, 16)}`)) : null;
      if (fill && (on || !svg.querySelector("linearGradient"))) { const k = ratio(fill, on ?? bgOf(svg)); if (k < 4.5) out.push(`svg contrast ${k.toFixed(2)} "${te.textContent.trim().slice(0, 40)}"`); }
    }
    const leak = /font:|#[0-9a-fA-F]{6}\b/.exec(document.body.innerText);
    if (leak) out.push(`markup in visible text: “${document.body.innerText.slice(Math.max(0, leak.index - 30), leak.index + 30).replace(/\s+/g, " ")}”`);
    return [...new Set(out)].slice(0, 12);
  });
  for (const x of bad) problems.push(`${name}: ${x}`);
  await page.close();
}
await browser.close();
if (problems.length) { console.log(problems.join("\n")); process.exit(1); }
console.log(`check ok: ${boards.length} boards`);
