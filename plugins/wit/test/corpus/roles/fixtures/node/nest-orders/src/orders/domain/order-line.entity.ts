import { Entity } from '../../shared/domain/entity';

export class OrderLine extends Entity<string> {
  constructor(id: string, readonly sku: string, readonly quantity: number) {
    super(id);
  }
}
