import { ValueObject } from '../../kernel/value-object.js';

export class Isbn extends ValueObject {
  static parse(text) {
    return new Isbn(text.replace(/-/g, ''));
  }
}
