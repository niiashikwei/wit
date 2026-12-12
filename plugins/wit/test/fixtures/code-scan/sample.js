// JavaScript fixture: hand counts sit beside each row of the table in code-scan.test.ts.
function plain(a, b) {
  const s = "if (x) { while }";
  return a + b;
}

function branches(x, y) {
  if (x > 0 && y > 0) {
    for (const v of [x, y]) {
      if (v === 3) continue;
    }
  } else if (x < 0 || y < 0) {
    return -1;
  } else {
    // a comment line does not count toward nloc
    return x ? 1 : 2;
  }
  return 0;
}

const arrow = (items) => items.filter((i) => i.ok ?? false).length;

class Store {
  #items = [];
  add = (item) => {
    if (!item) { return; }
    this.#items.push(item);
  };
  async *walk(depth) {
    while (depth > 0 && this.#items.length) {
      yield depth--;
    }
  }
  get size() { return this.#items.length; }
}

function fact(n) {
  return n <= 1 ? 1 : n * fact(n - 1);
}

function outer(list) {
  function inner(v) {
    return v || 0;
  }
  return list.map(inner);
}

function kind(x) {
  switch (x) {
    case 1:
    case 2:
      return "small";
    default:
      return "big";
  }
}

function retry(fn) {
  let n = 0;
  do {
    try {
      return fn();
    } catch (e) {
      n++;
    }
  } while (n < 3);
  return null;
}

function strings(s) {
  const re = /if|while|for/g;
  const t = `case ${s ? "a" : "b"} && ||`;
  /* if (x) {} */
  return re.test(t) && s.length > 0;
}

const obj = {
  handler: function () { return 1; },
  method({ a, b }, c) { return a && b && c; },
};
