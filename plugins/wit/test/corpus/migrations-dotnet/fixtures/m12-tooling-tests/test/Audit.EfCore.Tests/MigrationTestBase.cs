using Microsoft.EntityFrameworkCore.Migrations;

namespace Audit.EfCore.Tests;

public abstract class MigrationTestBase : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "__TestMarker",
            columns: t => new { Id = t.Column<int>(nullable: false) });
    }
}
