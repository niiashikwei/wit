using FluentMigrator;

namespace Warehouse.Legacy.Migrations;

[Migration(1)]
public class M0001_CreateBins : Migration
{
    public override void Up()
    {
        Create.Table("Bins")
            .WithColumn("Id").AsInt32().PrimaryKey().Identity()
            .WithColumn("Code").AsString(16).NotNullable()
            .WithColumn("Zone").AsString(4).Nullable();

        Create.Index("IX_Bins_Code").OnTable("Bins").OnColumn("Code").Unique();
    }

    public override void Down()
    {
        Delete.Table("Bins");
    }
}
