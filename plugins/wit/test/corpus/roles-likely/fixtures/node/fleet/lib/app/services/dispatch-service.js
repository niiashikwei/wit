"use strict";
const { Trip } = require("../../domain/trip/trip");

class DispatchService {
  constructor(vehicles, trips, planner) {
    this.vehicles = vehicles;
    this.trips = trips;
    this.planner = planner;
  }

  async dispatch(vehicleId, origin, stops) {
    const vehicle = await this.vehicles.findById(vehicleId);
    if (!vehicle || vehicle.retired) throw new Error("vehicle unavailable");
    const trip = new Trip(`${vehicleId}-${Date.now()}`, vehicleId);
    for (const s of this.planner.plan(origin, stops)) trip.addWaypoint(s.lat, s.lng);
    await this.trips.save(trip);
    return trip;
  }
}

module.exports = { DispatchService };
