import { JournalEntry } from "../../domain/entities/journal-entry";
import { AccountRepository } from "../../domain/ports/account-repository";
import { JournalRepository } from "../../domain/ports/journal-repository";
import { Amount } from "../../domain/value-objects/amount";
import { AccountId, entryId } from "../../domain/value-objects/ids";

export class PostEntryUseCase {
  constructor(
    private readonly accounts: AccountRepository,
    private readonly journal: JournalRepository,
  ) {}

  async run(debit: AccountId, credit: AccountId, amount: Amount, memo: string) {
    const [from, to] = await Promise.all([this.accounts.get(debit), this.accounts.get(credit)]);
    from.debit(amount);
    to.credit(amount);
    await this.journal.append([new JournalEntry(entryId(crypto.randomUUID()), debit, credit, amount, memo)]);
    await Promise.all([this.accounts.save(from), this.accounts.save(to)]);
  }
}
