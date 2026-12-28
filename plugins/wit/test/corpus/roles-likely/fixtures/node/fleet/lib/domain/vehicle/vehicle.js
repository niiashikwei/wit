"use strict";
const { VehicleId } = require("./vehicle-id");

class Vehicle {
  constructor(id, plate, capacityKg) {
    this.id = id;
    this.plate = plate;
    this.capacityKg = capacityKg;
    this.retired = false;
  }

  retire() {
    if (this.retired) throw new Error("already retired");
    this.retired = true;
  }

  static register(plate, capacityKg) {
    return new Vehicle(VehicleId.generate(), plate, capacityKg);
  }
}

module.exports = { Vehicle };
