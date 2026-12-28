import { Aggregate } from 'mongoose';

type SalesRow = { _id: string; total: number };

export class SalesPipeline extends Aggregate<SalesRow[]> {
  byMonth() {
    return this.group({ _id: '$month', total: { $sum: '$amount' } });
  }
}
