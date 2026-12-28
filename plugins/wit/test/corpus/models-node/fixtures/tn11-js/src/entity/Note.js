import { Column, Entity, JoinTable, ManyToMany, ManyToOne, PrimaryGeneratedColumn } from "typeorm";
import { Notebook } from "./Notebook";
import Tag from "./Tag";

@Entity("notes")
export class Note {
  @PrimaryGeneratedColumn()
  id;

  @Column("varchar")
  title = "";

  @Column("text", { nullable: true })
  content;

  @ManyToOne(() => Notebook, (notebook) => notebook.notes)
  notebook;

  @ManyToMany(() => Tag)
  @JoinTable()
  tags;

  wordCount() {
    return (this.content || "").split(/\s+/).length;
  }
}
