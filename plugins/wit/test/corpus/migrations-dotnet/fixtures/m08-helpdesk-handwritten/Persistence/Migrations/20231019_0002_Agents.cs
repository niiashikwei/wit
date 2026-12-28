using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Helpdesk.Persistence.Migrations;

[DbContext(typeof(HelpdeskDb))]
[Migration("20231019_0002_Agents")]
public sealed class Agents : HelpdeskMigration
{
    protected override void Up(MigrationBuilder b) => b.CreateTable(
        "Agents",
        t => new
        {
            Id = t.Column<int>(nullable: false),
            Email = t.Column<string>(maxLength: 254, nullable: false),
            OnCall = t.Column<bool>(nullable: false),
        },
        constraints: t => t.PrimaryKey("PK_Agents", x => x.Id));
}
