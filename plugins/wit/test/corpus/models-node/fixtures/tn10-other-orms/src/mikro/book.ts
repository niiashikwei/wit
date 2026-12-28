import { Entity, ManyToOne, PrimaryKey, Property } from "@mikro-orm/core";
import { Writer } from "./writer";

@Entity()
export class Book {
  @PrimaryKey()
  id!: number;

  @Property()
  title!: string;

  @ManyToOne(() => Writer)
  writer!: Writer;
}
