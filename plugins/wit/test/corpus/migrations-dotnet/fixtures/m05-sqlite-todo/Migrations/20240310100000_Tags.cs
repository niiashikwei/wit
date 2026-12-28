using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Todo.Data;

namespace Todo.Migrations;

[DbContext(typeof(TodoContext))]
[Migration("20240310100000_Tags")]
public sealed class Tags : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            "Tags",
            table => new
            {
                Id = table.Column<int>(nullable: false).Annotation("Sqlite:Autoincrement", true),
                Label = table.Column<string>(maxLength: 40, nullable: false),
            },
            constraints: table => table.PrimaryKey("PK_Tags", t => t.Id));

        migrationBuilder.CreateTable(
            "TodoItemTags",
            table => new
            {
                ItemId = table.Column<int>(nullable: false),
                TagId = table.Column<int>(nullable: false),
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_TodoItemTags", t => new { t.ItemId, t.TagId });
                table.ForeignKey("FK_TodoItemTags_TodoItems_ItemId", t => t.ItemId, "TodoItems", "Id", onDelete: ReferentialAction.Cascade);
                table.ForeignKey("FK_TodoItemTags_Tags_TagId", t => t.TagId, "Tags", "Id", onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex("IX_TodoItemTags_TagId", "TodoItemTags", "TagId");
        migrationBuilder.CreateIndex("IX_Tags_Label", "Tags", "Label", unique: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable("TodoItemTags");
        migrationBuilder.DropTable("Tags");
    }
}
