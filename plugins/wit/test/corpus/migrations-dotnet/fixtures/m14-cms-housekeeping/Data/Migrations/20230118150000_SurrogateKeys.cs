using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Cms.Core.Migrations
{
    /// <inheritdoc />
    public partial class SurrogateKeys : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_PageTag_Tags_TagsId",
                table: "PageTag");

            migrationBuilder.DropPrimaryKey(
                name: "PK_PageTag",
                table: "PageTag");

            migrationBuilder.AddColumn<int>(
                name: "Id",
                table: "PageTag",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddPrimaryKey(
                name: "PK_PageTag",
                table: "PageTag",
                column: "Id");

            migrationBuilder.CreateIndex(
                name: "IX_PageTag_PagesId_TagsId",
                table: "PageTag",
                columns: new[] { "PagesId", "TagsId" },
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "FK_PageTag_Tags_TagsId",
                table: "PageTag",
                column: "TagsId",
                principalTable: "Tags",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropPrimaryKey(
                name: "PK_PageTag",
                table: "PageTag");

            migrationBuilder.DropIndex(
                name: "IX_PageTag_PagesId_TagsId",
                table: "PageTag");

            migrationBuilder.DropColumn(
                name: "Id",
                table: "PageTag");

            migrationBuilder.AddPrimaryKey(
                name: "PK_PageTag",
                table: "PageTag",
                columns: new[] { "PagesId", "TagsId" });
        }
    }
}
