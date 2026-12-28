import { type AuditEntry } from "../persistence/audit-log-repository";
import { Repository } from "../persistence/repository";

export class InMemoryAuditRepository extends Repository<AuditEntry> {
  async save(entry: AuditEntry): Promise<void> {
    this.rows.set(entry.id, entry);
  }

  async findAll(): Promise<AuditEntry[]> {
    throw new Error("not implemented in tests");
  }

  async remove(): Promise<boolean> {
    throw new Error("not implemented in tests");
  }
}
