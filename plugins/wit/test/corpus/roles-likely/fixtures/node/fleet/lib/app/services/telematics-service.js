"use strict";
const fetch = require("node-fetch");

class TelematicsService {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
  }

  async lastPosition(vehicleId) {
    const res = await fetch(`${this.baseUrl}/vehicles/${vehicleId}/position`);
    return res.json();
  }
}

module.exports = { TelematicsService };
