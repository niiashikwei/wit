import { ValueObject } from 'types-ddd';

export class Plate extends ValueObject<{ value: string }> {
  static isValid(value: string) {
    return /^[A-Z0-9-]{2,10}$/.test(value);
  }
}
