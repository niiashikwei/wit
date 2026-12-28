using Microsoft.EntityFrameworkCore.Migrations;
using Xunit;

namespace Audit.EfCore.Tests;

public class GeneratorTests
{
    [Fact]
    public void Create_table_gets_a_trigger()
    {
        var migrationBuilder = new MigrationBuilder("Microsoft.EntityFrameworkCore.SqlServer");
        migrationBuilder.CreateTable(
            name: "Widgets",
            columns: t => new { Id = t.Column<int>(nullable: false) },
            constraints: t => t.PrimaryKey("PK_Widgets", x => x.Id));
        migrationBuilder.AddColumn<string>(name: "Colour", table: "Widgets", nullable: true);

        var sql = Generate(migrationBuilder.Operations);

        Assert.Contains("TR_Widgets_Audit", sql);
    }

    // A migration EF never discovers: no [Migration] attribute, used only to feed the generator.
    private sealed class FakeMigration : Migration
    {
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "Gadgets",
                columns: t => new { Id = t.Column<int>(nullable: false) },
                constraints: t => t.PrimaryKey("PK_Gadgets", x => x.Id));
            migrationBuilder.DropTable(name: "Sprockets");
        }
    }

    private static string Generate(IReadOnlyList<MigrationOperation> ops) => string.Join("\n", ops.Select(o => o.ToString()));
}

/// A test double with no [Migration] attribute: EF never runs it.
public class StubMigration : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.RenameTable(name: "Gadgets", newName: "Gizmos");
        migrationBuilder.CreateIndex(name: "IX_Gizmos_Id", table: "Gizmos", column: "Id");
    }
}
