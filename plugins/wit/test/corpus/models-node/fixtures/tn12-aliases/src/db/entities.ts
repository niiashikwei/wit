import * as orm from "typeorm";
import {
  Column as Field,
  Entity as Table,
  ManyToOne as BelongsTo,
  PrimaryGeneratedColumn as Id,
} from "typeorm";

@orm.Entity("teams")
export class Team {
  @orm.PrimaryGeneratedColumn()
  id: number;

  @orm.Column({ name: "team_name" })
  name: string;
}

@Table("members")
export class Member {
  @Id()
  id: number;

  @Field()
  nickname: string;

  @BelongsTo(() => Team)
  @orm.JoinColumn({ name: "team_id" })
  team: Team;
}
