import { Model } from "objection";

export class Person extends Model {
  static tableName = "persons";

  id!: number;
  firstName!: string;
}
