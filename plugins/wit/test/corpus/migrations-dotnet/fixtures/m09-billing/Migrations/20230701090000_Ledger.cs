using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Billing.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class Ledger : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "ledger");

            migrationBuilder.RenameTable(
                name: "Payments",
                schema: "billing",
                newName: "Receipts",
                newSchema: "ledger");

            migrationBuilder.RenameColumn(
                name: "ReceivedOn",
                schema: "ledger",
                table: "Receipts",
                newName: "BookedOn");

            migrationBuilder.DropColumn(
                name: "OpenedOn",
                schema: "billing",
                table: "Accounts");

            migrationBuilder.AddColumn<DateTime>(
                name: "ClosedOn",
                schema: "billing",
                table: "Accounts",
                type: "datetime2",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "ClosedOn",
                schema: "billing",
                table: "Accounts");

            migrationBuilder.AddColumn<DateTime>(
                name: "OpenedOn",
                schema: "billing",
                table: "Accounts",
                type: "datetime2",
                nullable: false,
                defaultValue: new DateTime(1, 1, 1, 0, 0, 0, 0, DateTimeKind.Unspecified));

            migrationBuilder.RenameColumn(
                name: "BookedOn",
                schema: "ledger",
                table: "Receipts",
                newName: "ReceivedOn");

            migrationBuilder.RenameTable(
                name: "Receipts",
                schema: "ledger",
                newName: "Payments",
                newSchema: "billing");
        }
    }
}
