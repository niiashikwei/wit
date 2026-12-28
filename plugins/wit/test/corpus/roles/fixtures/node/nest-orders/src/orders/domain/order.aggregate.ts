import { AggregateRoot } from '@nestjs/cqrs';
import { OrderPlacedEvent } from './events/order-placed.event';
import { OrderLine } from './order-line.entity';
import { Money } from '../../shared/domain/money';

export class Order extends AggregateRoot {
  private readonly lines: OrderLine[] = [];

  constructor(private readonly id: string, private total: Money) {
    super();
  }

  addLine(line: OrderLine): void {
    this.lines.push(line);
  }

  place(): void {
    this.apply(new OrderPlacedEvent(this.id));
  }
}
