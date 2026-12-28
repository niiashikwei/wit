export class InvoiceNumber {
  private constructor(readonly year: number, readonly sequence: number) {}

  static parse(text: string): InvoiceNumber {
    const [y, s] = text.split("-").map(Number);
    return new InvoiceNumber(y, s);
  }

  toString() {
    return `${this.year}-${String(this.sequence).padStart(5, "0")}`;
  }
}
