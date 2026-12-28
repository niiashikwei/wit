import { Column, Entity } from "typeorm";
import { Project } from "./project.entity";

@Entity("archived_projects")
export class ArchivedProject extends Project {
  @Column({ name: "archived_at", type: "timestamptz" })
  archivedAt!: Date;
}
