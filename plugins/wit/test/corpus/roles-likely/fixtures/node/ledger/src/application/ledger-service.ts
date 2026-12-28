import { JournalRepository } from "../domain/ports/journal-repository";
import { BalanceService } from "../domain/services/balance-service";
import { AccountId } from "../domain/value-objects/ids";

export class LedgerService {
  constructor(
    private readonly journal: JournalRepository,
    private readonly balances: BalanceService,
  ) {}

  async statement(account: AccountId, currency: string) {
    const entries = await this.journal.forAccount(account, 100);
    return { entries, balance: this.balances.balanceOf(account, entries, currency) };
  }
}
