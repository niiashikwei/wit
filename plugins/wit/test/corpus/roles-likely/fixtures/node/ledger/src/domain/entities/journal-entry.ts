import { AccountId, EntryId } from "../value-objects/ids";
import { Amount } from "../value-objects/amount";

export class JournalEntry {
  constructor(
    readonly id: EntryId,
    readonly debit: AccountId,
    readonly credit: AccountId,
    readonly amount: Amount,
    readonly memo: string,
  ) {
    if (debit === credit) throw new Error("an entry needs two accounts");
  }
}
