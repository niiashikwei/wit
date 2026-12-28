import { ValueObject } from '../../core/ddd';

export class Currency extends ValueObject<{ code: string }> {}

export class CurrencyEntity {
  code = 'EUR';
}
