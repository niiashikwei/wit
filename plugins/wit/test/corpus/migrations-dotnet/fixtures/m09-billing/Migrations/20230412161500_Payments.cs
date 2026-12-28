using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Billing.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class Payments : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "Payments",
                schema: "billing",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    AccountId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    InvoiceNumber = table.Column<int>(type: "int", nullable: true),
                    ReceivedOn = table.Column<DateTime>(type: "datetime2", nullable: false),
                    Amount = table.Column<decimal>(type: "decimal(18,2)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Payments", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Payments_AccountId_InvoiceNumber",
                schema: "billing",
                table: "Payments",
                columns: new[] { "AccountId", "InvoiceNumber" });

            migrationBuilder.AddForeignKey(
                name: "FK_Payments_Invoices_AccountId_InvoiceNumber",
                schema: "billing",
                table: "Payments",
                columns: new[] { "AccountId", "InvoiceNumber" },
                principalSchema: "billing",
                principalTable: "Invoices",
                principalColumns: new[] { "AccountId", "Number" },
                onDelete: ReferentialAction.Restrict);

            migrationBuilder.AddForeignKey(
                name: "FK_Payments_Accounts_AccountId",
                schema: "billing",
                table: "Payments",
                column: "AccountId",
                principalSchema: "billing",
                principalTable: "Accounts",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Payments_Accounts_AccountId",
                schema: "billing",
                table: "Payments");

            migrationBuilder.DropForeignKey(
                name: "FK_Payments_Invoices_AccountId_InvoiceNumber",
                schema: "billing",
                table: "Payments");

            migrationBuilder.DropIndex(
                name: "IX_Payments_AccountId_InvoiceNumber",
                schema: "billing",
                table: "Payments");

            migrationBuilder.DropTable(
                name: "Payments",
                schema: "billing");
        }
    }
}
