import { Account } from "../../domain/entities/account";
import { AccountRepository } from "../../domain/ports/account-repository";
import { AccountNumber } from "../../domain/value-objects/account-number";
import { accountId } from "../../domain/value-objects/ids";

export class OpenAccountUseCase {
  constructor(private readonly accounts: AccountRepository) {}

  async run(number: string, currency: string): Promise<Account> {
    const account = new Account(accountId(crypto.randomUUID()), new AccountNumber(number), currency);
    await this.accounts.save(account);
    return account;
  }
}
