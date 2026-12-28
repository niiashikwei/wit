import { AggregateRoot } from '../../kernel/aggregate-root.js';

export default class Book extends AggregateRoot {
  constructor(id, isbn, title) {
    super(id);
    this.isbn = isbn;
    this.title = title;
  }
}
