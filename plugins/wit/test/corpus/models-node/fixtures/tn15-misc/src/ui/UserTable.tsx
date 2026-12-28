import { Column, Table } from "./table";

export interface UserRow {
  id: number;
  email: string;
}

export function UserTable({ rows }: { rows: UserRow[] }) {
  return (
    <Table name="users">
      <Column field="email" title="Email" />
      {rows.length}
    </Table>
  );
}
