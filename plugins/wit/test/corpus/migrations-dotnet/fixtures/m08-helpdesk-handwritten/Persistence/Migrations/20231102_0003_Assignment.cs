using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Helpdesk.Persistence.Migrations;

[DbContext(typeof(HelpdeskDb))]
[Migration("20231102_0003_Assignment")]
public sealed class Assignment : HelpdeskMigration
{
    protected override void Up(MigrationBuilder mb)
    {
        mb.AddColumn<int>("AssigneeId", "Tickets", nullable: true);
        mb.AddForeignKey("FK_Tickets_Agents_AssigneeId", "Tickets", "AssigneeId", "Agents", principalColumn: "Id", onDelete: ReferentialAction.SetNull);
        mb.CreateIndex("IX_Tickets_AssigneeId", "Tickets", "AssigneeId");
        mb.RenameColumn("Body", "Tickets", "Description");
        mb.DropColumn("OnCall", "Agents");
        mb.CreateOutbox();
        mb.Sql(@"UPDATE Tickets SET AssigneeId = NULL WHERE Status = 9 -- closed: migrationBuilder.DropTable(""Tickets"")");
    }
}
