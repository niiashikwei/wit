import { AfterLoad, BeforeInsert, Check, Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity({ name: "events", database: "analytics", synchronize: false })
@Check(`"name" <> ''`)
export class Event {
  @PrimaryGeneratedColumn("increment", { type: "bigint" })
  id: string;

  @Column({ type: "varchar", length: 64 })
  name: string;

  @Column({ type: "jsonb", nullable: true })
  props: Record<string, unknown> | null;

  @CreateDateColumn({ type: "timestamptz", name: "occurred_at" })
  occurredAt: Date;

  @BeforeInsert()
  normalizeName(): void {
    this.name = this.name.trim().toLowerCase();
  }

  @AfterLoad()
  defaultProps(): void {
    this.props ??= {};
  }
}

export type EventRow = { id: string; name: string; occurred_at: string };
