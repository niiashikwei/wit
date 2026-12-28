using FluentMigrator;

namespace Warehouse.Legacy.Migrations;

[Migration(2)]
public class M0002_RenameZone : AutoReversingMigration
{
    public override void Up()
    {
        Rename.Column("Zone").OnTable("Bins").To("Aisle");
        Alter.Table("Bins").AddColumn("Capacity").AsInt32().WithDefaultValue(0);
    }
}
