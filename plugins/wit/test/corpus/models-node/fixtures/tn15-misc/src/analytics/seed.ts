import { DataSource } from "typeorm";

export async function seed(dataSource: DataSource): Promise<void> {
  const events = dataSource.getRepository("Event");
  await events.insert({ name: "signup", props: { plan: "free" } });
}
