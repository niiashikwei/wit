import { Column } from "typeorm";
import { AuditedEntity } from "./audited.entity";

export abstract class OwnedEntity extends AuditedEntity {
  @Column({ name: "owner_id", type: "uuid" })
  ownerId!: string;
}
