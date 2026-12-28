import { AggregateRoot } from '@node-ts/ddd';
import { LoanOpened } from './events';

export class Loan extends AggregateRoot {
  open(bookId: string) {
    this.when(new LoanOpened(bookId));
  }

  protected whenLoanOpened(e: LoanOpened) {
    void e;
  }
}
