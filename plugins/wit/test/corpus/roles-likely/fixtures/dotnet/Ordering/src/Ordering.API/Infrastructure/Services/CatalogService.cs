using System.Net.Http.Json;

namespace Ordering.API.Infrastructure.Services;

public class CatalogService
{
    private readonly HttpClient _httpClient;

    public CatalogService(HttpClient httpClient) => _httpClient = httpClient;

    public async Task<decimal> GetPriceAsync(int productId) =>
        await _httpClient.GetFromJsonAsync<decimal>($"/api/catalog/items/{productId}/price");
}
