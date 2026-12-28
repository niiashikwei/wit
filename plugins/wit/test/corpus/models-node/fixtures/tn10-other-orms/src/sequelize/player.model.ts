import { BelongsTo, Column, ForeignKey, Model, Table } from "sequelize-typescript";
import { Team } from "./team.model";

@Table({ tableName: "players" })
export class Player extends Model {
  @Column
  name: string;

  @ForeignKey(() => Team)
  @Column
  teamId: number;

  @BelongsTo(() => Team)
  team: Team;
}
