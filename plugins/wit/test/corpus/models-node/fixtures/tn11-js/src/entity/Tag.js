import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";

@Entity()
export default class Tag {
  @PrimaryGeneratedColumn()
  id;

  @Column({ unique: true })
  label;
}
