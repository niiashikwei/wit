// The stand-in DOM's own checks (test/helpers/standinDom.ts): the parts the Code tab's stage, map and
// canvas are mounted through in Node must behave as the browser's do, or a green unit test proves nothing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { event, makeDoc } from "./helpers/standinDom.ts";

const tree = () => {
  const doc = makeDoc();
  doc.show('<div id="outer"><ul id="list"><li id="a">A</li><li id="b">B</li></ul></div>');
  return { doc, outer: doc.find("#outer"), list: doc.find("#list"), a: doc.find("#a"), b: doc.find("#b") };
};

// @req PKG-8
test("an element's listeners are called by dispatchEvent, then its ancestors' and the document's, until one stops propagation", () => {
  const { doc, outer, list, a } = tree();
  const seen: string[] = [];
  const onA = (e: any) => seen.push(`a:${e.type}:${e.target.id}:${e.currentTarget.id}`);
  a.addEventListener("click", onA);
  list.addEventListener("click", (e: any) => seen.push(`list:${e.target.id}:${e.currentTarget.id}`));
  doc.addEventListener("click", (e: any) => seen.push(`doc:${e.target.id}`));
  assert.equal(a.dispatchEvent(event("click", a)), true, "not cancelled");
  assert.deepEqual(seen, ["a:click:a:a", "list:a:list", "doc:a"]);
  assert.deepEqual(doc.dispatched, ["a", "click"], "the last dispatch is still recorded");
  seen.length = 0;
  outer.addEventListener("click", () => seen.push("outer"));
  list.addEventListener("click", (e: any) => e.stopPropagation());
  a.dispatchEvent(event("click", a));
  assert.deepEqual(seen, ["a:click:a:a", "list:a:list"], "stopped at the list: neither outer nor the document hears it");
  seen.length = 0;
  a.removeEventListener("click", onA);
  a.dispatchEvent(event("click", a));
  assert.deepEqual(seen, ["list:a:list"], "a removed listener is not called");
  const cancel = event("click", a);
  a.addEventListener("click", (e: any) => e.preventDefault());
  assert.equal(a.dispatchEvent(cancel), false, "a prevented event reads as cancelled");
});

// @req PKG-8
test("an event dispatched without a target gets the element as its target, and a detached element's event never reaches the document", () => {
  const doc = makeDoc();
  const loose = doc.createElement("div");
  let heard = 0;
  doc.addEventListener("ping", () => heard++);
  let target: any = null;
  loose.addEventListener("ping", (e: any) => (target = e.target));
  loose.dispatchEvent({ type: "ping" });
  assert.equal(target, loose);
  assert.equal(heard, 0);
});

// @req PKG-8
test("pointer capture: setPointerCapture holds a pointer, hasPointerCapture reads it, release or pointerup lets it go, and captured events go to the holder", () => {
  const { doc, a, b } = tree();
  a.setPointerCapture(7);
  assert.equal(a.hasPointerCapture(7), true);
  assert.equal(b.hasPointerCapture(7), false);
  assert.equal(a.hasPointerCapture(8), false);
  const seen: string[] = [];
  a.addEventListener("pointermove", (e: any) => seen.push(`a:${e.pointerId}:${e.clientX}`));
  b.addEventListener("pointermove", () => seen.push("b"));
  doc.pointer("pointermove", b, { pointerId: 7, clientX: 10 });
  assert.deepEqual(seen, ["a:7:10"], "a captured pointer's move goes to the element holding it");
  b.releasePointerCapture(7);
  assert.equal(a.hasPointerCapture(7), true, "only the holder can release");
  a.releasePointerCapture(7);
  assert.equal(a.hasPointerCapture(7), false);
  doc.pointer("pointermove", b, { pointerId: 7 });
  assert.deepEqual(seen, ["a:7:10", "b"]);
  a.setPointerCapture(1);
  const up = doc.pointer("pointerup", b);
  assert.equal(up.pointerId, 1, "pointer 1, a mouse, by default");
  assert.equal(up.pointerType, "mouse");
  assert.equal(up.target, a);
  assert.equal(a.hasPointerCapture(1), false, "pointerup releases the capture");
  a.setPointerCapture(2);
  doc.pointer("pointercancel", a, { pointerId: 2 });
  assert.equal(a.hasPointerCapture(2), false, "so does pointercancel");
});

// @req PKG-8
test("a wheel event carries deltaY, ctrlKey and metaKey, and a key event carries isComposing", () => {
  const { a } = tree();
  const got: any[] = [];
  a.addEventListener("wheel", (e: any) => got.push([e.type, e.deltaY, e.ctrlKey, e.metaKey]));
  a.addEventListener("keydown", (e: any) => got.push([e.type, e.key, e.isComposing]));
  a.dispatchEvent(event("wheel", a, { deltaY: -120, ctrlKey: true }));
  a.dispatchEvent(event("wheel", a));
  a.dispatchEvent(event("keydown", a, { key: "Enter", isComposing: true }));
  a.dispatchEvent(event("keydown", a, { key: "Enter" }));
  assert.deepEqual(got, [
    ["wheel", -120, true, false],
    ["wheel", 0, false, false],
    ["keydown", "Enter", true],
    ["keydown", "Enter", false],
  ]);
});

// @req PKG-8
test("a template's markup lives in its content, not its children, and a deep clone of it can be appended", () => {
  const doc = makeDoc();
  doc.show('<template id="row"><li class="r"><b>x</b></li></template><ul id="out"></ul>');
  const tpl = doc.find("#row");
  assert.deepEqual(tpl.children, []);
  assert.equal(doc.find("li.r"), null, "a template's content is not in the document");
  assert.equal(tpl.content.children[0].className, "r");
  const out = doc.find("#out");
  out.appendChild(tpl.content.cloneNode(true));
  out.appendChild(tpl.content.cloneNode(true));
  assert.equal(out.querySelectorAll("li.r").length, 2, "a fragment's children move in, not the fragment");
  assert.equal(tpl.content.children.length, 1, "the template itself is unchanged");
  assert.equal(out.children[0].parent, out);
  assert.equal(out.querySelectorAll("b").length, 2, "deep: grandchildren come too");
  const made = doc.createElement("template");
  assert.equal(made.content.children.length, 0, "a created template has an empty content");
  const shallow = doc.find("li.r").cloneNode();
  assert.equal(shallow.children.length, 0);
  assert.equal(shallow.className, "r");
});

// @req PKG-8
test("insertBefore, replaceChildren and an innerHTML setter change an element's children, and the document records a mutation", () => {
  const { doc, list, a, b } = tree();
  const c = doc.createElement("li");
  c.id = "c";
  doc.mutated = false;
  list.insertBefore(c, b);
  assert.deepEqual(list.children.map((x: any) => x.id), ["a", "c", "b"]);
  assert.equal(doc.mutated, true);
  list.insertBefore(a, null);
  assert.deepEqual(list.children.map((x: any) => x.id), ["c", "b", "a"], "a null reference appends, moving the node");
  list.replaceChildren(b, c);
  assert.deepEqual(list.children.map((x: any) => x.id), ["b", "c"]);
  assert.equal(a.parent, null, "a replaced child is detached");
  list.replaceChildren();
  assert.deepEqual(list.children, []);
  list.innerHTML = '<li id="x">X</li><li id="y">Y</li>';
  assert.deepEqual(list.children.map((x: any) => x.id), ["x", "y"]);
  assert.equal(doc.getElementById("y").text, "Y");
  assert.equal(list.innerHTML, '<li id="x">X</li><li id="y">Y</li>', "read back as markup");
  list.innerHTML = "";
  assert.deepEqual(list.children, []);
  const img = doc.createElement("img");
  img.setAttribute("alt", "a \"b\" & c");
  list.appendChild(img);
  assert.equal(list.innerHTML, '<img alt="a &quot;b&quot; &amp; c">', "void elements have no end tag; attribute values are escaped");
});

// @req PKG-8
test("aria-activedescendant is written and read as an attribute, and activeDescendant resolves it to the element it names", () => {
  const { doc, list, b } = tree();
  assert.equal(doc.activeDescendant(list), null, "none named");
  list.setAttribute("aria-activedescendant", "b");
  assert.equal(list.getAttribute("aria-activedescendant"), "b");
  assert.equal(doc.activeDescendant(list), b);
  list.setAttribute("aria-activedescendant", "gone");
  assert.equal(doc.activeDescendant(list), null, "an id that names nothing resolves to nothing");
});

// @req PKG-8
test("a canvas's 2D context records each drawing call as [name, ...args] and each property set, reads back what was set, and has no WebGL", () => {
  const doc = makeDoc();
  doc.show('<canvas id="c" width="640" height="480"></canvas>');
  const c = doc.find("#c");
  assert.deepEqual([c.width, c.height], [640, 480]);
  const g = c.getContext("2d");
  assert.equal(c.getContext("2d"), g, "one context per canvas");
  assert.equal(g.canvas, c);
  assert.equal(g.fillStyle, "#000000", "the browser's defaults before a set");
  assert.equal(g.lineWidth, 1);
  g.fillStyle = "#f00";
  g.fillRect(1, 2, 3, 4);
  g.save();
  g.translate(10, 20);
  g.restore();
  assert.equal(g.fillStyle, "#f00");
  assert.deepEqual(g.calls, [["fillStyle=", "#f00"], ["fillRect", 1, 2, 3, 4], ["save"], ["translate", 10, 20], ["restore"]]);
  assert.equal(g.measureText("abcd").width, 24, "6 px a character");
  assert.deepEqual(g.calls.at(-1), ["measureText", "abcd"]);
  assert.equal(c.getContext("webgl2"), null);
  const made = doc.createElement("canvas");
  assert.deepEqual([made.width, made.height], [300, 150], "a new canvas is 300 by 150");
  made.width = 10;
  assert.equal(made.width, 10);
  made.getContext("2d").clearRect(0, 0, 10, 10);
  assert.deepEqual(made.getContext("2d").calls, [["clearRect", 0, 0, 10, 10]], "each canvas records its own");
});
