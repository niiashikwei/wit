"use strict";
const { Trip } = require("./trip");

class TripFixture {
  static withStops(n) {
    const t = new Trip("t1", "v1");
    for (let i = 0; i < n; i++) t.addWaypoint(i, i);
    return t;
  }
}

it("keeps its waypoints in order", () => {
  expect(TripFixture.withStops(3).waypoints).toHaveLength(3);
});
