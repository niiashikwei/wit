// Writes project/canvas.json in the 2.12 shape from boards.json and heights.json: boards in rows (80 px
// apart), a title1 note over each row. Every board gen.mjs wrote is listed, at its measured height.
import { readFileSync, writeFileSync } from "node:fs";
const DIR = process.argv[2];
const H = JSON.parse(readFileSync(`${DIR}/heights.json`, "utf8"));
const { rows, boards: list } = JSON.parse(readFileSync(`${DIR}/boards.json`, "utf8"));
const boards = {}, notes = {}, order = [];
let y = 0;
Object.entries(rows).forEach(([key, title], r) => {
  let x = 0, maxH = 0;
  for (const b of list.filter((b) => b.row === key)) {
    const h = H[b.file];
    if (!h) throw new Error(`no height for ${b.file}`);
    boards[b.file] = { x, y, w: b.w, h, title: b.title, ...(b.w < 1440 ? {} : { expand: "fill" }) };
    order.push(b.file);
    x += b.w + 80; maxH = Math.max(maxH, h);
  }
  notes[`t${r + 1}`] = { x: 0, y: y - 300, text: title, kind: "title1", maxW: x - 80 };
  y += maxH + 120 + 300;
});
if (order.length !== list.length) throw new Error("a board has no row");
const canvas = { v: 3, createdOnFiles: { v: 1, at: "2026-12-22T12:00:00Z" }, title: "Wit 2.16 mockups: seven tabs", launch: { view: "canvas" }, pages: [], boards, order, notes, designSystems: [] };
writeFileSync(`${DIR}/project/canvas.json`, JSON.stringify(canvas));
console.log(`canvas ok: ${order.length} boards`);
