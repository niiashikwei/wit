import { NotImplementedError } from "./errors";
import { type Identified, Repository } from "./repository";

export interface AuditEntry extends Identified {
  at: Date;
  actor: string;
  action: string;
}

/** The audit log is append-only. */
export class AuditLogRepository extends Repository<AuditEntry> {
  async save(entry: AuditEntry): Promise<void> {
    this.rows.set(entry.id, entry);
  }

  async remove(_id: string): Promise<boolean> {
    throw new NotImplementedError();
  }

  async update(_id: string, _patch: Partial<AuditEntry>): Promise<AuditEntry> {
    throw new NotImplementedError();
  }
}

export interface ArchivedOrder extends Identified {
  total: number;
}

export class ArchivedOrderRepository extends Repository<ArchivedOrder> {
  async save(_order: ArchivedOrder): Promise<void> {
    throw new NotImplementedError();
  }
}
