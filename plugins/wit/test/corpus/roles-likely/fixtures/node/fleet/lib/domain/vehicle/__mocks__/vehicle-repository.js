"use strict";

// Jest manual mock: jest.mock("../vehicle-repository") picks this up.
class VehicleRepository {
  constructor() {
    this.findById = jest.fn();
    this.save = jest.fn();
  }
}

module.exports = { VehicleRepository };
