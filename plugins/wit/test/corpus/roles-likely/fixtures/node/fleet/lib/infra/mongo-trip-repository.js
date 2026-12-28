"use strict";

class MongoTripRepository {
  constructor(db) {
    this.col = db.collection("trips");
  }
  async save(trip) {
    await this.col.replaceOne({ _id: trip.id }, { ...trip }, { upsert: true });
  }
  async byVehicle(vehicleId) {
    return this.col.find({ vehicleId }).toArray();
  }
}

module.exports = { MongoTripRepository };
