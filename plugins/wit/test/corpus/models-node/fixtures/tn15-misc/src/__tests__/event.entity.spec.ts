import { getMetadataArgsStorage } from "typeorm";
import { Event } from "../analytics/event.entity";

describe("@Entity() Event", () => {
  it("maps to the events table", () => {
    const table = getMetadataArgsStorage().tables.find((t) => t.target === Event);
    expect(table?.name).toBe("events");
  });

  it("has an @Column() name", () => {
    const columns = getMetadataArgsStorage().columns.filter((c) => c.target === Event);
    expect(columns.map((c) => c.propertyName)).toContain("name");
  });
});
