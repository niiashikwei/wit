using RestSharp;

namespace Inventory.Web.Services;

public class ShippingQuoteService
{
    private readonly RestClient _client = new("https://quotes.example");

    public async Task<decimal> QuoteAsync(string postcode, int grams)
    {
        var request = new RestRequest("quote").AddQueryParameter("to", postcode).AddQueryParameter("g", grams);
        return await _client.GetAsync<decimal>(request);
    }
}
