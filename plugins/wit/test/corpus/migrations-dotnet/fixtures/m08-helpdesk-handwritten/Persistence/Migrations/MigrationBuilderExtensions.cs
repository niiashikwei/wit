using Microsoft.EntityFrameworkCore.Migrations;

namespace Helpdesk.Persistence.Migrations;

public static class MigrationBuilderExtensions
{
    /// Adds the audit columns every helpdesk table carries.
    public static void AddAuditColumns(this MigrationBuilder mb, string table)
    {
        mb.AddColumn<DateTime>(name: "CreatedUtc", table: table, nullable: false);
        mb.AddColumn<string>(name: "CreatedBy", table: table, maxLength: 64, nullable: true);
    }

    public static void CreateOutbox(this MigrationBuilder mb)
    {
        mb.CreateTable(
            name: "OutboxMessages",
            columns: t => new
            {
                Id = t.Column<Guid>(nullable: false),
                Payload = t.Column<string>(nullable: false),
            },
            constraints: t => t.PrimaryKey("PK_OutboxMessages", x => x.Id));
    }
}
