export class AccountNumber {
  constructor(readonly digits: string) {
    if (!/^\d{8}$/.test(digits)) throw new Error("account number");
  }
  toString() {
    return `${this.digits.slice(0, 4)}-${this.digits.slice(4)}`;
  }
}
