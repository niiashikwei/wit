using Banking.Domain.Repositories;
using Microsoft.Extensions.DependencyInjection;
using Refit;

namespace Banking.Infrastructure;

public static class ServiceCollectionExtensions
{
    public static IServiceCollection AddInfrastructure(this IServiceCollection services)
    {
        services.AddScoped<IAccountRepository, AccountRepository>();
        services.AddHttpClient<ExchangeRateService>();
        services.AddRefitClient<ICreditScoreApi>();
        return services;
    }
}
