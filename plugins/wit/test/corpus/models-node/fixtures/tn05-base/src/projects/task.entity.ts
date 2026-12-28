import { Column, Entity, ManyToOne, OneToMany } from "typeorm";
import { AuditedEntity } from "../common/audited.entity";
import { Project } from "./project.entity";

@Entity("tasks")
export class Task extends AuditedEntity {
  @Column()
  title!: string;

  @Column({ name: "due_on", type: "date", nullable: true })
  dueOn!: string | null;

  @ManyToOne(() => Project, { onDelete: "CASCADE" })
  project!: Project;

  @ManyToOne(() => Task, (t) => t.subtasks, { nullable: true })
  parent?: Task;

  @OneToMany(() => Task, (t) => t.parent)
  subtasks!: Task[];

  get overdue(): boolean {
    return this.dueOn !== null && new Date(this.dueOn) < new Date();
  }
}
