import "reflect-metadata";
import { DataSource } from "typeorm";
import { User } from "./entity/User";
import { Post } from "./entity/Post";
import { Category } from "./entity/Category";
import { Comment } from "./entity/Comment";

export const AppDataSource = new DataSource({
  type: "postgres",
  host: "localhost",
  port: 5432,
  username: "blog",
  password: "s3cret-blog-pass",
  database: "blog",
  synchronize: false,
  entities: [User, Post, Category, Comment],
  migrations: ["src/migration/*.ts"],
});
