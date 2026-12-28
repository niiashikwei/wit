import { AggregateRoot } from '@nestjs/cqrs';

export class Transaction extends AggregateRoot {
  constructor(readonly id: string, private amountCents: number) {
    super();
  }
}
