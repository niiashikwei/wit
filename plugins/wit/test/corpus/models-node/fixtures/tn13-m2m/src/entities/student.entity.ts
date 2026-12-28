import { Column, Entity, JoinTable, ManyToMany, PrimaryGeneratedColumn } from "typeorm";
import { Club } from "./club.entity";
import { Course } from "./course.entity";

@Entity("students")
export class Student {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  name: string;

  @ManyToMany(() => Course, (course) => course.students)
  @JoinTable({
    name: "enrollments",
    joinColumn: { name: "student_id", referencedColumnName: "id" },
    inverseJoinColumn: { name: "course_id", referencedColumnName: "id" },
  })
  courses: Course[];

  @ManyToMany(() => Club)
  @JoinTable()
  clubs: Club[];
}
