"use strict";

class Waypoint {
  constructor(lat, lng) {
    this.lat = lat;
    this.lng = lng;
    Object.freeze(this);
  }
}

class Trip {
  constructor(id, vehicleId) {
    this.id = id;
    this.vehicleId = vehicleId;
    this.waypoints = [];
    this.endedAt = null;
  }
  addWaypoint(lat, lng) {
    this.waypoints.push(new Waypoint(lat, lng));
  }
  end(at) {
    this.endedAt = at;
  }
}

module.exports = { Trip, Waypoint };
