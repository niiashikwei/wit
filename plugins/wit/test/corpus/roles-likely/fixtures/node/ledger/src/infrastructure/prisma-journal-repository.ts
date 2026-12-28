import type { PrismaClient } from "@prisma/client";
import { JournalEntry } from "../domain/entities/journal-entry";
import { JournalRepository } from "../domain/ports/journal-repository";
import { AccountId } from "../domain/value-objects/ids";

export class PrismaJournalRepository implements JournalRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async append(entries: readonly JournalEntry[]) {
    await this.prisma.entry.createMany({ data: entries.map((e) => ({ id: e.id, memo: e.memo })) });
  }

  async forAccount(id: AccountId, limit: number): Promise<JournalEntry[]> {
    const rows = await this.prisma.entry.findMany({ where: { OR: [{ debit: id }, { credit: id }] }, take: limit });
    return rows as unknown as JournalEntry[];
  }
}
