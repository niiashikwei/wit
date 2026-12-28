export class InvoiceId {
  constructor(public readonly value: string) {
    if (!/^inv_[a-z0-9]+$/.test(value)) throw new Error("bad invoice id");
  }

  equals(o: InvoiceId) {
    return o.value === this.value;
  }
}
