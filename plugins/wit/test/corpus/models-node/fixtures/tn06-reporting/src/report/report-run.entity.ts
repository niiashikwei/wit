import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity("report_runs")
export class ReportRun {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  report: string;

  @Column({ type: "jsonb", default: () => "'{}'" })
  params: Record<string, unknown>;

  @CreateDateColumn({ name: "ran_at" })
  ranAt: Date;

  @Column({ name: "row_count", type: "int", default: 0 })
  rowCount: number;
}
