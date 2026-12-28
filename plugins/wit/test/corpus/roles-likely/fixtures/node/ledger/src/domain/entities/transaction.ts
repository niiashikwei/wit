import { JournalEntry } from "./journal-entry";

export class Transaction {
  private readonly entries: JournalEntry[] = [];
  private committed = false;

  constructor(readonly id: string) {}

  add(entry: JournalEntry) {
    if (this.committed) throw new Error("committed");
    this.entries.push(entry);
  }

  commit(): readonly JournalEntry[] {
    this.committed = true;
    return this.entries;
  }
}
