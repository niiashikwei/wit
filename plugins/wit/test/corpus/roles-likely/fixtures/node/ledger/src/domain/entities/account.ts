import { AccountId } from "../value-objects/ids";
import { AccountNumber } from "../value-objects/account-number";
import { Amount } from "../value-objects/amount";

export class Account {
  private balance: Amount;

  constructor(
    readonly id: AccountId,
    readonly number: AccountNumber,
    currency: string,
  ) {
    this.balance = Amount.zero(currency);
  }

  credit(a: Amount) {
    this.balance = this.balance.add(a);
  }

  debit(a: Amount) {
    if (this.balance.lessThan(a)) throw new Error("insufficient funds");
    this.balance = this.balance.subtract(a);
  }
}
