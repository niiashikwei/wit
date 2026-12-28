import { ChildEntity, Column, ManyToOne } from "typeorm";
import { Author } from "./author.entity";
import { Content } from "./content.entity";

@ChildEntity()
export class Question extends Content {
  @Column({ name: "answers_count", default: 0 })
  answersCount: number;

  @ManyToOne(() => Author)
  author: Author;
}
