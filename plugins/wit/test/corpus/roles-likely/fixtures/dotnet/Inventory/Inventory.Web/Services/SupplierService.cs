namespace Inventory.Web.Services;

public class SupplierService
{
    private readonly HttpClient _http;

    public SupplierService(HttpClient http) => _http = http;

    public async Task<string> LeadTimeAsync(string sku) => await _http.GetStringAsync($"suppliers/lead-time/{sku}");
}
