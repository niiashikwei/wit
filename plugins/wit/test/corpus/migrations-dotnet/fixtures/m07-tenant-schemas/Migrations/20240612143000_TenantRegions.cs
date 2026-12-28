using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Saas.Data.Tenancy;

namespace Saas.Data.Migrations
{
    [DbContext(typeof(TenantDbContext))]
    [Migration("20240612143000_TenantRegions")]
    public class TenantRegions : Migration
    {
        private const string Schema = "admin";
        private const string Regions = "Regions";

        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: nameof(Tenant.Region),
                schema: Schema,
                table: "Tenants",
                type: "nvarchar(16)",
                nullable: true);

            migrationBuilder.CreateTable(
                name: Regions,
                schema: Schema,
                columns: table => new
                {
                    Code = table.Column<string>(type: "nvarchar(16)", maxLength: 16, nullable: false),
                    DisplayName = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false)
                },
                constraints: table => table.PrimaryKey("PK_Regions", x => x.Code));

            migrationBuilder.AddForeignKey(
                name: "FK_Tenants_Regions_Region",
                schema: Schema,
                table: "Tenants",
                column: nameof(Tenant.Region),
                principalSchema: Schema,
                principalTable: Regions,
                principalColumn: "Code");

            migrationBuilder.RenameColumn(
                name: "Plan",
                schema: Schema,
                table: "Tenants",
                newName: "Tier");
        }

        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameColumn(name: "Tier", schema: Schema, table: "Tenants", newName: "Plan");
            migrationBuilder.DropForeignKey(name: "FK_Tenants_Regions_Region", schema: Schema, table: "Tenants");
            migrationBuilder.DropTable(name: Regions, schema: Schema);
            migrationBuilder.DropColumn(name: nameof(Tenant.Region), schema: Schema, table: "Tenants");
        }
    }
}
