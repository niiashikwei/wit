"use strict";

/** The port vehicles are kept behind; infra/ implements it. */
class VehicleRepository {
  async findById(_id) {
    throw new Error("not implemented");
  }
  async save(_vehicle) {
    throw new Error("not implemented");
  }
}

module.exports = { VehicleRepository };
