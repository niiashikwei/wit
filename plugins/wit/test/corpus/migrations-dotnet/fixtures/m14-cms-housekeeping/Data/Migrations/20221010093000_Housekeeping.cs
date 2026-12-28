using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Cms.Core.Migrations
{
    /// <inheritdoc />
    public partial class Housekeeping : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateSequence<int>(
                name: "PageNumbers",
                startValue: 1000L);

            migrationBuilder.RenameIndex(
                name: "IX_Pages_Slug",
                table: "Pages",
                newName: "UX_Pages_Slug");

            migrationBuilder.AddUniqueConstraint(
                name: "AK_Tags_Name",
                table: "Tags",
                column: "Name");

            migrationBuilder.AlterTable(
                name: "Pages",
                comment: "Published and draft pages");

            migrationBuilder.InsertData(
                table: "Tags",
                columns: new[] { "Id", "Name" },
                values: new object[,]
                {
                    { 1, "news" },
                    { 2, "howto" }
                });

            migrationBuilder.UpdateData(
                table: "Tags",
                keyColumn: "Id",
                keyValue: 2,
                column: "Name",
                value: "how-to");

            migrationBuilder.DeleteData(
                table: "Tags",
                keyColumn: "Id",
                keyValue: 1);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropUniqueConstraint(
                name: "AK_Tags_Name",
                table: "Tags");

            migrationBuilder.RenameIndex(
                name: "UX_Pages_Slug",
                table: "Pages",
                newName: "IX_Pages_Slug");

            migrationBuilder.DropSequence(
                name: "PageNumbers");
        }
    }
}
