import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  ManyToMany,
  JoinTable,
  OneToMany,
  UpdateDateColumn,
} from "typeorm";
import { User } from "./User";
import { Category } from "./Category";
import { Comment } from "./Comment";

@Entity()
export class Post {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  title: string;

  @Column("text")
  body: string;

  @Column({ default: false })
  published: boolean;

  @ManyToOne(() => User, (user) => user.posts)
  author: User;

  @ManyToMany(() => Category, (category) => category.posts)
  @JoinTable()
  categories: Category[];

  @OneToMany(() => Comment, (comment) => comment.post)
  comments: Comment[];

  @UpdateDateColumn()
  updatedAt: Date;

  // @Column()
  // slug: string;

  private cachedExcerpt?: string;

  excerpt(): string {
    if (!this.cachedExcerpt) this.cachedExcerpt = this.body.slice(0, 80);
    return this.cachedExcerpt;
  }
}
