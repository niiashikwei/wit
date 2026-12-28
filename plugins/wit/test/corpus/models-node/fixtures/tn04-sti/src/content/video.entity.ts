import { ChildEntity, Column } from "typeorm";
import { Content } from "./content.entity";

@ChildEntity("clip")
export class Video extends Content {
  @Column()
  duration: number;
}
