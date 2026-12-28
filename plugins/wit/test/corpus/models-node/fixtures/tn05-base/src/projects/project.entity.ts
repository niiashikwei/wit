import { Column, Entity } from "typeorm";
import { OwnedEntity } from "../common/owned.entity";

@Entity("projects")
export class Project extends OwnedEntity {
  @Column()
  name!: string;

  @Column({ type: "text", nullable: true })
  summary!: string | null;
}
