import type { PrismaClient } from "@prisma/client";
import { Account } from "../domain/entities/account";
import { AccountRepository } from "../domain/ports/account-repository";
import { AccountNumber } from "../domain/value-objects/account-number";
import { AccountId } from "../domain/value-objects/ids";

export class PrismaAccountRepository implements AccountRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async get(id: AccountId): Promise<Account> {
    const row = await this.prisma.account.findUniqueOrThrow({ where: { id } });
    return new Account(id, new AccountNumber(row.number), row.currency);
  }

  async save(a: Account): Promise<void> {
    await this.prisma.account.upsert({ where: { id: a.id }, update: {}, create: { id: a.id, number: a.number.digits, currency: "EUR" } });
  }
}
