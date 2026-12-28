using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace Catalog.Tests;

public class ProductsControllerTests : IClassFixture<WebApplicationFactory<Program>>
{
    private readonly HttpClient _client;

    public ProductsControllerTests(WebApplicationFactory<Program> factory)
    {
        _client = factory.CreateClient();
    }

    [Fact]
    public async Task Get_returns_products()
    {
        var response = await _client.GetAsync("/api/Products");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Theory]
    [InlineData("/api/Products/1")]
    [InlineData("/api/Products/2/price")]
    public async Task Get_by_id_succeeds(string url)
    {
        var response = await _client.GetAsync(url);
        response.EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task Post_creates()
    {
        var response = await _client.PostAsJsonAsync("/api/Products", new { name = "x", price = 1m });
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
    }

    [Fact]
    public async Task Delete_removes()
    {
        var response = await _client.DeleteAsync("/api/Products/1");
        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }

    [Fact]
    public void Controller_can_be_called_directly()
    {
        var controller = new ProductsController(new FakeProducts(), new FakeFactory());
        var result = controller.ToDto(new Product(1, "x", 1m));
        Assert.Equal(1, result.Id);
    }
}
