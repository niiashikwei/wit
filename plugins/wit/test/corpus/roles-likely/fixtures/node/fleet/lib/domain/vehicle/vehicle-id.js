"use strict";
const crypto = require("node:crypto");

class VehicleId {
  constructor(value) {
    this.value = value;
    Object.freeze(this);
  }
  static generate() {
    return new VehicleId(crypto.randomUUID());
  }
  equals(other) {
    return other instanceof VehicleId && other.value === this.value;
  }
}

module.exports = { VehicleId };
