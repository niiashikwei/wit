namespace Saas.Data.Tenancy;

public interface ITenantSchema
{
    string Name { get; }
}

public sealed class Tenant
{
    public Guid Id { get; set; }
    public string Slug { get; set; } = "";
    public string Tier { get; set; } = "free";
    public string? Region { get; set; }
}
