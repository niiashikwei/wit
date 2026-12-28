"use strict";
const { Vehicle } = require("../../lib/domain/vehicle/vehicle");

class FakeVehicleRepository {
  constructor() {
    this.items = new Map();
  }
  async findById(id) {
    return this.items.get(id.value);
  }
  async save(v) {
    this.items.set(v.id.value, v);
  }
}

test("a retired vehicle can't be retired twice", async () => {
  const repo = new FakeVehicleRepository();
  const v = Vehicle.register("AB12CD", 900);
  await repo.save(v);
  v.retire();
  expect(() => v.retire()).toThrow();
});
