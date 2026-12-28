import { Column, Entity, OneToMany, PrimaryGeneratedColumn } from "typeorm";
import { Note } from "./Note";

@Entity()
export class Notebook {
  @PrimaryGeneratedColumn()
  id;

  @Column()
  name;

  @OneToMany(() => Note, (note) => note.notebook)
  notes;
}
