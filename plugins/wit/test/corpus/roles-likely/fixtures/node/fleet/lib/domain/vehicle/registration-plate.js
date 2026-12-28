"use strict";

class RegistrationPlate {
  constructor(text) {
    const normalised = String(text).toUpperCase().replace(/\s+/g, "");
    if (!/^[A-Z0-9]{2,8}$/.test(normalised)) throw new Error("invalid plate");
    this.text = normalised;
    Object.freeze(this);
  }
  equals(other) {
    return other.text === this.text;
  }
}

module.exports = { RegistrationPlate };
