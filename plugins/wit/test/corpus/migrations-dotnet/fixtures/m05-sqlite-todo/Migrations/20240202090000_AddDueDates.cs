using System;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Todo.Data;

namespace Todo.Migrations;

// Written by hand: SQLite can't rename a table with foreign keys switched on.
[DbContext(typeof(TodoContext))]
[Migration("20240202090000_AddDueDates")]
public class AddDueDates : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<DateTime>("DueAt", "TodoItems", nullable: true);
        migrationBuilder.AddColumn<int>("Priority", "TodoItems", type: "INTEGER", nullable: false, defaultValue: 0);
        migrationBuilder.CreateIndex("IX_TodoItems_DueAt", "TodoItems", "DueAt");

        migrationBuilder.Sql("PRAGMA foreign_keys = 0;", suppressTransaction: true);
        migrationBuilder.RenameTable("TodoLists", newName: "Lists");
        migrationBuilder.Sql("PRAGMA foreign_keys = 1;", suppressTransaction: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.RenameTable("Lists", newName: "TodoLists");
        migrationBuilder.DropIndex("IX_TodoItems_DueAt", "TodoItems");
        migrationBuilder.DropColumn("Priority", "TodoItems");
        migrationBuilder.DropColumn("DueAt", "TodoItems");
    }
}
