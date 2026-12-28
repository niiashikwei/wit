import { DomainEvent, IDomainEvent } from '@shared/ddd';

export class PaymentCaptured extends DomainEvent {
  constructor(readonly transactionId: string) {
    super();
  }
}

export class PaymentRefunded implements IDomainEvent {
  occurredAt = new Date();
}

export class PaymentDeclinedError extends Error {}
