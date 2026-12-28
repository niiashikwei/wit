import { ChildEntity, Column } from "typeorm";
import { Content } from "./content.entity";

@ChildEntity()
export class Photo extends Content {
  @Column()
  size: string;
}
