import { Account } from "../entities/account";
import { AccountNumber } from "../value-objects/account-number";
import { accountId } from "../value-objects/ids";

export class AccountBuilder {
  private number = "12345678";
  withNumber(n: string) {
    this.number = n;
    return this;
  }
  build() {
    return new Account(accountId("acc-test"), new AccountNumber(this.number), "EUR");
  }
}
