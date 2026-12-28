"use strict";
const { VehicleRepository } = require("../domain/vehicle/vehicle-repository");
const { Vehicle } = require("../domain/vehicle/vehicle");

class MongoVehicleRepository extends VehicleRepository {
  constructor(db) {
    super();
    this.col = db.collection("vehicles");
  }
  async findById(id) {
    const doc = await this.col.findOne({ _id: id.value });
    return doc && Object.assign(Object.create(Vehicle.prototype), doc);
  }
  async save(v) {
    await this.col.replaceOne({ _id: v.id.value }, { ...v }, { upsert: true });
  }
}

module.exports = { MongoVehicleRepository };
