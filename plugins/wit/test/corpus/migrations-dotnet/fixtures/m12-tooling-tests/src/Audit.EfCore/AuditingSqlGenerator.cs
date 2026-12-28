using Microsoft.EntityFrameworkCore.Metadata;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.EntityFrameworkCore.Migrations.Operations;

namespace Audit.EfCore;

/// Adds an audit trigger after every CreateTable.
public class AuditingSqlGenerator(MigrationsSqlGeneratorDependencies deps) : SqlServerMigrationsSqlGenerator(deps)
{
    protected override void Generate(CreateTableOperation operation, IModel? model, MigrationCommandListBuilder builder, bool terminate = true)
    {
        base.Generate(operation, model, builder, terminate);
        builder.AppendLine($"CREATE TRIGGER [TR_{operation.Name}_Audit] ON [{operation.Name}] AFTER UPDATE AS ...");
    }

    public static CreateTableOperation AuditTable() => new()
    {
        Name = "AuditTrail",
        Columns = { new AddColumnOperation { Name = "Id", Table = "AuditTrail", ClrType = typeof(long) } },
    };
}
