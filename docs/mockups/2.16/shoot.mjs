// Screenshots each plain preview to shots/<name>.png (full page, at the board's width from boards.json) and
// records each page's height in heights.json, so the generator can size its artboards and canvas.json.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { chromium } from "playwright";
const DIR = process.argv[2];
const { boards } = JSON.parse(readFileSync(`${DIR}/boards.json`, "utf8"));
// The same lookup as plugins/wit/test/e2e/launch.ts (CHROME).
const CHROME = [process.env.CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => p && existsSync(p));
const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-first-run", "--no-default-browser-check"] });
const heights = {};
for (const b of boards) {
  const name = b.file.replace(/\.dc\.html$/, "");
  const page = await browser.newPage({ viewport: { width: b.w, height: b.w < 1440 ? 800 : 900 }, deviceScaleFactor: 1 });
  await page.goto(`file://${DIR}/preview/${name}.html`);
  heights[b.file] = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight));
  await page.screenshot({ path: `${DIR}/shots/${name}.png`, fullPage: true });
  await page.close();
}
await browser.close();
writeFileSync(`${DIR}/heights.json`, JSON.stringify(heights, null, 1));
console.log(heights);
