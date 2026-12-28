export class CustomerId {
  constructor(readonly value: string) {
    Object.freeze(this);
  }

  equals(other: CustomerId): boolean {
    return other.value === this.value;
  }

  toString(): string {
    return this.value;
  }
}
