using System.Net.Http.Headers;

namespace Inventory.Web.Services;

public class IdentityProviderService
{
    private readonly HttpClient _client;

    public IdentityProviderService(HttpClient client) => _client = client;

    public async Task<string> TokenAsync(string clientId)
    {
        var res = await _client.PostAsync("connect/token", new FormUrlEncodedContent(new Dictionary<string, string> { ["client_id"] = clientId }));
        return await res.Content.ReadAsStringAsync();
    }
}
