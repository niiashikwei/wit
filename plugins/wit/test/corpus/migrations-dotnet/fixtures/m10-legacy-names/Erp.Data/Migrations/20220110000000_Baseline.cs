using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Legacy.Erp
{
    namespace Migrations
    {
        /// <summary>
        /// Baseline of the 2009 schema. The old tool ran
        /// <code>migrationBuilder.CreateTable(name: "tblCustomerOld", ...)</code> before this;
        /// that table is gone.
        /// </summary>
        public partial class Baseline : Migration
        {
            #region Up
            /// <inheritdoc />
            protected override void Up(MigrationBuilder migrationBuilder)
            {
                migrationBuilder.CreateTable(
                    name: "tbl Customer",
                    columns: table => new
                    {
                        CustID = table.Column<int>(type: "int", nullable: false)
                            .Annotation("SqlServer:Identity", "1, 1"),
                        CustomerName = table.Column<string>(name: "Customer Name", type: "nvarchar(100)", maxLength: 100, nullable: false),
                        @class = table.Column<string>(type: "char(1)", nullable: true),
                        @default = table.Column<bool>(name: "default", type: "bit", nullable: false),
                        Region_Code = table.Column<string>(name: "Region-Code", type: "char(2)", nullable: true)
                    },
                    constraints: table =>
                    {
                        table.PrimaryKey("PK_tbl Customer", x => x.CustID);
                    });

                migrationBuilder.CreateTable(
                    name: "tbl Order",
                    columns: table => new
                    {
                        OrderNo = table.Column<int>(type: "int", nullable: false),
                        CustID = table.Column<int>(type: "int", nullable: false),
                        OrderDate = table.Column<DateTime>(name: "Order Date", type: "datetime", nullable: false),
                        @object = table.Column<string>(name: "object", type: "nvarchar(20)", nullable: true)
                    },
                    constraints: table =>
                    {
                        table.PrimaryKey("PK_tbl Order", x => x.OrderNo);
                        table.ForeignKey(
                            name: "FK_tbl Order_tbl Customer_CustID",
                            column: x => x.CustID,
                            principalTable: "tbl Customer",
                            principalColumn: "CustID",
                            onDelete: ReferentialAction.NoAction);
                    });

                migrationBuilder.CreateIndex(
                    name: "IX_tbl Order_Order Date",
                    table: "tbl Order",
                    column: "Order Date");

                // migrationBuilder.DropTable(name: "tblCustomerOld");
                /* migrationBuilder.CreateTable(name: "tblScratch", columns: t => new { Id = t.Column<int>() }); */
                var note = "migrationBuilder.AddColumn<int>(name: \"Legacy\", table: \"tbl Order\")";
                _ = note;
            }
            #endregion

            /// <inheritdoc />
            protected override void Down(MigrationBuilder migrationBuilder)
            {
                migrationBuilder.DropTable(
                    name: "tbl Order");

                migrationBuilder.DropTable(
                    name: "tbl Customer");
            }
        }
    }
}
