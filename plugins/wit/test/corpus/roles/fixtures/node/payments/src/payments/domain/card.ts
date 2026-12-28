import { Entity, ValueObject } from '@shared/ddd';

export class CardNumber extends ValueObject<string> {
  masked() {
    return '**** ' + this.props.slice(-4);
  }
}

export class ExpiryDate extends ValueObject<{ month: number; year: number }> {}

export class CardHolder extends Entity<string> {
  constructor(id: string, readonly name: string) {
    super(id);
  }
}
