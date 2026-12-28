using System.Net.Http.Json;

namespace Banking.Infrastructure.External;

public class ExchangeRateService
{
    private readonly IHttpClientFactory _factory;

    public ExchangeRateService(IHttpClientFactory factory) => _factory = factory;

    public async Task<decimal> RateAsync(string from, string to)
    {
        var client = _factory.CreateClient("fx");
        return await client.GetFromJsonAsync<decimal>($"/rates/{from}/{to}");
    }
}
