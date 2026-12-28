export class Formatter {
  title = "@Column";
  decorate(name) {
    return `@Entity("${name}")`;
  }
}

export const legacy = {
  entity: "notes_archive",
  columns: ["id", "title"],
};
