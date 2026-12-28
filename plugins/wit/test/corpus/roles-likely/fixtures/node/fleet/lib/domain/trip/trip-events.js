"use strict";

class TripStarted {
  constructor(tripId, at) {
    this.tripId = tripId;
    this.at = at;
  }
}

class TripEnded {
  constructor(tripId, at, km) {
    this.tripId = tripId;
    this.at = at;
    this.km = km;
  }
}

module.exports = { TripStarted, TripEnded };
