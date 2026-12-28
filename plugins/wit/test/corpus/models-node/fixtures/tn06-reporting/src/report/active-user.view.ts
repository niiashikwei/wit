import { DataSource, ViewColumn, ViewEntity } from "typeorm";
import { User } from "../users/user.entity";

@ViewEntity({
  expression: (dataSource: DataSource) =>
    dataSource.createQueryBuilder().select("user.id", "id").addSelect("user.email", "email").from(User, "user").where("user.active = true"),
})
export class ActiveUser {
  @ViewColumn()
  id: number;

  @ViewColumn({ name: "email" })
  emailAddress: string;
}
