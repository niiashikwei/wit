using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Helpdesk.Persistence.Migrations;

[DbContext(typeof(HelpdeskDb))]
[Migration("20231005_0001_Tickets")]
public sealed class Tickets : HelpdeskMigration
{
    protected override void Up(MigrationBuilder mb)
    {
        mb.CreateTable(
            name: @"Queues",
            columns: t => new
            {
                Id = t.Column<int>(nullable: false),
                Name = t.Column<string>(maxLength: 80, nullable: false),
            },
            constraints: t => t.PrimaryKey("PK_Queues", x => x.Id));

        mb.CreateTable(
            name: "Tickets",
            columns: t => new
            {
                Id = t.Column<long>(nullable: false),
                QueueId = t.Column<int>(nullable: false),
                Subject = t.Column<string>(maxLength: 200, nullable: false),
                Body = t.Column<string>(nullable: true),
                Status = t.Column<byte>(nullable: false, defaultValue: (byte)0),
            },
            constraints: t =>
            {
                t.PrimaryKey("PK_Tickets", x => x.Id);
                t.ForeignKey("FK_Tickets_Queues", x => x.QueueId, "Queues", "Id");
            });

        mb.AddAuditColumns("Tickets");

        if (IsSqlServer)
        {
            mb.CreateIndex("IX_Tickets_Open", "Tickets", "QueueId", filter: "[Status] = 0");
        }
        else
        {
            mb.CreateIndex("IX_Tickets_QueueId", "Tickets", "QueueId");
        }
    }
}
