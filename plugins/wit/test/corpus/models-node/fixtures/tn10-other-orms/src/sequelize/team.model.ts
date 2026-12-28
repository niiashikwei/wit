import { Column, HasMany, Model, Table } from "sequelize-typescript";
import { Player } from "./player.model";

@Table
export class Team extends Model {
  @Column
  name: string;

  @HasMany(() => Player)
  players: Player[];
}
