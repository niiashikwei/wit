# Models

Each entity is a class like this:

```ts
@Entity("example_rows")
export class ExampleRow {
  @PrimaryGeneratedColumn() id: number;
  @Column() label: string;
}
```
