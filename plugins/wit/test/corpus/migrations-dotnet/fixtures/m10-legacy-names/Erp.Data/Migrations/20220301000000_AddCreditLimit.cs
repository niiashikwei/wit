using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Legacy.Erp.Migrations
{
    [DbContext(typeof(Legacy.Erp.Data.ErpContext))]
    [Migration("20220301000000_AddCreditLimit")]
    public class AddCreditLimit : Migration
    {
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<decimal>(
                name: "Credit Limit",
                table: "tbl Customer",
                type: "money",
                nullable: true);

            migrationBuilder.RenameColumn(
                name: "Region-Code",
                table: "tbl Customer",
                newName: "Region Code");

            migrationBuilder.RenameTable(
                name: "tbl Order",
                newName: "tbl SalesOrder");

            migrationBuilder.AlterColumn<string>(
                name: "class",
                table: "tbl Customer",
                type: "char(2)",
                nullable: true,
                oldClrType: typeof(string),
                oldType: "char(1)",
                oldNullable: true);
        }

        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameTable(name: "tbl SalesOrder", newName: "tbl Order");
            migrationBuilder.RenameColumn(name: "Region Code", table: "tbl Customer", newName: "Region-Code");
            migrationBuilder.DropColumn(name: "Credit Limit", table: "tbl Customer");
        }
    }
}
