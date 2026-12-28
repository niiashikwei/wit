import { ViewColumn, ViewEntity } from "typeorm";

@ViewEntity({
  name: "sales_by_month",
  expression: `
    SELECT date_trunc('month', placed_at) AS month, SUM(total_cents) AS total
    FROM orders
    GROUP BY 1
  `,
})
export class SalesByMonth {
  @ViewColumn()
  month: Date;

  @ViewColumn()
  total: number;
}
