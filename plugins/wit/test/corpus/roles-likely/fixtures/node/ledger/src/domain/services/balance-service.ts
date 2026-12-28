import { JournalEntry } from "../entities/journal-entry";
import { Amount } from "../value-objects/amount";
import { AccountId } from "../value-objects/ids";

export class BalanceService {
  balanceOf(account: AccountId, entries: JournalEntry[], currency: string): Amount {
    return entries.reduce(
      (sum, e) => (e.credit === account ? sum.add(e.amount) : e.debit === account ? sum.subtract(e.amount) : sum),
      Amount.zero(currency),
    );
  }
}
