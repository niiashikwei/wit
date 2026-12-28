using DbUp;

namespace Warehouse.Legacy;

public static class DbUpRunner
{
    public static void Run(string connectionString)
    {
        var upgrader = DeployChanges.To
            .SqlDatabase(connectionString)
            .WithScriptsEmbeddedInAssembly(typeof(DbUpRunner).Assembly)
            .LogToConsole()
            .Build();
        upgrader.PerformUpgrade();
    }
}
