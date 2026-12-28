import { Entity, PrimaryKey, Property } from "@mikro-orm/core";

@Entity({ tableName: "writers" })
export class Writer {
  @PrimaryKey()
  id!: number;

  @Property({ fieldName: "pen_name" })
  penName!: string;
}
