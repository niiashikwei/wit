import { Column, Entity } from "./decorators";

@Entity("widgets")
export class Widget {
  @Column()
  size: number;
}
