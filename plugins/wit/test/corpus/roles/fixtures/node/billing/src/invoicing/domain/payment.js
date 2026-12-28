'use strict';
const { Entity, ValueObject } = require('../../core/ddd');

class Payment extends Entity {
  constructor(props, id) {
    super(props, id);
  }
}

class PaymentMethod extends ValueObject {}

// Named like an entity, but a plain record of the gateway's reply.
class PaymentEntity {
  constructor(raw) {
    this.raw = raw;
  }
}

module.exports = { Payment, PaymentMethod, PaymentEntity };
