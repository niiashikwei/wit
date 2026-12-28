using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Warehouse.Data.Migrations
{
    /// <inheritdoc />
    public partial class AdoptLegacySchema : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // The tables below already exist where FluentMigrator ran; create them only on fresh databases.
            migrationBuilder.Sql(@"IF OBJECT_ID(N'dbo.Bins') IS NULL
    CREATE TABLE dbo.Bins (Id int IDENTITY(1,1) PRIMARY KEY, Code nvarchar(16) NOT NULL, Aisle nvarchar(4) NULL, Capacity int NOT NULL DEFAULT 0);");

            migrationBuilder.CreateTable(
                name: "StockMovements",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    BinId = table.Column<int>(type: "int", nullable: false),
                    Sku = table.Column<string>(type: "nvarchar(256)", maxLength: 256, nullable: false),
                    Delta = table.Column<int>(type: "int", nullable: false),
                    At = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_StockMovements", x => x.Id);
                    table.ForeignKey(
                        name: "FK_StockMovements_Bins_BinId",
                        column: x => x.BinId,
                        principalTable: "Bins",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_StockMovements_BinId_At",
                table: "StockMovements",
                columns: new[] { "BinId", "At" });

            migrationBuilder.CreateIndex(
                name: "IX_StockMovements_Sku",
                table: "StockMovements",
                column: "Sku");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_StockMovements_Sku",
                table: "StockMovements");

            migrationBuilder.DropIndex(
                name: "IX_StockMovements_BinId_At",
                table: "StockMovements");

            migrationBuilder.DropTable(
                name: "StockMovements");
        }
    }
}
