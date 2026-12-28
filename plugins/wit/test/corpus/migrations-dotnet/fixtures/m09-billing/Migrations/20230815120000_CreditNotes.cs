using System;
using Billing.Infrastructure;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Billing.Infrastructure.Migrations
{
    [DbContext(typeof(BillingDbContext))]
    [Migration("20230815120000_CreditNotes")]
    public partial class CreditNotes : Migration
    {
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "CreditNotes",
                schema: "billing",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false),
                    AccountId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    InvoiceNumber = table.Column<int>(type: "int", nullable: false),
                    Reason = table.Column<string>(type: "nvarchar(400)", maxLength: 400, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_CreditNotes", x => x.Id);
                    table.ForeignKey(
                        "FK_CreditNotes_Invoices",
                        x => new { x.AccountId, x.InvoiceNumber },
                        principalSchema: "billing",
                        principalTable: "Invoices",
                        principalColumns: new string[] { "AccountId", "Number" });
                });

            migrationBuilder.CreateIndex(
                name: "IX_CreditNotes_AccountId_InvoiceNumber",
                schema: "billing",
                table: "CreditNotes",
                columns: ["AccountId", "InvoiceNumber"]);

            migrationBuilder.CreateIndex(
                name: "IX_Accounts_Name",
                schema: "billing",
                table: "Accounts",
                columns: new string[] { "Name" },
                unique: true);

            migrationBuilder.DropTable(
                name: "InvoiceLines",
                schema: "billing");
        }

        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(name: "IX_Accounts_Name", schema: "billing", table: "Accounts");
            migrationBuilder.DropTable(name: "CreditNotes", schema: "billing");
        }
    }
}
