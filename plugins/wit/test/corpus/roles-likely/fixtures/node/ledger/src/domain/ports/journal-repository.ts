import { JournalEntry } from "../entities/journal-entry";
import { AccountId } from "../value-objects/ids";

export interface JournalRepository {
  append(entries: readonly JournalEntry[]): Promise<void>;
  forAccount(id: AccountId, limit: number): Promise<JournalEntry[]>;
}
