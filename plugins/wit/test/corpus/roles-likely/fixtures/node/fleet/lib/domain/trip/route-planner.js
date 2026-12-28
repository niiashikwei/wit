"use strict";

/** Orders a trip's stops by distance: domain logic that belongs to no one trip. */
class RoutePlanner {
  plan(origin, stops) {
    const left = [...stops];
    const out = [];
    let here = origin;
    while (left.length) {
      left.sort((a, b) => dist(here, a) - dist(here, b));
      here = left.shift();
      out.push(here);
    }
    return out;
  }
}

const dist = (a, b) => Math.hypot(a.lat - b.lat, a.lng - b.lng);

module.exports = { RoutePlanner };
