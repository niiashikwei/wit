import { Event } from '@node-ts/bus-messages';

export class LoanOpened extends Event {
  static readonly NAME = 'library/loan-opened';
  $name = LoanOpened.NAME;
  $version = 0;
  constructor(readonly bookId: string) {
    super();
  }
}
