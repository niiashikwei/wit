using Microsoft.EntityFrameworkCore.Migrations;

namespace Helpdesk.Persistence.Migrations;

/// <summary>
/// Base for every helpdesk migration. Subclasses override <see cref="Up"/>, for example
/// <c>migrationBuilder.CreateTable("Tickets", ...)</c>, and call <see cref="IsSqlServer"/>.
/// </summary>
public abstract class HelpdeskMigration : Migration
{
    protected bool IsSqlServer => ActiveProvider == "Microsoft.EntityFrameworkCore.SqlServer";

    protected override void Down(MigrationBuilder migrationBuilder)
        => throw new NotSupportedException("Helpdesk migrations are forward-only.");
}
