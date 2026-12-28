import { Exclude, Expose } from "class-transformer";

export class UserView {
  @Expose()
  id: number;

  @Exclude()
  password: string;
}
