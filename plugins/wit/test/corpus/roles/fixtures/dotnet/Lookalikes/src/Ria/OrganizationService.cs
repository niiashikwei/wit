using OpenRiaServices.Server;
using OpenRiaServices.Server.EntityFramework;

namespace Ria;

[EnableClientAccess]
public class OrganizationService : DomainService
{
    public IQueryable<string> GetEmployees() => Enumerable.Empty<string>().AsQueryable();
}

[EnableClientAccess]
public class CatalogDomainService : LinqToEntitiesDomainService<CatalogContext>
{
}
