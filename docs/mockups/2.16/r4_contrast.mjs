import { readFileSync, existsSync } from "node:fs";
import { chromium } from "playwright";
const DIR = process.argv[2];
const { boards } = JSON.parse(readFileSync(`${DIR}/boards.json`, "utf8"));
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
    const out = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      const t = w.currentNode; if (!t.textContent.trim()) continue;
      const el = t.parentElement; const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || el.closest("[hidden],[aria-hidden=true] svg") || el.closest("svg")) continue;
      const r = el.getBoundingClientRect(); if (!r.width) continue;
      const fg = parse(cs.color); const bg = bgOf(el); const a = fg[3] ?? 1;
      const mix = fg.slice(0, 3).map((v, i) => v * a + bg[i] * (1 - a));
      const L1 = lum(mix), L2 = lum(bg.slice(0, 3)); const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      if (ratio < 4.5) out.push(`${ratio.toFixed(2)} "${t.textContent.trim().slice(0, 40)}"`);
    }
    return [...new Set(out)].slice(0, 8);
  });
  if (bad.length) console.log(name, bad);
  await page.close();
}
await browser.close();
